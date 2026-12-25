import { existsSync, mkdirSync, readFileSync, readdirSync } from 'graceful-fs'

import {
  GameInfo,
  CallRunnerOptions,
  ExecResult,
  InstallPlatform,
  LaunchOption
} from 'common/types'
import {
  InstalledJsonMetadata,
  GameMetadata,
  LegendaryInstallInfo,
  LegendaryInstallPlatform,
  ResponseDataLegendaryAPI,
  SelectiveDownload,
  GameOverride,
  EpicPlaytimeQueueItem,
  EpicPlaytimeSession
} from 'common/types/legendary'
import { LegendaryUser } from './user'
import {
  formatEpicStoreUrl,
  getLegendaryBin,
  isEpicServiceOffline,
  getFileSize,
  axiosClient
} from '../../utils'
import {
  logDebug,
  logError,
  logInfo,
  LogPrefix,
  logWarning
} from 'backend/logger'
import {
  epicPlaytimeMachineId,
  epicPlaytimeSyncQueue,
  gamesOverrideStore,
  installStore,
  libraryStore
} from './electronStores'
import { callRunner } from '../../launcher'
import { GlobalConfig } from 'backend/config'
import { dirname, join } from 'path'
import { isOnline } from 'backend/online_monitor'
import {
  LegendaryCommand,
  LegendaryAppName,
  LegendaryPlatform
} from './commands'
import { Path } from 'backend/schemas'
import shlex from 'shlex'
import thirdParty from './thirdParty'
import { Entries } from 'type-fest'
import {
  legendaryConfigPath,
  legendaryInstalled,
  legendaryMetadata,
  legendaryUserInfo,
  thirdPartyInstalled
} from './constants'
import { isWindows } from 'backend/constants/environment'
import { LibraryManager, RunnerBackupPaths } from 'common/types/game_manager'
import { BACKUP_PATHS, countInFile } from 'backend/importExport/constants'
import LegendaryGame from './games'
import {
  buildPlaytimeSession,
  getPlaytimeTotals,
  isRetryableStatus,
  postPlaytimeSession
} from './playtime'
import { httpStatus, summarizeError } from 'backend/utils/text'
import { randomUUID } from 'node:crypto'

/** legendary keeps its lists as JSON next to its config */
function readLegendaryJson<T>(name: string): Record<string, T> {
  const file = join(legendaryConfigPath, name)
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(readFileSync(file, 'utf-8'))
  } catch (error) {
    logError([`Failed to read ${file}:`, error], LogPrefix.Legendary)
    return {}
  }
}

const fallBackImage = 'fallback'

let isSyncingPlaytime = false
const allGames: Set<string> = new Set()
let installedGames: Map<string, InstalledJsonMetadata> = new Map()
const library: Map<string, GameInfo> = new Map()

function getEpicMachineId(): string {
  const machineId = epicPlaytimeMachineId.get('machineId') ?? randomUUID()
  epicPlaytimeMachineId.set('machineId', machineId)
  return machineId
}

export default class LegendaryLibraryManager implements LibraryManager {
  private readonly gameCache: Map<LegendaryAppName, LegendaryGame> = new Map()

  async init() {
    this.loadGamesInAccount()
    this.refreshInstalled()
  }

  getGame(id: string): LegendaryGame {
    const appName = LegendaryAppName.parse(id)
    const game = this.gameCache.get(appName) ?? new LegendaryGame(appName)
    this.gameCache.set(appName, game)
    return game
  }

  /**
   * Loads all of the user's games into `allGames`
   */
  loadGamesInAccount() {
    if (!existsSync(legendaryMetadata)) return
    for (const filename of readdirSync(legendaryMetadata)) {
      // This shouldn't ever happen, but just in case
      if (filename.endsWith('.json')) allGames.add(filename.slice(0, -5))
    }
  }

  private lastListing?: { time: number; result: Promise<ExecResult> }

