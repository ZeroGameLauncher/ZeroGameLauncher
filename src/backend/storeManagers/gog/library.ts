import { availablePlatforms } from 'common/utils'
import { findGameInfo, logGamesList } from '../storeManagerCommon/games'
import { mapLimit } from 'backend/utils/with_timeout'
import { sendFrontendMessage } from '../../ipc'
import type { AxiosError, AxiosResponse } from 'axios'
import { GOGUser } from './user'
import {
  GameInfo,
  InstalledInfo,
  GOGImportData,
  ExecResult,
  CallRunnerOptions,
  InstallPlatform,
  LaunchOption
} from 'common/types'
import {
  GOGCloudSavesInfo,
  GOGGameDotInfoFile,
  GogInstallInfo,
  GOGGameDotIdFile,
  GOGClientsResponse,
  GamesDBData,
  Library,
  BuildItem,
  GalaxyLibraryEntry,
  ProductsEndpointData,
  GOGDLInstallInfo,
  GOGCredentials,
  GOGv1Manifest,
  GOGv2Manifest,
  GOGSessionSyncQueueItem
} from 'common/types/gog'
import { dirname, join } from 'node:path'
import { existsSync, readFileSync } from 'graceful-fs'

import {
  logDebug,
  logError,
  logInfo,
  LogPrefix,
  logWarning
} from 'backend/logger'
import { getGOGdlBin, getFileSize, axiosClient } from '../../utils'
import {
  clientIdFromManifest,
  GOG_REMOTE_CONFIG_COMPONENT_VERSION,
  GOG_REMOTE_CONFIG_TTL,
  parseGOGCloudStorage,
  productToGameInfo
} from './metadata'
import {
  libraryStore,
  installedGamesStore,
  installInfoStore,
  apiInfoCache,
  privateBranchesStore,
  playtimeSyncQueue
} from './electronStores'
import { callRunner } from '../../launcher'
import { isOnline, runOnceWhenOnline } from '../../online_monitor'
import i18next from 'i18next'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { unzipSync } from 'node:zlib'
import { readdirSync, rmSync, writeFileSync } from 'node:fs'
import { checkForRedistUpdates } from './redist'
import {
  gogConfigPath,
  gogInstalledConfigPath,
  gogdlAuthConfig,
  gogdlConfigPath
} from './constants'
import { BACKUP_PATHS, countInFile } from 'backend/importExport/constants'
import GOGGame from './games'
import type {
  LibraryManager,
  RunnerBackupPaths
} from 'common/types/game_manager'
import { readdir } from 'fs/promises'
import { statSync } from 'fs'

const library: Map<string, GameInfo> = new Map()
const installedGames: Map<string, InstalledInfo> = new Map()

const manifestPathOf = (appName: string) =>
  join(gogdlConfigPath, 'manifests', appName)

const formatImageUrl = (url: string | undefined, ext: 'webp' | 'jpg') =>
  url?.replace('{formatter}', '').replace('{ext}', ext)

/** Where the `goggame-*.info` files of a game are */
const infoFolder = (installPath: string, platform?: InstallPlatform) =>
  platform === 'osx' ? join(installPath, 'Contents', 'Resources') : installPath

const authHeaders = (accessToken?: string): Record<string, string> =>
  accessToken ? { Authorization: `Bearer ${accessToken}` } : {}

const saveInstalled = () =>
  installedGamesStore.set('installed', [...installedGames.values()])

/** Writes changes of an installed game to disk and shows them */
function updateInstalled(appName: string, changes: Partial<InstalledInfo>) {
  const game = library.get(appName)
  const installed = installedGames.get(appName)
  if (!game || !installed) return

  game.install = Object.assign(installed, changes)
  saveInstalled()
  sendFrontendMessage('pushGameToLibrary', game)
}

const redistGameInfo: GameInfo = {
  app_name: 'gog-redist',
  runner: 'gog',
  title: 'Galaxy Common Redistributables',
  canRunOffline: true,
  install: { is_dlc: true },
  is_installed: true,
  art_cover:
    'https://images.gog-statics.com/516af877f6a03199526d1ce5a76358b8f85f6b828764cf46c820f77ae8832fc5.jpg',
  art_square:
    'https://cdn2.steamgriddb.com/file/sgdb-cdn/grid/5fa80a0fb5ff0b2aaca6730ba213219b.png'
}

const CYBERPUNK_ID = '1423049311'

let isSyncingPlaytime = false
const saveSyncClientIds = new Map<string, string>()
const saveSyncLastKnown = new Map<string, GOGCloudSavesInfo>()
const remoteConfigCache = new Map<
  string,
  { info: GOGCloudSavesInfo; fetchedAt: number }
>()

export default class GOGLibraryManager implements LibraryManager {
  private readonly gameCache: Map<string, GOGGame> = new Map()

