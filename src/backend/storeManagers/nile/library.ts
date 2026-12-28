import JSON5 from 'json5'
import { LogPrefix, logDebug, logError, logInfo } from 'backend/logger'
import { CallRunnerOptions, ExecResult, GameInfo } from 'common/types'
import {
  FuelSchema,
  NileGameDownloadInfo,
  NileGameInfo,
  NileInstallInfo,
  NileInstallMetadataInfo
} from 'common/types/nile'
import { existsSync, readFileSync, writeFileSync } from 'graceful-fs'
import { installStore, libraryStore } from './electronStores'
import { getFileSize, getNileBin } from 'backend/utils'
import { removeSpecialcharacters } from 'common/utils'
import { callRunner } from 'backend/launcher'
import { isOnline } from 'backend/online_monitor'
import { dirname, join } from 'path'
import { NileUser } from './user'
import {
  nileConfigPath,
  nileInstalled,
  nileLibrary,
  nileUserData
} from './constants'
import NileGame from './games'
import type {
  LibraryManager,
  RunnerBackupPaths
} from 'common/types/game_manager'
import { BACKUP_PATHS, countInFile } from 'backend/importExport/constants'
import { getUrlScreenshots } from '../storeManagerCommon/screenshots'

export default class NileLibraryManager implements LibraryManager {
  private installedGames: Map<string, NileInstallMetadataInfo> = new Map()
  private library: Map<string, GameInfo> = new Map()
  private readonly gameCache: Map<string, NileGame> = new Map()

  async init() {
    if (existsSync(nileUserData)) {
      // Recover a Nile session that Zero no longer has cached, otherwise
      // Amazon shows as logged out while Nile still refuses to start a login.
      try {
        await NileUser.getUserData()
      } catch (error) {
        logError(['Failed to read Nile user data:', error], LogPrefix.Nile)
      }
    }

    void this.refresh()
  }

  getGame(id: string): NileGame {
    const game = this.gameCache.get(id) ?? new NileGame(id)
    this.gameCache.set(id, game)
    return game
  }

  /**
   * Loads all the user's games into `library`
   */
  loadGamesInAccount() {
    for (const { product } of this.readList<NileGameInfo>(nileLibrary)) {
      const { id, title, productDetail } = product
      const { details, iconUrl } = productDetail
      const { backgroundUrl1, backgroundUrl2 } = details
      const info = this.installedGames.get(id)
      // For some time size was undefined in installed.json
      const size = info?.size ?? 0

      this.library.set(id, {
        app_name: id,
        art_cover: backgroundUrl2 || iconUrl,
        art_logo: details.logoUrl,
        art_background: backgroundUrl1 || backgroundUrl2,
        art_square: iconUrl,
        canRunOffline: true, // Amazon Games only has offline games
        install: info
          ? {
              install_path: info.path,
              install_size: getFileSize(size),
              install_size_bytes: size,
              version: info.version,
              platform: 'Windows' // Amazon Games only supports Windows
            }
          : {},
        // The same name nile uses for the folder
        folder_name: removeSpecialcharacters(title ?? ''),
        is_installed: info !== undefined,
        runner: 'nile',
        title: title ?? '???',
        description: details.shortDescription,
        developer: details.developer,
        extra: {
          reqs: [],
          genres: details.genres,
          releaseDate: details.releaseDate,
          screenshots: getUrlScreenshots(details.screenshots)
        },
        is_linux_native: false,
        is_mac_native: false
      })
    }
  }

  /** Reads one of the lists nile keeps */
  private readList<T>(file: string): T[] {
    if (!existsSync(file)) return []
    try {
      return JSON.parse(readFileSync(file, 'utf-8'))
    } catch (error) {
      logError([`Failed to read ${file}:`, error], LogPrefix.Nile)
      return []
    }
  }

  private readInstalled() {
    return this.readList<NileInstallMetadataInfo>(nileInstalled)
  }

  /**
   * Removes a game entry directly from Nile's installed.json config file
   */
  removeFromInstalledConfig(appName: string) {
    const installed = this.readInstalled()
    if (installed.length) {
      writeFileSync(
        nileInstalled,
        JSON.stringify(installed.filter((game) => game.id !== appName)),
        'utf-8'
      )
    }
    this.installState(appName, false)
  }

  /**
   * Fetches and parses the game's `fuel.json` file
   */
  fetchFuelJSON(appName: string, installedPath?: string): FuelSchema | null {
    const game = this.getGameInfo(appName)
    const basePath = installedPath ?? game?.install.install_path
    if (!basePath) {
      logError(['Could not find install path for', appName], LogPrefix.Nile)
      return null
    }

    const fuelJSONPath = join(basePath, 'fuel.json')
    logDebug(['fuel.json path:', fuelJSONPath], LogPrefix.Nile)

    if (!existsSync(fuelJSONPath)) return null
    try {
      return JSON5.parse(readFileSync(fuelJSONPath, 'utf-8'))
    } catch (error) {
      logError(['Could not read', `${fuelJSONPath}:`, error], LogPrefix.Nile)
      return null
    }
  }

  /**
   * Obtain a list of updateable games.
   *
   * @returns App names of updateable games.
   */
  async listUpdateableGames(): Promise<string[]> {
    if (!NileUser.isLoggedIn()) return []
    logInfo('Looking for updates...', LogPrefix.Nile)

    const { stdout } = await this.runRunnerCommand(['list-updates', '--json'], {
      abortId: 'nile-list-updates'
    })
    // Without installed games there is no output at all
    if (!stdout) return []

    const updates: string[] = JSON.parse(stdout)
    if (updates.length) {
      logInfo(['Found', `${updates.length}`, 'games to update'], LogPrefix.Nile)
    }
    return updates
  }