  private async listGames(maxAge = 0): Promise<ExecResult> {
    const last = this.lastListing
    if (last && Date.now() - last.time < maxAge) {
      const result = await last.result
      if (!result.error && !result.abort) return result
    }
    const result = this.runRunnerCommand(
      { subcommand: 'list', '--third-party': true },
      { abortId: 'legendary-refresh' }
    )
    this.lastListing = { time: Date.now(), result }
    return result
  }

  /**
   * Refresh games in the user's library.
   */
  private async refreshLegendary(): Promise<ExecResult> {
    logInfo('Refreshing Epic Games...', LogPrefix.Legendary)
    if (await isEpicServiceOffline()) {
      logWarning(
        'Epic is Offline right now, cannot update game list!',
        LogPrefix.Backend
      )
      return { stderr: 'Epic offline, unable to update game list', stdout: '' }
    }

    const res = await this.listGames()

    if (res.error) {
      logError(['Failed to refresh library:', res.error], LogPrefix.Legendary)
    }
    return res
  }

  /**
   * Refresh `installedGames` from file.
   */
  public refreshInstalled() {
    installedGames = new Map([
      ...Object.entries(
        readLegendaryJson<InstalledJsonMetadata>('installed.json')
      ),
      ...thirdParty.getInstalledGames()
    ])
  }

  async getEpicPlaytime(appName: string): Promise<number | undefined> {
    if (!isOnline()) return
    try {
      const auth = await LegendaryUser.getAuthToken()
      if (!auth) return
      const totals = await getPlaytimeTotals(
        auth.accessToken,
        auth.accountId
      ).catch(async (error) => {
        if (httpStatus(error) !== 401) throw error
        const fresh = await LegendaryUser.getAuthToken(true)
        if (!fresh) return undefined
        return getPlaytimeTotals(fresh.accessToken, fresh.accountId, {
          forceRefresh: true
        })
      })
      return totals?.[appName] || undefined
    } catch (error) {
      logWarning(
        ['Failed to get playtime for', appName, summarizeError(error)],
        LogPrefix.Legendary
      )
      return
    }
  }

  async postEpicPlaytimeSession(
    session: EpicPlaytimeSession
  ): Promise<{ status: number } | null> {
    const body = buildPlaytimeSession(
      session.appName,
      new Date(session.startTime),
      new Date(session.endTime),
      getEpicMachineId()
    )

    const post = async (auth: { accessToken: string; accountId: string }) => {
      try {
        const status = await postPlaytimeSession(
          auth.accessToken,
          auth.accountId,
          body
        )
        return { status }
      } catch (error) {
        const status = httpStatus(error)
        if (status === undefined) {
          logDebug(
            ['Failed to post playtime session:', summarizeError(error)],
            LogPrefix.Legendary
          )
          return null
        }
        return { status }
      }
    }

    let auth = await LegendaryUser.getAuthToken()
    if (!auth) {
      logWarning(
        'Unable to post playtime session, credentials not present',
        LogPrefix.Legendary
      )
      return null
    }

    let result = await post(auth)

    if (result?.status === 401) {
      auth = await LegendaryUser.getAuthToken(true)
      if (!auth) {
        return result
      }
      result = await post(auth)
    }

    return result
  }