  async init() {
    await this.refresh()

    logInfo('Checking for existing gog manifests', { prefix: LogPrefix.Gog })
    await mkdir(join(gogdlConfigPath, 'manifests'), { recursive: true })
    runOnceWhenOnline(async () => {
      const credentials = await GOGUser.getCredentials()
      for (const appName of [...installedGames.keys()]) {
        await this.createMissingGogdlManifest(appName, credentials)
      }
    })
    runOnceWhenOnline(checkForRedistUpdates)
  }

  getGame(id: string): GOGGame {
    const game = this.gameCache.get(id) ?? new GOGGame(id)
    this.gameCache.set(id, game)
    return game
  }

  private async createMissingGogdlManifest(
    appName: string,
    credentials?: GOGCredentials
  ) {
    const manifestPath = manifestPathOf(appName)
    const installedData = installedGames.get(appName)
    if (
      !installedData ||
      installedData.platform === 'linux' ||
      existsSync(manifestPath)
    ) {
      return
    }
    // Pull the data, read info file from install dir if possible
    const res = await this.runRunnerCommand(
      ['import', installedData.install_path],
      {
        abortId: `${appName}-manifest-restore`,
        logMessagePrefix: `Getting data of ${appName}`
      }
    )

    try {
      const importData: GOGImportData = JSON.parse(res.stdout)
      const builds = await this.getBuilds(
        appName,
        installedData.platform,
        credentials?.access_token
      )
      const buildItems: BuildItem[] = builds.data.items
      const currentBuild = importData.buildId
        ? buildItems.find((item) => item.build_id === importData.buildId)
        : buildItems.find((item) => !item.branch)
      if (!currentBuild?.urls) {
        logError(`Unable to get current build of ${appName}`, LogPrefix.Gog)
        return
      }

      const { data } = await axiosClient.get<Buffer>(currentBuild.urls[0].url, {
        responseType: 'arraybuffer'
      })
      const manifestData = JSON.parse(
        (currentBuild.generation === 2 ? unzipSync(data) : data).toString()
      )

      manifestData.HGLPlatform = importData.platform
      manifestData.HGLInstallLanguage = importData.installedLanguage
      manifestData.HGLdlcs = importData.dlcs.map((dlc) => ({ id: dlc }))

      writeFileSync(manifestPath, JSON.stringify(manifestData), 'utf8')
    } catch (e) {
      logError([`Unable to get data of ${appName}:`, e], LogPrefix.Gog)
    }
  }

  async syncQueuedPlaytime() {
    if (isSyncingPlaytime) return
    const credentials = await GOGUser.getCredentials()
    if (!credentials) {
      logError(
        'Unable to sync queued playtime, credentials not present',
        LogPrefix.Gog
      )
      return
    }
    const queue = playtimeSyncQueue.get(credentials.user_id, [])
    if (!queue.length || isSyncingPlaytime) return
    isSyncingPlaytime = true

    const failed: GOGSessionSyncQueueItem[] = []
    try {
      for (const session of queue) {
        const posted = isOnline() && (await this.postPlaytimeSession(session))
        if (!posted) failed.push(session)
      }
      // Sessions which ended in the meantime were added after the ones above
      const added = playtimeSyncQueue
        .get(credentials.user_id, [])
        .slice(queue.length)
      playtimeSyncQueue.set(credentials.user_id, [...failed, ...added])
    } finally {
      isSyncingPlaytime = false
    }
    logInfo(
      [
        'Finished posting sessions to gameplay.gog.com',
        'failed:',
        failed.length
      ],
      LogPrefix.Gog
    )
  }

  /** @returns Whether GOG accepted the session */
  async postPlaytimeSession({
    session_date,
    time,
    appName
  }: GOGSessionSyncQueueItem) {
    try {
      const credentials = await GOGUser.getCredentials()
      if (!credentials) throw new Error('not logged in')
      const { status } = await axiosClient.post(
        `https://gameplay.gog.com/games/${appName}/users/${credentials.user_id}/sessions`,
        { session_date, time },
        { headers: authHeaders(credentials.access_token) }
      )
      if (status === 201) return true
      throw new Error(`unexpected status ${status}`)
    } catch (error) {
      logError(['Failed to post session:', error], LogPrefix.Gog)
      return false
    }
  }