  getInstallMetadata(appName: string): NileInstallMetadataInfo | undefined {
    return this.readInstalled().find((game) => game.id === appName)
  }

  /**
   * Refresh `installedGames` from file.
   */
  refreshInstalled() {
    this.installedGames = new Map(
      this.readInstalled().map((metadata) => [metadata.id, metadata])
    )
  }

  /** Reads the games from Amazon and from disk */
  async refresh(): Promise<ExecResult | null> {
    const result: ExecResult = { stdout: '', stderr: '' }
    if (!NileUser.isLoggedIn()) return result
    logInfo('Refreshing library...', LogPrefix.Nile)

    if (isOnline()) {
      const { error } = await this.runRunnerCommand(['library', 'sync'], {
        abortId: 'nile-refresh'
      })
      if (error) {
        logError(['Failed to refresh library:', error], LogPrefix.Nile)
      }
    }
    this.refreshInstalled()
    this.loadGamesInAccount()

    const games = [...this.library.values()]
    libraryStore.set('library', games)
    logInfo(
      ['Game list updated, got', `${games.length}`, 'games'],
      LogPrefix.Nile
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
    const loaded = this.library.get(appName)
    if (loaded && !forceReload) return loaded

    logInfo(['Loading', appName, 'from metadata files'], LogPrefix.Nile)
    this.refreshInstalled()
    this.loadGamesInAccount()

    const game = this.library.get(appName)
    if (!game) {
      logError(
        ['Could not find game with id', appName, `in user's library`],
        LogPrefix.Nile
      )
    }
    return game
  }

  /**
   * Get game info for a particular game.
   */
  async getInstallInfo(appName: string): Promise<NileInstallInfo> {
    const cache = installStore.get(appName)
    if (cache) {
      logDebug('Using cached install info', LogPrefix.Nile)
      return cache
    }

    logInfo('Getting more details', LogPrefix.Nile)
    this.refreshInstalled()

    const game = this.library.get(appName)
    if (!game) {
      logError(['Could not find game with id', appName], LogPrefix.Nile)
    }
    const metadata = this.installedGames.get(appName)
    let download_size = 0
    if (game) {
      const { stdout } = await this.runRunnerCommand(
        ['install', '--info', '--json', appName],
        { abortId: appName }
      )
      const info: NileGameDownloadInfo = JSON.parse(stdout)
      download_size = info.download_size
    }

    const installInfo: NileInstallInfo = {
      game: {
        id: game ? appName : '',
        path: '',
        version: '',
        launch_options: [],
        owned_dlc: [],
        app_name: game?.app_name ?? '',
        cloud_saves_supported: false,
        external_activation: '',
        is_dlc: false,
        platform_versions: { Windows: metadata?.version ?? '' },
        title: game?.title ?? '',
        ...metadata
      },
      manifest: { download_size, disk_size: download_size }
    }
    if (game) installStore.set(appName, installInfo)
    return installInfo
  }

  /**
   * Change the install path for a given game.
   *
   * @param appName
   * @param newPath
   */
  async changeGameInstallPath(appName: string, newAppPath: string) {
    // Make sure we get the latest installed info
    this.refreshInstalled()

    const game = this.library.get(appName)
    const installed = this.installedGames.get(appName)
    if (game) game.install.install_path = newAppPath
    if (!installed) {
      logError(['No install data of', appName, 'found'], LogPrefix.Nile)
      return
    }
    installed.path = newAppPath
    writeFileSync(
      nileInstalled,
      JSON.stringify([...this.installedGames.values()]),
      'utf-8'
    )
    logInfo(
      ['Updated install path for', appName, 'in', nileInstalled],
      LogPrefix.Nile
    )
  }

  /**
   * Change the install state of a game without a complete library reload.
   *
   * @param appName
   * @param state true if its installed, false otherwise.
   */
  installState(appName: string, state: boolean) {
    if (!state) {
      this.installedGames.delete(appName)
      installStore.delete(appName)
      return
    }

    const metadata = this.getInstallMetadata(appName)
    if (!metadata) {
      logError(['Could not find install metadata for', appName], LogPrefix.Nile)
      return
    }
    this.installedGames.set(appName, metadata)
  }

  async runRunnerCommand(
    commandParts: string[],
    options: CallRunnerOptions = {}
  ): Promise<ExecResult> {
    const { dir, bin } = getNileBin()

    // Set NILE_CONFIG_PATH to a custom, Zero-specific location so user-made
    // changes to Nile's main config file don't affect us
    options.env ??= {}
    options.env.NILE_CONFIG_PATH = dirname(nileConfigPath)

    return callRunner(
      commandParts,
      { name: 'nile', logPrefix: LogPrefix.Nile, bin, dir },
      options
    )
  }

  getBackupPaths(): RunnerBackupPaths {
    return {
      credentials: [
        {
          source: () => nileUserData,
          destInZip: BACKUP_PATHS.credentials.nileUser
        }
      ],
      libraryCache: [
        {
          source: () => libraryStore.path,
          destInZip: BACKUP_PATHS.libraryCache.nileLibrary
        },
        {
          source: () => nileLibrary,
          destInZip: BACKUP_PATHS.libraryCache.nileLibraryFile
        }
      ],
      installedGames: {
        source: () => nileInstalled,
        destInZip: BACKUP_PATHS.libraryCache.nileInstalled,
        countGames: () => countInFile(nileInstalled, (data) => data)
      }
    }
  }
}