  async syncQueuedEpicPlaytime() {
    if (isSyncingPlaytime || !isOnline()) return

    const auth = await LegendaryUser.getAuthToken()
    if (!auth) {
      logWarning(
        'Unable to sync queued playtime, credentials not present',
        LogPrefix.Legendary
      )
      return
    }

    const queue = epicPlaytimeSyncQueue.get('queue', [])
    // Another sync may have started while the token was read
    if (!queue.length || isSyncingPlaytime) return

    isSyncingPlaytime = true
    const failed: EpicPlaytimeQueueItem[] = []

    try {
      for (const item of queue) {
        if (item.accountId !== undefined && item.accountId !== auth.accountId) {
          logWarning(
            [
              'Discarding playtime session for',
              item.session.appName,
              'queued for another Epic account'
            ],
            LogPrefix.Legendary
          )
          continue
        }

        const response = await this.postEpicPlaytimeSession(item.session)

        if (response && response.status >= 200 && response.status < 300) {
          continue
        }

        if (response && !isRetryableStatus(response.status)) {
          logWarning(
            [
              'Discarding playtime session for',
              item.session.appName,
              'rejected with HTTP',
              `${response.status}`
            ],
            LogPrefix.Legendary
          )
          continue
        }

        failed.push(item)
      }
    } finally {
      // Sessions which ended in the meantime were added after the ones above
      const added = epicPlaytimeSyncQueue.get('queue', []).slice(queue.length)
      epicPlaytimeSyncQueue.set('queue', [...failed, ...added])
      isSyncingPlaytime = false
    }

    logInfo(
      ['Finished posting playtime sessions to Epic', 'failed:', failed.length],
      LogPrefix.Legendary
    )
  }

  /**
   * Get the game info of all games in the library
   *
   * @returns Array of objects.
   */
  async refresh(): Promise<ExecResult | null> {
    logInfo('Refreshing library...', LogPrefix.Legendary)
    const result: ExecResult = { stdout: '', stderr: '' }
    if (!LegendaryUser.isLoggedIn()) return result

    await this.refreshLegendary()
    this.loadGamesInAccount()
    this.refreshInstalled()

    if (existsSync(legendaryMetadata)) {
      allGames.forEach((appName) => this.loadFile(appName))
    }
    const arr = Array.from(library.values())
    libraryStore.set('library', arr)
    logInfo(
      ['Game list updated, got', `${arr.length}`, 'games & DLCs'],
      LogPrefix.Legendary
    )
    return result
  }

  /**
   * Get game info for a particular game.
   *
   * @param appName The AppName of the game you want the info of
   * @param forceReload Discards game info in `library` and always reads info from metadata files
   * @returns GameInfo
   */
  getGameInfo(appName: string, forceReload = false): GameInfo | undefined {
    if (!this.hasGame(appName)) {
      logWarning(
        ['Requested game', appName, 'was not found in library'],
        LogPrefix.Legendary
      )
      return undefined
    }
    // We have the game, but info wasn't loaded yet
    if (!library.has(appName) || forceReload) {
      this.loadFile(appName)
    }
    return library.get(appName)
  }

  /**
   * Get game info for a particular game.
   */
  async getInstallInfo(
    appName: string,
    installPlatform: InstallPlatform,
    { retries = 3 }: { retries?: number } = {}
  ): Promise<LegendaryInstallInfo> {
    const platform = LegendaryPlatform.parse(installPlatform)
    const cacheKey = `${appName}_${platform}`
    const cache = installStore.get(cacheKey)
    if (cache?.manifest) {
      logDebug('Using cached install info', LogPrefix.Legendary)
      return cache
    }

    logInfo(`Getting more details with 'legendary info'`, LogPrefix.Legendary)
    const command: LegendaryCommand = {
      subcommand: 'info',
      appName: LegendaryAppName.parse(appName),
      '--json': true,
      '--platform': platform
    }
    if (await isEpicServiceOffline()) command['--offline'] = true

    for (; ; retries--) {
      const res = await this.runRunnerCommand(command, { abortId: appName })
      if (res.error) {
        logError(
          ['Failed to get more details:', res.error],
          LogPrefix.Legendary
        )
      }
      let info: LegendaryInstallInfo
      try {
        info = JSON.parse(res.stdout)
      } catch (error) {
        throw Error(
          `Failed to parse install info for ${appName} with: ${error}`,
          { cause: error }
        )
      }
      if (info.manifest) {
        installStore.set(cacheKey, info)
        return info
      }
      const problem = `Install info for ${appName} does not include manifest data`
      if (retries <= 1) throw Error(problem)
      logWarning(`${problem}. Retrying.`, LogPrefix.Legendary)
    }
  }