  async getSaveSyncLocation(
    appName: string,
    install: InstalledInfo
  ): Promise<GOGCloudSavesInfo | undefined> {
    const syncPlatform = install.platform === 'osx' ? 'MacOS' : 'Windows'

    let clientId: string | undefined
    const manifestPath = manifestPathOf(appName)
    if (existsSync(manifestPath)) {
      try {
        const data: GOGv1Manifest | GOGv2Manifest = JSON.parse(
          readFileSync(manifestPath, { encoding: 'utf-8' })
        )
        clientId = clientIdFromManifest(data)
      } catch (err) {
        logWarning(
          [
            'Was not able to read clientId from manifest, falling back to info file:',
            err
          ],
          LogPrefix.Gog
        )
      }
    }

    clientId ??= this.readInfoFile(appName, install.install_path)?.clientId
    clientId ??= saveSyncClientIds.get(appName)

    if (!clientId) {
      logWarning(`No clientId for ${appName}. Cannot resolve save path`)
      return saveSyncLastKnown.get(appName)
    }
    saveSyncClientIds.set(appName, clientId)

    const cacheKey = `${clientId}:${syncPlatform}`
    const cached = remoteConfigCache.get(cacheKey)
    if (cached && Date.now() - cached.fetchedAt < GOG_REMOTE_CONFIG_TTL) {
      saveSyncLastKnown.set(appName, cached.info)
      return cached.info
    }

    const response = await axiosClient
      .get<GOGClientsResponse>(
        `https://remote-config.gog.com/components/galaxy_client/clients/${clientId}?component_version=${GOG_REMOTE_CONFIG_COMPONENT_VERSION}`
      )
      .catch((error) => {
        logError(
          ['Failed to get remote config information for', appName, ':', error],
          LogPrefix.Gog
        )
        return null
      })

    const saveInfo = parseGOGCloudStorage(response?.data, syncPlatform)
    if (saveInfo) {
      remoteConfigCache.set(cacheKey, { info: saveInfo, fetchedAt: Date.now() })
      saveSyncLastKnown.set(appName, saveInfo)
      return saveInfo
    }

    logWarning(
      ['Using previously discovered save locations for', appName],
      LogPrefix.Gog
    )
    return saveSyncLastKnown.get(appName)
  }

  private async getGalaxyLibrary(): Promise<GalaxyLibraryEntry[]> {
    const credentials = await GOGUser.getCredentials()
    if (!credentials) return []

    const url = new URL(
      `https://galaxy-library.gog.com/users/${credentials.user_id}/releases`
    )
    const entries: GalaxyLibraryEntry[] = []
    for (;;) {
      try {
        const { data } = await axiosClient.get<Library>(url.toString(), {
          timeout: 60 * 1000,
          headers: authHeaders(credentials.access_token)
        })
        // Half a library would look like games got removed
        if (!data.items?.length && entries.length) return []
        entries.push(...(data.items ?? []))
        if (!data.next_page_token) return entries
        url.searchParams.set('page_token', data.next_page_token)
      } catch (error) {
        logError(
          [
            'There was an error getting games library data',
            (error as AxiosError).message
          ],
          LogPrefix.Gog
        )
        return []
      }
    }
  }

  private async loadLocalLibrary() {
    for (const game of libraryStore.get('games', [])) {
      const install = installedGames.get(game.app_name)
      if (install && isOnline()) {
        await this.checkForOfflineInstallerChanges(game.app_name)
      }
      library.set(
        game.app_name,
        install ? { ...game, install, is_installed: true } : { ...game }
      )
    }
    saveInstalled()
  }

  async checkForOfflineInstallerChanges(appName: string) {
    // game could've been updated
    // DLC may've been installed etc..
    const installedGame = installedGames.get(appName)
    if (
      !installedGame ||
      installedGame.platform === 'linux' ||
      !existsSync(installedGame.install_path) ||
      existsSync(join(installedGame.install_path, '.gogdl-resume'))
    ) {
      return
    }

    // Update installed DLCs
    const installedProducts = this.listInstalledProducts(appName)
    const dlcs = installedProducts
      .filter((product) => product !== appName)
      .sort()
    const installedDLCs = [...(installedGame.installedDLCs ?? [])].sort()

    if (installedDLCs.join() !== dlcs.join()) {
      installedGame.installedDLCs = dlcs
      // Update gogdl manifest
      try {
        const manifestPath = manifestPathOf(appName)
        if (existsSync(manifestPath)) {
          const manifestData = JSON.parse(await readFile(manifestPath, 'utf8'))
          manifestData['HGLdlcs'] = dlcs.map((dlc) => ({ id: dlc }))
          await writeFile(manifestPath, JSON.stringify(manifestData), 'utf8')
        }
      } catch (e) {
        logWarning(['Failed to update gogdl manifest', e], LogPrefix.Gog)
      }
    }
    // Check buildId
    const data = this.readInfoFile(appName)
    if (data?.buildId && data.buildId !== installedGame.buildId) {
      // The game was updated, remove gogdl
      // manifest and re-import it
      rmSync(manifestPathOf(appName), { force: true })
      const credentials = await GOGUser.getCredentials()
      await this.createMissingGogdlManifest(appName, credentials)
      installedGame.buildId = data.buildId
    }
  }