  /**
   * Obtain a list of updateable games.
   *
   * @returns App names of updateable games.
   */
  async listUpdateableGames(): Promise<string[]> {
    if (!LegendaryUser.isLoggedIn() || !isOnline()) return []
    if (await isEpicServiceOffline()) {
      logWarning(
        'Epic servers are offline, cannot check for game updates',
        LogPrefix.Backend
      )
      return []
    }

    // The library was usually refreshed just before, with the same command
    const res = await this.listGames(60_000)
    if (res.abort) return []
    if (res.error) {
      logError(
        ['Failed to check for game updates:', res.error],
        LogPrefix.Legendary
      )
      return []
    }

    // `legendary list` wrote the newest versions to `assets.json`, one list
    // for each platform
    const assets =
      readLegendaryJson<{ app_name: string; build_version: string }[]>(
        'assets.json'
      )
    const newestVersions = new Map(
      Object.entries(assets).flatMap(([platform, games]) =>
        games.map((game): [string, string] => [
          `${platform}:${game.app_name}`,
          game.build_version
        ])
      )
    )

    const updateable = Object.entries(
      readLegendaryJson<InstalledJsonMetadata>('installed.json')
    ).flatMap(([appName, { version, platform }]) => {
      const newest = newestVersions.get(`${platform}:${appName}`)
      if (!newest) {
        logWarning(
          [
            'Game with AppName',
            appName,
            'is installed but was not found on account'
          ],
          LogPrefix.Legendary
        )
      }
      if (!newest || newest === version) return []
      logDebug(
        ['Update is available for', `${appName}:`, version, '!=', newest],
        LogPrefix.Legendary
      )
      return appName
    })
    logInfo(`Found ${updateable.length} game(s) to update`, LogPrefix.Legendary)
    return updateable
  }

  /**
   * Change the install path for a given game.
   *
   * DOES NOT MOVE FILES. Use `LegendaryGame.moveInstall` instead.
   *
   * @param appName
   * @param newPath
   */
  async changeGameInstallPath(appName: string, newPath: string) {
    const libraryGameInfo = library.get(appName)
    if (libraryGameInfo) libraryGameInfo.install.install_path = newPath
    else {
      logWarning(
        `library game info not found in changeGameInstallPath for ${appName}`,
        LogPrefix.Legendary
      )
    }

    const installedGameInfo = installedGames.get(appName)
    if (installedGameInfo) installedGameInfo.install_path = newPath
    else {
      logWarning(
        `installed game info not found in changeGameInstallPath for ${appName}`,
        LogPrefix.Legendary
      )
    }

    const { error } = await this.runRunnerCommand(
      {
        subcommand: 'move',
        appName: LegendaryAppName.parse(appName),
        newBasePath: Path.parse(dirname(newPath)),
        '--skip-move': true
      },
      { abortId: appName }
    )

    if (error) {
      logError(
        ['Failed to set install path for', `${appName}:`, error],
        LogPrefix.Legendary
      )
    }
  }

  /**
   * Change the install state of a game without a complete library reload.
   *
   * @param appName
   * @param state true if its installed, false otherwise.
   */
  installState(appName: string, state: boolean) {
    if (!state) installedGames.delete(appName)
    this.loadFile(appName)
  }

  private loadGameMetadata(appName: string): GameMetadata {
    const fullPath = join(legendaryMetadata, appName + '.json')
    return JSON.parse(readFileSync(fullPath, 'utf-8'))
  }

  /**
   * Loads the metadata of a game into our in-memory library. Leaves out
   * everything which is not a game for a computer.
   */
  private loadFile(app_name: string) {
    let metadata: GameMetadata['metadata']
    try {
      metadata = this.loadGameMetadata(app_name).metadata
    } catch (error) {
      logError(
        [`Failed to parse metadata for ${app_name}:`, error],
        LogPrefix.Legendary
      )
      return
    }

    const {
      namespace,
      description,
      shortDescription = '',
      keyImages = [],
      title,
      developer,
      dlcItemList,
      releaseInfo = [],
      customAttributes,
      categories = [],
      mainGameItem
    } = metadata

    // Unreal Engine content and mods
    const ignored = ['assets', 'asset-format', 'plugins', 'projects', 'mods']
    if (
      namespace === 'ue' ||
      categories.some(({ path }) => ignored.includes(path))
    ) {
      return
    }

    // games that are only available for Android or iOS, obtained from the Epic Mobile Store app
    const isMobileOnly = releaseInfo.every(({ platform }) =>
      platform?.every((name) => name === 'Android' || name === 'iOS')
    )
    if (isMobileOnly) return

    if (!customAttributes) {
      logWarning(['Incomplete metadata for', app_name], LogPrefix.Legendary)
    }
    if (!releaseInfo[0].platform) {
      logWarning(['No platforms info for', app_name], LogPrefix.Legendary)
    }

    const thirdPartyManagedApp =
      customAttributes?.ThirdPartyManagedApp?.value ||
      customAttributes?.ThirdPartyManagedProvider?.value ||
      undefined
    const managedBy = thirdPartyManagedApp?.toLowerCase() ?? ''

    const info = installedGames.get(app_name)
    const installSize = Number(info?.install_size ?? 0)
    const save_folder =
      (info?.platform === 'Mac'
        ? customAttributes?.CloudSaveFolder_MAC?.value
        : customAttributes?.CloudSaveFolder?.value) ?? ''

    const image = (...types: string[]) =>
      keyImages.find(({ type }) => types.includes(type))?.url
    const wide = image('DieselGameBox', 'OfferImageWide')
    const tall = image('DieselGameBoxTall', 'OfferImageTall')

    // some DLCs have no platforms, but might reference the base game with them
    const platforms: LegendaryInstallPlatform[] =
      releaseInfo[0].platform ?? mainGameItem?.releaseInfo[0]?.platform ?? []

    library.set(app_name, {
      app_name,
      art_cover: wide || tall || fallBackImage,
      art_logo: image('DieselGameBoxLogo'),
      art_square:
        tall || image('DieselStoreFrontTall') || wide || fallBackImage,
      cloud_save_enabled: Boolean(save_folder),
      developer,
      extra: {
        about: { description, shortDescription },
        reqs: [],
        storeUrl: formatEpicStoreUrl(title)
      },
      dlcList: dlcItemList,
      folder_name: customAttributes?.FolderName?.value ?? app_name,
      install: {
        executable: info?.executable,
        install_path: info?.install_path,
        install_size: installSize ? getFileSize(installSize) : '0',
        install_size_bytes: installSize,
        is_dlc: Boolean(mainGameItem),
        version: info?.version,
        platform: info?.platform
      },
      is_installed: info !== undefined,
      namespace,
      is_mac_native: info ? info.platform === 'Mac' : platforms.includes('Mac'),
      save_folder,
      save_path: info?.save_path,
      title,
      canRunOffline: customAttributes?.CanRunOffline?.value === 'true',
      thirdPartyManagedApp,
      isEAManaged: ['origin', 'the ea app'].includes(managedBy),
      isUbisoftManaged: managedBy === 'ubisoftconnect',
      is_linux_native: false,
      runner: 'legendary',
      store_url: formatEpicStoreUrl(title)
    })
  }

  /**
   * Checks if a game is in the users account
   * @param appName The game to search for
   * @returns True = Game is in account, False = Game is not in account
   */
  hasGame = (appName: string) => allGames.has(appName)