  async refresh(): Promise<ExecResult> {
    const result: ExecResult = { stdout: '', stderr: '' }
    if (!GOGUser.isLoggedIn()) return result

    this.refreshInstalled()
    await this.loadLocalLibrary()
    library.set(redistGameInfo.app_name, redistGameInfo)

    const credentials = isOnline() && (await GOGUser.getCredentials())
    if (!credentials) return result
    logInfo('Getting GOG library', LogPrefix.Gog)
    const entries = await this.getGalaxyLibrary()
    if (!entries.length) {
      logError('There was an error Loading games library', LogPrefix.Gog)
      return result
    }

    apiInfoCache.use_in_memory() // Prevent blocking operations
    const loadGame = async (game: GalaxyLibraryEntry) => {
      const appName = String(game.external_id)
      const unifiedObject = await this.loadMetadata(game, credentials)
      if (!unifiedObject) return

      const oldData = library.get(unifiedObject.app_name)
      if (oldData) unifiedObject.folder_name = oldData.folder_name

      const install = installedGames.get(appName)
      // If game is installed, verify if installed game supports cloud saves
      if (install && install.platform !== 'linux') {
        const saveInfo = await this.getSaveSyncLocation(
          unifiedObject.app_name,
          install
        )

        if (saveInfo) {
          unifiedObject.cloud_save_enabled = saveInfo.enabled
          unifiedObject.gog_save_location = saveInfo.locations
        } else if (oldData?.gog_save_location) {
          unifiedObject.cloud_save_enabled = oldData.cloud_save_enabled
          unifiedObject.gog_save_location = oldData.gog_save_location
        }
      }
      // Install data doesn't belong into the library store
      library.set(
        unifiedObject.app_name,
        install
          ? { ...unifiedObject, install, is_installed: true }
          : { ...unifiedObject }
      )
      return unifiedObject
    }

    const games = (
      await mapLimit(
        entries.filter((entry) => entry.platform_id === 'gog'),
        8,
        loadGame
      )
    ).filter((game) => game !== undefined)

    apiInfoCache.commit() // Sync cache to drive
    libraryStore.set('games', [redistGameInfo, ...games])
    logGamesList('gog', games)
    logInfo('Saved games data', LogPrefix.Gog)

    return result
  }

  private async loadMetadata(
    { external_id, certificate }: GalaxyLibraryEntry,
    { access_token }: GOGCredentials
  ): Promise<GameInfo | undefined> {
    const appName = String(external_id)
    for (let retries = 4; retries >= 0; retries--) {
      try {
        const data = await this.getGamesdbData(
          'gog',
          appName,
          false,
          certificate,
          access_token
        )
        if (data) return this.gogToUnifiedInfo(data)
        break
      } catch {
        logError(
          `Error getting gamesdb data for ${appName} retries: ${retries}/5`,
          LogPrefix.Gog
        )
        if (retries) await new Promise((resolve) => setTimeout(resolve, 2000))
      }
    }

    const product = await this.getProductApi(
      appName,
      ['description'],
      access_token
    )
    if (!product) {
      logError(`Unable to load metadata for GOG game ${appName}`, LogPrefix.Gog)
      return
    }
    logWarning(
      `Using product API metadata for GOG game ${appName} because GamesDB data is unavailable`,
      LogPrefix.Gog
    )
    return productToGameInfo(product.data, appName)
  }

  getGameInfo(slug: string): GameInfo | undefined {
    return findGameInfo(slug, library, installedGames, libraryStore)
  }