  async runRunnerCommand(
    command: LegendaryCommand,
    options?: CallRunnerOptions
  ): Promise<ExecResult> {
    const { dir, bin } = getLegendaryBin()

    // Set LEGENDARY_CONFIG_PATH to a custom, Zero-specific location so user-made
    // changes to Legendary's main config file don't affect us
    options ??= {}
    options.env ??= {}
    options.env['LEGENDARY_CONFIG_PATH'] = legendaryConfigPath

    const commandParts = this.commandToArgsArray(command)

    // Legendary only honors global options like `-A` before the subcommand,
    // so they are added here instead of through `LegendaryCommand`.
    // Unset (0) keeps Legendary's own default of 10 seconds
    const { legendaryApiTimeout = 0 } = GlobalConfig.get().getSettings()
    if (legendaryApiTimeout > 0) {
      commandParts.unshift('-A', legendaryApiTimeout.toString())
    }

    return callRunner(
      commandParts,
      { name: 'legendary', logPrefix: LogPrefix.Legendary, bin, dir },
      options
    )
  }

  async getGameOverride(): Promise<GameOverride> {
    const cached = gamesOverrideStore.get('gamesOverride')
    if (cached) return cached

    try {
      const {
        data: { game_overrides }
      } = await axiosClient.get<ResponseDataLegendaryAPI>(
        'https://heroic.legendary.gl/v1/version.json'
      )
      if (game_overrides)
        gamesOverrideStore.set('gamesOverride', game_overrides)
      return game_overrides
    } catch (error) {
      logWarning(['Error fetching Legendary API:', error], LogPrefix.Legendary)
      throw error
    }
  }

  async getGameSdl(appName: string): Promise<SelectiveDownload[]> {
    try {
      const response = await axiosClient.get<Record<string, SelectiveDownload>>(
        `https://heroic.legendary.gl/v1/sdl/${appName}.json`
      )

      // if data type is not a json return empty array
      if (response.headers['content-type'] !== 'application/json') {
        logInfo(
          ['No Selective Download data found for', appName],
          LogPrefix.Legendary
        )
        return []
      }

      const { __required, ...others } = response.data
      return [
        ...(__required ? [{ ...__required, required: true }] : []),
        ...Object.values(others)
      ]
    } catch (error) {
      logWarning(
        ['Error fetching Selective Download data for', appName, error],
        LogPrefix.Legendary
      )
      return []
    }
  }

  /**
   * Toggles the EGL synchronization on/off based on arguments
   * @param path_or_action On Windows: "unlink" (turn off), "windows" (turn on). On linux/mac: "unlink" (turn off), any other string (prefix path)
   * @returns string with stdout + stderr, or error message
   */
  async toggleGamesSync(path_or_action: string) {
    if (isWindows) {
      const egl_manifestPath =
        'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests'

      if (!existsSync(egl_manifestPath)) {
        mkdirSync(egl_manifestPath, { recursive: true })
      }
    }

    const command: LegendaryCommand = {
      subcommand: 'egl-sync',
      '-y': true
    }

    if (path_or_action === 'unlink') {
      command['--unlink'] = true
    } else {
      command['--enable-sync'] = true
      if (!isWindows) {
        const pathParse = Path.safeParse(path_or_action)
        if (pathParse.success) {
          command['--egl-wine-prefix'] = pathParse.data
        } else {
          return 'Error'
        }
      }
    }

    const { error, stderr, stdout } = await this.runRunnerCommand(command, {
      abortId: 'toggle-sync'
    })
    if (error || /error/i.test(stderr)) {
      logError(
        ['Failed to toggle EGS-Sync', error ?? stderr],
        LogPrefix.Legendary
      )
      return 'Error'
    }
    logInfo(stdout, LogPrefix.Legendary)
    return `${stdout} - ${stderr}`
  }