  /**
   * Gets data metadata about game using gogdl info for current system,
   * gogdl data for linux contains different fields than windows and mac
   * this is handled but some fields may be unexepectedly empty, so watch out
   * Contains data like download size
   * @param appName
   * @param installPlatform
   * @param options object with a `branch` ('null' if undefined) and `build` properties
   * @returns InstallInfo object
   */
  async getInstallInfo(
    appName: string,
    installPlatform = 'windows',
    options?: { branch?: string; build?: string }
  ): Promise<GogInstallInfo | undefined> {
    const branch = options?.branch || 'null'
    const build = options?.build
    const password = privateBranchesStore.get(appName, '')

    installPlatform = installPlatform.toLowerCase()
    if (installPlatform === 'mac') installPlatform = 'osx'

    const storeKey = `${appName}_${installPlatform}_${branch}_${build}_${password}`
    const cache = installInfoStore.get(storeKey)
    if (cache) {
      logInfo(
        `Got install info from cache for ${appName} on ${installPlatform} platform`,
        LogPrefix.Gog
      )
      return cache
    }

    if (!isOnline()) {
      logWarning('App offline, unable to get install info')
      return
    }

    if (!(await GOGUser.getCredentials())) {
      logError('No credentials, cannot get install info', LogPrefix.Gog)
      return
    }
    const gameData = this.getGameInfo(appName)

    if (!gameData) {
      logError('Game data falsy in getInstallInfo', LogPrefix.Gog)
      return
    }

    // We can't calculate install sizes for Linux-native games, so call gogdl info with "windows"
    const commandParts = [
      'info',
      appName,
      '--os',
      installPlatform,
      ...(branch !== 'null' ? ['--branch', branch] : []),
      ...(build ? ['--build', build] : []),
      ...(password ? ['--password', password] : [])
    ]

    const res = await this.runRunnerCommand(commandParts, {
      abortId: appName,
      logMessagePrefix: 'Getting game metadata'
    })

    if (!res.stdout || res.abort) {
      logError(
        `stdout = ${!!res.stdout} and res.abort = ${!!res.abort} in getInstallInfo`,
        LogPrefix.Gog
      )
      if (res.stderr.includes("Game doesn't support content system api")) {
        return {
          game: {
            app_name: appName,
            title: gameData.title,
            launch_options: [],
            owned_dlc: [],
            version: '',
            branches: [],
            buildId: ''
          },
          manifest: {
            app_name: appName,
            disk_size: 0,
            download_size: 0,
            languages: [],
            versionEtag: '',
            dependencies: [],
            perLangSize: { '*': { download_size: 0, disk_size: 0 } }
          }
        }
      }
      return
    }

    if (res.error) {
      logError(
        ['Failed to get game metadata for', `${appName}:`, res.error],
        LogPrefix.Gog
      )
    }

    let gogInfo: GOGDLInstallInfo
    try {
      gogInfo = JSON.parse(res.stdout)
    } catch (error) {
      logError(
        ['Error when parsing JSON file on getInstallInfo', error],
        LogPrefix.Gog
      )
      return
    }

    const findGame = () => {
      const games = libraryStore.get('games', [])
      return { games, entry: games.find((game) => game.app_name === appName) }
    }
    let { games, entry } = findGame()
    if (!entry) {
      await this.refresh()
      ;({ games, entry } = findGame())
    }
    if (!entry) {
      logWarning(
        ['getInstallInfo:', appName, 'not found in libraryStore'],
        LogPrefix.Gog
      )
      return
    }

    const installed = installedGames.get(appName)
    if (
      !entry.gog_save_location &&
      installed &&
      installed.platform !== 'linux'
    ) {
      const saveInfo = await this.getSaveSyncLocation(appName, installed)
      if (saveInfo) {
        gameData.cloud_save_enabled = saveInfo.enabled
        gameData.gog_save_location = saveInfo.locations
      }
    }

    entry.folder_name = gogInfo.folder_name
    entry.gog_save_location = gameData.gog_save_location
    gameData.folder_name = gogInfo.folder_name
    libraryStore.set('games', games)
    library.set(appName, gameData)

    const preferred = i18next.languages.find((plang) =>
      gogInfo.languages.some((alang) => alang.startsWith(plang))
    )
    const language =
      (preferred &&
        gogInfo.languages.find((alang) => alang.startsWith(preferred))) ||
      gogInfo.languages[0]

    // Highest possible size (with DLCs) for display on game page: the parts
    // for all languages plus the ones for this language
    const sumSizes = (key: 'download_size' | 'disk_size') =>
      [gogInfo, ...gogInfo.dlcs].reduce(
        (sum, { size }) =>
          sum + (size['*']?.[key] || 0) + (size[language]?.[key] || 0),
        0
      )

    const info: GogInstallInfo = {
      game: {
        app_name: appName,
        title: gameData.title,
        owned_dlc: gogInfo.dlcs.map((dlc) => ({
          app_name: dlc.id,
          title: dlc.title,
          perLangSize: dlc.size
        })),
        version: gogInfo.versionName,
        launch_options: [],
        branches: gogInfo.available_branches,
        buildId: gogInfo.buildId
      },
      manifest: {
        download_size: gogInfo.download_size || sumSizes('download_size'),
        disk_size: gogInfo.disk_size || sumSizes('disk_size'),
        perLangSize: gogInfo.size,
        app_name: appName,
        languages: gogInfo.languages,
        versionEtag: gogInfo.versionEtag,
        builds: gogInfo?.builds?.items,
        dependencies: gogInfo.dependencies
      }
    }
    installInfoStore.set(storeKey, info)
    return info
  }

  /**
   * Loads installed data and adds it into a Map
   */
  refreshInstalled() {
    installedGames.clear()
    for (const game of installedGamesStore.get('installed', [])) {
      if (game.appName) installedGames.set(game.appName, game)
    }
  }

  async changeGameInstallPath(appName: string, newInstallPath: string) {
    const game = library.get(appName)
    if (!installedGames.has(appName) || !game?.folder_name) {
      logError(
        "Changing game install path failed: Game data couldn't be found",
        LogPrefix.Gog
      )
      return
    }
    updateInstalled(appName, {
      install_path:
        game.install.platform === 'osx'
          ? join(newInstallPath, game.folder_name)
          : newInstallPath
    })
  }

  async importGame(data: GOGImportData, executablePath: string) {
    const info = await this.getInstallInfo(data.appName)
    const gameData = library.get(data.appName)
    if (!info || !gameData) return
    const { disk_size } = info.manifest

    const installInfo: InstalledInfo = {
      appName: data.appName,
      install_path: executablePath,
      executable: executablePath,
      install_size: getFileSize(disk_size),
      install_size_bytes: disk_size,
      is_dlc: false,
      version: data.versionName,
      platform: data.platform,
      buildId: data.buildId,
      language: data.installedLanguage,
      installedDLCs: data.dlcs,
      installedWithDLCs: !!data.dlcs.length
    }
    installedGames.set(data.appName, installInfo)
    gameData.install = installInfo
    gameData.is_installed = true
    saveInstalled()
    await this.createMissingGogdlManifest(data.appName)
    await checkForRedistUpdates()
    sendFrontendMessage('pushGameToLibrary', gameData)
  }

  // This checks for updates of Windows and Mac titles
  // Linux installers need to be checked differently
  async listUpdateableGames(): Promise<string[]> {
    if (!isOnline() || !GOGUser.isLoggedIn()) return []
    const credentials = await GOGUser.getCredentials()
    const updateable: string[] = []
    await mapLimit([...installedGames.values()], 8, async (game) => {
      if (!game.appName) return

      if (game.pinnedVersion) {
        logWarning(
          ['Game', game.appName, 'has pinned version, update check skipped'],
          { prefix: LogPrefix.Gog }
        )
        return
      }
      // use different check for linux games
      const hasUpdate =
        game.platform === 'linux'
          ? await this.hasNewLinuxInstaller(game)
          : await this.checkForGameUpdate(game, credentials?.access_token)
      if (hasUpdate) updateable.push(game.appName)
    })
    logInfo(`Found ${updateable.length} game(s) to update`, LogPrefix.Gog)
    return updateable
  }

  async getBuilds(appName: string, platform: string, access_token?: string) {
    const url = new URL(
      `https://content-system.gog.com/products/${appName}/os/${platform}/builds?generation=2&_version=2`
    )
    const password = privateBranchesStore.get(appName, '')

    if (password) url.searchParams.set('password', password)

    return axiosClient.get(url.toString(), {
      headers: authHeaders(access_token)
    })
  }

  /** Asks for the newest build of the branch the game is on */
  async getMetaResponse(
    { appName, platform, branch }: InstalledInfo,
    etag?: string,
    access_token?: string
  ) {
    const response = await this.getBuilds(
      appName!,
      platform,
      access_token
    ).catch((error) => {
      logWarning([`Could not get the builds of ${appName}:`, error], {
        prefix: LogPrefix.Gog
      })
      return undefined
    })
    const builds: BuildItem[] = response?.data?.items ?? []
    const build =
      builds.find((item) => (item.branch || undefined) === branch) ?? builds[0]

    for (const { url } of build?.urls ?? []) {
      try {
        const { status, headers } = await axiosClient.get(url, {
          headers: etag ? { 'If-None-Match': etag } : undefined,
          validateStatus: (status) => status === 200 || status === 304
        })
        return { status, etag: headers.etag as string | undefined }
      } catch (e) {
        logDebug(
          `Failed to obtain manifest from CDN for ${appName}, ignoring ${e}`,
          LogPrefix.Gog
        )
      }
    }
    return { status: 304, etag }
  }

  private async checkForGameUpdate(game: InstalledInfo, access_token?: string) {
    const { versionEtag } = game
    const { status, etag } = await this.getMetaResponse(
      game,
      versionEtag,
      access_token
    )
    return status === 200 && etag !== versionEtag
  }

  /**
   * Convert GamesDBData and ProductEndpointData objects to GameInfo
   * That way it will be easly accessible on frontend
   */
  gogToUnifiedInfo(info: GamesDBData): GameInfo | undefined {
    if (
      !['game', 'mod'].includes(info.type) ||
      !info.game.visible_in_library ||
      !info.external_id
    ) {
      return
    }
    const { game } = info
    const background = formatImageUrl(game.background?.url_format, 'webp')
    const art_cover =
      formatImageUrl(game.logo?.url_format, 'jpg') ?? background ?? ''
    const icon = formatImageUrl(
      game.square_icon?.url_format || game.icon?.url_format,
      'jpg'
    )

    const supports = (system: string) =>
      info.supported_operating_systems.some(({ slug }) => slug === system)
    const isMacNative = supports('osx')
    const isLinuxNative = supports('linux')

    return {
      runner: 'gog',
      developer: game.developers.map((dev) => dev.name).join(', '),
      app_name: String(info.external_id),
      art_cover,
      art_square:
        formatImageUrl(game.vertical_cover?.url_format, 'jpg') || art_cover, // fallback to art_cover if undefined
      art_background: background,
      cloud_save_enabled: false,
      art_icon: icon,
      extra: {
        about: { description: info.summary['*'], shortDescription: '' },
        reqs: [],
        genres: game.genres.map((genre) => genre.name['*'])
      },
      folder_name: '',
      install: {
        is_dlc: false
      },
      is_installed: false,
      save_folder: '',
      title: ((info.title['*'] || game.title['*']) ?? '').trim(),
      canRunOffline: true,
      is_mac_native: isMacNative,
      is_linux_native: isLinuxNative,
      availablePlatforms: availablePlatforms(isLinuxNative, isMacNative),
      thirdPartyManagedApp: undefined
    }
  }
  /**
   * Fetches data from gog about game
   * https://api.gog.com/v2/games
   * @param appName
   * @param lang optional language (falls back to english if is not supported)
   * @returns plain API response
   */
  async getGamesData(appName: string, lang?: string) {
    const response = await axiosClient
      .get(`https://api.gog.com/v2/games/${appName}`, {
        params: { locale: lang || 'en-US' }
      })
      .catch(() => null)
    return response?.data ?? null
  }
  /**
   * Creates Array based on returned from API
   * If no recommended data is present it just stays empty
   * There always should be minumum requirements
   * @param apiData
   * @param os
   * @returns parsed data used when rendering requirements on GamePage
   */
  createReqsArray(
    apiData: Awaited<ReturnType<GOGLibraryManager['getGamesData']>>,
    os: 'windows' | 'linux' | 'osx'
  ) {
    const system = apiData?._embedded.supportedOperatingSystems.find(
      (value: { operatingSystem: { name: string } }) =>
        value.operatingSystem.name === os
    )
    const [minimum, recommended] = system?.systemRequirements ?? []
    if (!minimum) return []

    type Requirement = { name: string; description: string }
    return (minimum.requirements as Requirement[])
      .map(({ name, description }, i) => ({
        title: name.replace(':', ''),
        minimum: description,
        recommended: recommended && recommended.requirements[i]?.description
      }))
      .filter((requirement) => requirement.minimum)
  }