  /*
   * Converts a LegendaryCommand to a parameter list passable to Legendary
   * @param command
   */
  commandToArgsArray(command: LegendaryCommand): string[] {
    const commandParts: string[] = []

    if (command.subcommand) commandParts.push(command.subcommand)

    // Some commands need special handling
    switch (command.subcommand) {
      case 'install':
        commandParts.push(command.appName)
        if (command.sdlList) {
          commandParts.push('--install-tag=')
          for (const sdlTag of command.sdlList)
            commandParts.push('--install-tag', sdlTag)
        }
        break
      case 'launch':
        commandParts.push(command.appName)
        if (command.extraArguments)
          commandParts.push(...shlex.split(command.extraArguments))
        break
      case 'update':
      case 'info':
      case 'sync-saves':
      case 'uninstall':
      case 'repair':
        commandParts.push(command.appName)
        break
      case 'move':
        commandParts.push(command.appName, command.newBasePath)
        break
      case 'eos-overlay':
        commandParts.push(command.action)
        break
      case 'import':
        commandParts.push(command.appName, command.installationDirectory)
        break
    }

    // Append parameters (anything starting with -)
    for (const [parameter, value] of Object.entries(
      command
    ) as Entries<LegendaryCommand>) {
      if (!parameter.startsWith('-')) continue
      if (!value) continue
      // Boolean values (specifically `true`) have to be handled differently
      // Parameters that have a boolean type are just signified
      // by the parameter being present, they don't have a value.
      // Thus, we only add the key (parameter) here, instead of the key & value
      if (value === true) commandParts.push(parameter)
      else commandParts.push(parameter, value.toString())
    }

    return commandParts
  }

  async getLaunchOptions(appName: string): Promise<LaunchOption[]> {
    const gameInfo = this.getGameInfo(appName)
    const installPlatform = gameInfo?.install.platform
    if (!installPlatform || gameInfo.thirdPartyManagedApp) return []

    const installInfo = await this.getInstallInfo(appName, installPlatform)
    const launchOptions: LaunchOption[] = [...installInfo.game.launch_options]

    // Some DLCs are also launch-able
    for (const dlc of installInfo.game.owned_dlc) {
      const installedInfo = installedGames.get(dlc.app_name)
      if (!installedInfo) continue

      // If the DLC itself is executable, push it onto the list
      if (installedInfo.executable) {
        launchOptions.push({
          type: 'dlc',
          dlcAppName: dlc.app_name,
          dlcTitle: dlc.title
        })
        // The one example we've found using this (Unreal Editor for Fortnite)
        // suggests that we should not look at the AdditionalCommandLine custom
        // attribute (below) if this is set
        continue
      }

      // Otherwise, if it specifies additional commandline parameters to pass to
      // the main game, add it as a basic launch option
      let metadata
      try {
        metadata = this.loadGameMetadata(dlc.app_name)
      } catch (e) {
        logWarning(
          [
            'Failed to load DLC metadata for',
            dlc.app_name,
            '(base game is',
            `${appName}):`,
            e
          ],
          LogPrefix.Legendary
        )
      }
      if (!metadata?.metadata.customAttributes?.AdditionalCommandLine) continue
      launchOptions.push({
        type: 'basic',
        name: dlc.title,
        parameters:
          metadata.metadata.customAttributes.AdditionalCommandLine.value
      })
    }

    return launchOptions
  }

  getBackupPaths(): RunnerBackupPaths {
    return {
      credentials: [
        {
          source: () => legendaryUserInfo,
          destInZip: BACKUP_PATHS.credentials.legendaryUser
        }
      ],
      libraryCache: [
        {
          source: () => libraryStore.path,
          destInZip: BACKUP_PATHS.libraryCache.legendaryLibrary
        },
        {
          source: () => thirdPartyInstalled,
          destInZip: BACKUP_PATHS.libraryCache.legendaryThirdParty
        },
        {
          source: () => legendaryMetadata,
          destInZip: BACKUP_PATHS.libraryCache.legendaryMetadataDir,
          kind: 'dir'
        }
      ],
      installedGames: {
        source: () => legendaryInstalled,
        destInZip: BACKUP_PATHS.libraryCache.legendaryInstalled,
        countGames: () => countInFile(legendaryInstalled, Object.keys)
      }
    }
  }
}