  /* Get product ids installed in for given game
   */
  listInstalledProducts(appName: string): string[] {
    const installed = installedGames.get(appName)
    if (!installed) return []
    const root = infoFolder(installed.install_path, installed.platform)
    if (!existsSync(root)) return []

    return readdirSync(root).flatMap(
      (file) => file.match(/goggame-(\d+)\.info/)?.[1] ?? []
    )
  }

  /**
   * Reads goggame-appName.info file and returns JSON object of it
   * @param appName
   */
  readInfoFile(
    appName: string,
    installPath?: string
  ): GOGGameDotInfoFile | undefined {
    const install = this.getGameInfo(appName)?.install
    installPath ??= install?.install_path
    if (!installPath) return

    const readJson = <T>(extension: 'info' | 'id'): T | undefined => {
      const file = join(
        infoFolder(installPath, install?.platform),
        `goggame-${appName}.${extension}`
      )
      if (!existsSync(file)) return
      try {
        return JSON.parse(readFileSync(file, 'utf-8'))
      } catch (error) {
        logError([`Error reading ${file}:`, error], LogPrefix.Gog)
        return
      }
    }

    const info = readJson<GOGGameDotInfoFile>('info')
    if (info && !info.buildId) {
      info.buildId = readJson<GOGGameDotIdFile>('id')?.buildId
    }
    return info
  }

  getExecutable(appName: string): string {
    const jsonData = this.readInfoFile(appName)
    if (!jsonData) {
      throw new Error('No game metadata, cannot get executable')
    }
    const { playTasks } = jsonData
    const primary = playTasks.find((task) => task.isPrimary) ?? playTasks[0]
    if (!primary) {
      throw new Error('No play tasks in game metadata')
    }

    if (primary.type === 'URLTask') {
      throw new Error(
        'Primary play task is an URL task, not sure what to do here'
      )
    }

    return primary.workingDir
      ? join(primary.workingDir, primary.path)
      : primary.path
  }

  /**
   * This function can be also used with outher stores
   * This endpoint doesn't require user to be authenticated.
   * @param store Indicates a store we have game_id from, like: epic, itch, humble, gog, uplay
   * @param game_id ID of a game
   * @param forceUpdate (optional) force data update check
   * @param certificate (optional) Galaxy library certificate
   * @param accessToken (optional) GOG Galaxy access token
   * @returns undefined if GOG does not know the game
   */
  async getGamesdbData(
    store: string,
    game_id: string,
    forceUpdate?: boolean,
    certificate?: string,
    accessToken?: string
  ): Promise<GamesDBData | undefined> {
    if (store == 'humble-bundle') {
      store = 'humble'
    }
    const pieceId = `${store}_${game_id}`
    const cachedData = !forceUpdate ? apiInfoCache.get(pieceId) : null
    if (cachedData?.id) return cachedData

    const url = `https://gamesdb.gog.com/platforms/${store}/external_releases/${game_id}`
    const headers = {
      ...(certificate ? { 'X-GOG-Library-Cert': certificate } : {}),
      ...authHeaders(accessToken)
    }

    const response = await axiosClient
      .get<GamesDBData>(url, { headers })
      .catch((error: AxiosError) => {
        logError(
          [
            `Was not able to get GamesDB data for ${game_id}`,
            error.response?.data
          ],
          LogPrefix.ExtraGameInfo
        )
        if (error.response?.status === 404) {
          return null
        }
        throw new Error('connection error', { cause: error })
      })

    if (response) apiInfoCache.set(pieceId, response.data)
    return response?.data
  }

  /**
   * Handler of https://api.gog.com/products/ endpoint
   * @param appName id of game
   * @param expand expanded results to be returned
   * @returns raw axios response, or null if there was a error
   */
  async getProductApi(
    appName: string,
    expand: string[] = [],
    accessToken?: string
  ): Promise<AxiosResponse<ProductsEndpointData> | null> {
    const url = new URL(`https://api.gog.com/products/${appName}`)
    url.searchParams.set('locale', i18next.language)
    if (expand.length > 0) {
      url.searchParams.set('expand', expand.join(','))
    }

    return axiosClient
      .get<ProductsEndpointData>(url.toString(), {
        headers: authHeaders(accessToken)
      })
      .catch(() => null)
  }

  private async hasNewLinuxInstaller({ appName, version }: InstalledInfo) {
    const installer = await this.getLinuxInstallerInfo(appName!)
    return !!installer && installer.version !== version
  }

  async getLinuxInstallerInfo(
    appName: string
  ): Promise<{ version: string } | undefined> {
    const response = await this.getProductApi(appName, ['downloads'])
    const installer = response?.data?.downloads?.installers?.find(
      ({ os }) => os === 'linux'
    )
    return installer && { version: installer.version }
  }

  /**
   * Runs GOGDL with the given command
   * Note: For more comments, see runLegendaryCommand
   * @param commandParts The command to run, e. g. 'update', 'install'...
   */
  async runRunnerCommand(
    commandParts: string[],
    options: CallRunnerOptions = {}
  ): Promise<ExecResult> {
    const { dir, bin } = getGOGdlBin()

    options.env ??= {}
    options.env.GOGDL_CONFIG_PATH = dirname(gogdlConfigPath)

    const res = await callRunner(
      ['--auth-config-path', gogdlAuthConfig, ...commandParts],
      { name: 'gog', logPrefix: LogPrefix.Gog, bin, dir },
      options
    )
    // gogdl reports a failed download (e.g. a patch that can't be applied) only through its exit code.
    // Not checked for other commands: `launch` exits with the game's own status.
    const isDownload = ['download', 'update', 'repair', 'redist'].includes(
      commandParts[0]
    )
    if (
      isDownload &&
      typeof res.exitCode === 'number' &&
      res.exitCode !== 0 &&
      !res.error &&
      !res.abort
    ) {
      res.error = `gogdl exited with code ${res.exitCode}`
    }
    return res
  }

  getLaunchOptions(appName: string): LaunchOption[] {
    const info = this.readInfoFile(appName)
    const options = (info?.playTasks ?? []).flatMap((task, index) =>
      task.type === 'FileTask' && !task.isHidden && task.category !== 'document'
        ? {
            name: task.name || info!.name,
            parameters: `--prefer-task ${index}` // gogdl parameter to launch specific task
          }
        : []
    )
    return options.length < 2 ? [] : options
  }

  changeVersionPinnedStatus(appName: string, status: boolean) {
    updateInstalled(appName, { pinnedVersion: status })
  }

  setCyberpunkModConfig(props: { enabled: boolean; modsToLoad: string[] }) {
    updateInstalled(CYBERPUNK_ID, {
      cyberpunk: { modsEnabled: props.enabled, modsToLoad: props.modsToLoad }
    })
  }

  async getCyberpunkMods(): Promise<string[]> {
    const gameInfo = this.getGameInfo(CYBERPUNK_ID)
    if (!gameInfo?.install?.install_path) return []

    const modsPath = join(gameInfo.install.install_path, 'mods')
    if (!existsSync(modsPath)) {
      return []
    }
    const entries = await readdir(modsPath, { withFileTypes: true })
    return entries
      .filter(({ name }) => {
        const modPath = join(modsPath, name)
        // Follows links, mods can be one
        return (
          existsSync(join(modPath, 'info.json')) &&
          statSync(modPath).isDirectory()
        )
      })
      .map(({ name }) => name)
  }

  getBackupPaths(): RunnerBackupPaths {
    return {
      credentials: [
        {
          source: () => gogConfigPath,
          destInZip: BACKUP_PATHS.credentials.gogConfig
        },
        {
          // gogdl reads tokens directly from auth.json via `gogdl auth`.
          // Without it, a restored config.json says isLoggedIn=true but every
          // call fails because gogdl has no access/refresh token to use.
          source: () => gogdlAuthConfig,
          destInZip: BACKUP_PATHS.credentials.gogAuth
        }
      ],
      libraryCache: [
        {
          source: () => libraryStore.path,
          destInZip: BACKUP_PATHS.libraryCache.gogLibrary
        }
      ],
      installedGames: {
        source: () => gogInstalledConfigPath,
        destInZip: BACKUP_PATHS.libraryCache.gogInstalled,
        countGames: () =>
          countInFile(gogInstalledConfigPath, (data) => data.installed)
      }
    }
  }
}
