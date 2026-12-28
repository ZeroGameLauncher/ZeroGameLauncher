import {
  CallRunnerOptions,
  ExecResult,
  GameInfo,
  InstallInfo,
  InstalledInfo,
  InstallPlatform,
  LaunchOption
} from 'common/types'
import { SteamDLCInfo, SteamInstallInfo } from 'common/types/steam'
import { LibraryManager, RunnerBackupPaths } from 'common/types/game_manager'
import {
  logDebug,
  logError,
  logInfo,
  logWarning,
  LogPrefix
} from 'backend/logger'
import { getFileSize } from 'backend/utils'
import { sendFrontendMessage } from 'backend/ipc'
import {
  configStore,
  libraryStore,
  installedGamesStore,
  installInfoStore
} from './electronStores'
import { isOnline, runOnceWhenOnline } from 'backend/online_monitor'
import {
  aureliaBinaryStamp,
  runAurelia,
  runAureliaCommand,
  getSteamInstallLibraries,
  getSteamLibraryPath
} from './aurelia'
import {
  aureliaPlatform,
  currentOsList,
  describeError,
  installedPlatformFor,
  isLibraryApp,
  isSteamSupported,
  platformArgs,
  steamCall,
  STEAM_UNSUPPORTED,
  reportSteamRunning
} from './utils'
import type { SteamInstallLibrary } from 'common/types/steam'

import SteamGame from './games'
import { dryRunLanguages, dryRunDlcs } from './helpers'
import { withLinuxRuntimeEvents } from './linux_runtime'
import { notifyRecentGamesChanged, tagRecentGames } from 'backend/recent_games'
import type {
  AureliaLibraryGame,
  AureliaDlcResponse,
  AureliaLaunchOptionsResponse,
  AureliaDryRunResponse
} from './aurelia_types'
import { logGamesList } from '../storeManagerCommon/games'
import { recoverOfflinePresence } from './offline_presence'

const library: Map<string, GameInfo> = new Map()

/** Whether a `list` entry is a usable game. */
function isLibraryGame(game: unknown): game is AureliaLibraryGame {
  return (
    typeof game === 'object' &&
    game !== null &&
    Number.isInteger((game as AureliaLibraryGame).app_id)
  )
}
const installedGames: Map<string, InstalledInfo> = new Map()

/**
 * Steam library manager.
 */
export default class SteamLibraryManager implements LibraryManager {
  async init(): Promise<void> {
    if (!isSteamSupported()) return
    await this.refresh()
    // Zero quit mid offline game
    void recoverOfflinePresence()
    // Offline start keeps the cache
    if (!isOnline()) runOnceWhenOnline(async () => this.refresh())
  }

  getGame(id: string): SteamGame {
    return new SteamGame(id)
  }

  async runRunnerCommand(
    commandParts: string[],
    options?: CallRunnerOptions
  ): Promise<ExecResult> {
    return runAureliaCommand(
      commandParts,
      withLinuxRuntimeEvents(commandParts, options)
    )
  }

  async refresh(): Promise<ExecResult | null> {
    if (!isSteamSupported()) {
      return { stdout: '', stderr: STEAM_UNSUPPORTED }
    }

    // Tag before a clear loses ids
    tagRecentGames(
      'steam',
      new Set(libraryStore.get('games', []).map((game) => game.app_name))
    )

    // Logged out: no Steam entries
    if (!configStore.get('isLoggedIn', false)) {
      library.clear()
      installedGames.clear()
      libraryStore.set('games', [])
      installedGamesStore.set('installed', [])
      notifyRecentGamesChanged()
      return { stdout: 'Not logged in to Steam', stderr: '' }
    }
    // Offline: keep the cached list
    if (!isOnline()) {
      logInfo('Offline, keeping the cached Steam library', LogPrefix.Steam)
      return { stdout: 'Offline, using cached library', stderr: '' }
    }

    logInfo('Refreshing Steam library', LogPrefix.Steam)
    const games = await runAurelia<unknown>(['list']).catch(describeError)
    if (!Array.isArray(games)) {
      logError(['Unable to list Steam games', games], LogPrefix.Steam)
      return { stdout: '', stderr: 'Unable to list Steam games' }
    }
    library.clear()
    installedGames.clear()

    let skipped = 0
    for (const game of games as Partial<AureliaLibraryGame>[]) {
      if (!isLibraryGame(game)) {
        skipped++
        continue
      }
      if (!isLibraryApp(game)) continue
      this.addGame(game)
    }

    // Hidden unless "Hidden" filter ticked
    for (const game of await this.listLicenseOnlyGames()) {
      if (!library.has(String(game.app_id))) this.addGame(game, true)
    }

    installedGamesStore.set('installed', Array.from(installedGames.values()))
    libraryStore.set('games', Array.from(library.values()))
    tagRecentGames('steam', new Set(library.keys()))
    notifyRecentGamesChanged()

    logGamesList('steam', Array.from(library.values()))

    if (skipped) {
      logError(
        `Skipped ${skipped} Steam list entries without an app id`,
        LogPrefix.Steam
      )
    }
    logInfo(`Found ${library.size} Steam games`, LogPrefix.Steam)

    return { stdout: 'Library refreshed', stderr: '' }
  }

  /** Stores and pushes one `list` entry. */
  private addGame(game: AureliaLibraryGame, licenseOnly = false): void {
    const appId = String(game.app_id)
    const info = this.steamToUnifiedInfo(game)

    // The game is only shown via Steam Family sharing when the user doesn't
    // own a license for it themselves.
    if (game.is_family_shared) info.isFamilyShare = true
    if (licenseOnly) info.licenseOnly = true
    if (game.type === 'Removed') info.storeStatus = 'removed'
    if (game.type === 'Delisted') info.storeStatus = 'delisted'

    if (game.is_installed && game.install_path) {
      const installed = this.toInstalledInfo(appId, game)
      info.is_installed = true
      info.install = installed
      installedGames.set(appId, installed)
    }

    library.set(appId, info)
    sendFrontendMessage('pushGameToLibrary', info)
  }

  /** Licensed games `GetOwnedGames` may skip. */
  private async listLicenseOnlyGames(): Promise<AureliaLibraryGame[]> {
    try {
      const games = await runAurelia<unknown>([
        'list',
        '--license',
        '--filter',
        'Game;Delisted;Removed'
      ])
      if (!Array.isArray(games)) return []
      // Filter also admits removed DLC
      return games.filter(
        (game): game is AureliaLibraryGame =>
          isLibraryGame(game) && game.pics_type?.toLowerCase() === 'game'
      )
    } catch (error) {
      logWarning(
        ['Unable to list licensed Steam games', describeError(error)],
        LogPrefix.Steam
      )
      return []
    }
  }

  /**
   * Builds Zero's `InstalledInfo`
   */
  private toInstalledInfo(
    appId: string,
    game: AureliaLibraryGame
  ): InstalledInfo {
    return {
      executable: '',
      install_path: game.install_path ?? '',
      install_size: getFileSize(game.size_on_disk ?? 0),
      install_size_bytes: game.size_on_disk ?? 0,
      is_dlc: false,
      version: '',
      platform: installedPlatformFor(game.platform),
      appName: appId,
      branch: game.active_branch
    }
  }

  steamToUnifiedInfo(game: AureliaLibraryGame): GameInfo {
    const appId = String(game.app_id)
    const assets = game.assets ?? {}
    return {
      runner: 'steam',
      app_name: appId,
      title: game.name || appId,
      art_cover: assets.header ?? '',
      art_square: assets.capsule ?? '',
      art_background: assets.hero ?? '',
      store_url: game.store_url,
      folder_name: game.name || appId,
      install: {},
      is_installed: false,
      // Offline launches show Zero's warning
      canRunOffline: false,
      // Aurelia installs the Windows depots and runs them
      is_mac_native: game.platform === 'macos',
      is_linux_native: game.platform === 'linux'
    }
  }

  getGameInfo(appName: string): GameInfo | undefined {
    const cached = library.get(appName)
    if (cached) {
      return cached
    }

    const games = libraryStore.get('games', [])
    const game = games.find((value) => value.app_name === appName)
    if (!game) {
      return
    }
    const installedInfo =
      installedGames.get(appName) ??
      installedGamesStore
        .get('installed', [])
        .find((value) => value.appName === appName)
    if (installedInfo) {
      game.is_installed = true
      game.install = installedInfo
    }
    return game
  }

  /**
   * Lists a Steam game's DLC with whether the user owns each one and whether its
   * files are installed, via `aurelia dlc <id>`.
   * `noCache` makes Aurelia skip its DLC cache (fresh ownership).
   */
  async getDLCInfo(appId: string, noCache = false): Promise<SteamDLCInfo[]> {
    return steamCall(
      async () => {
        const response = await runAurelia<AureliaDlcResponse>([
          'dlc',
          appId,
          ...(noCache ? ['--no-cache'] : [])
        ])
        const dlcs: SteamDLCInfo[] = (response.dlc ?? []).map((dlc) => ({
          appId: String(dlc.app_id),
          title: dlc.name || `DLC ${dlc.app_id}`,
          owned: !!dlc.owned,
          installed: !!dlc.installed,
          disabled: !!dlc.disabled,
          imageUrl: dlc.image_url ?? '',
          imageFallbackUrl: dlc.image_fallback_url ?? '',
          storeUrl: dlc.store_url ?? ''
        }))

        // Installed first, then owned-but-not-installed, then not owned;
        // alphabetical within each group.
        const rank = (dlc: SteamDLCInfo) =>
          dlc.installed ? 0 : dlc.owned ? 1 : 2
        dlcs.sort((a, b) => rank(a) - rank(b) || (a.title < b.title ? -1 : 1))
        return dlcs
      },
      {
        fallback: [],
        failure: `Unable to get Steam DLC for ${appId}`,
        report: { appId, data: 'dlc' },
        level: 'warning'
      }
    )
  }

  async getInstallInfo(
    appName: string,
    platform: InstallPlatform
  ): Promise<InstallInfo | undefined> {
    if (!isSteamSupported()) {
      return undefined
    }

    // Key the cache by platform
    const cacheKey = `${appName}_${String(platform).toLowerCase()}`
    const cache = installInfoStore.get(cacheKey)
    // Refetch after Aurelia changes
    const stamp = aureliaBinaryStamp()
    if (cache && cache.manifest && cache.aurelia === stamp) {
      logDebug('Using cached Steam install info', LogPrefix.Steam)
      return cache
    }

    return steamCall<InstallInfo | undefined>(
      async () => {
        // PICS size estimate, no files fetched.
        const dryRun = await runAurelia<AureliaDryRunResponse>([
          'install',
          appName,
          '--dry-run',
          ...platformArgs(platform)
        ])

        const info: SteamInstallInfo = {
          manifest: {
            download_size: dryRun.download_size,
            disk_size: dryRun.disk_size,
            ...(dryRun.base ? { base: dryRun.base } : {}),
            ...dryRunLanguages(dryRun)
          },
          game: {
            owned_dlc: dryRunDlcs(dryRun),
            path: await getSteamLibraryPath()
          },
          aurelia: stamp
        }
        installInfoStore.set(cacheKey, info)
        return info
      },
      {
        fallback: undefined,
        failure: `Unable to get Steam install info for ${appName}`,
        report: { appId: appName, data: 'installInfo' }
      }
    )
  }

  async listUpdateableGames(): Promise<string[]> {
    if (!configStore.get('isLoggedIn', false)) return []
    return steamCall(
      async () => {
        // `--check-updates` is required
        const games = await runAurelia<AureliaLibraryGame[]>([
          'list',
          '-i',
          '--check-updates'
        ])
        const updates = games
          .filter((game) => isLibraryApp(game) && game.update_available)
          .map((game) => String(game.app_id))
        if (updates.length) {
          logInfo(
            ['Found', `${updates.length}`, 'Steam games to update'],
            LogPrefix.Steam
          )
        }
        return updates
      },
      { fallback: [], failure: 'Unable to list updateable Steam games' }
    )
  }

  async changeGameInstallPath(appName: string, newPath: string): Promise<void> {
    return steamCall(
      async () => {
        // `relink` points Steam/Aurelia at an existing install at `newPath`
        // without moving any files.
        await runAurelia(['relink', appName, newPath]).catch((error) => {
          reportSteamRunning(error)
          throw error
        })
        await this.refresh()
        sendFrontendMessage('refreshLibrary', 'steam')
      },
      {
        fallback: undefined,
        failure: `Unable to relink Steam game ${appName}`
      }
    )
  }

  private pushInstallState(appName: string, install?: InstalledInfo): void {
    const game = this.getGameInfo(appName)
    if (!game) return
    game.is_installed = !!install
    game.install = install ?? {}
    library.set(appName, game)
    sendFrontendMessage('pushGameToLibrary', game)
  }

  markUninstalled(appName: string): void {
    installedGames.delete(appName)
    installedGamesStore.set(
      'installed',
      installedGamesStore
        .get('installed', [])
        .filter((value) => value.appName !== appName)
    )

    this.pushInstallState(appName)
  }

  /** Drops cached dry-runs, e.g. after installing. */
  forgetInstallInfo(appName: string): void {
    for (const platform of ['windows', 'linux', 'mac', 'osx']) {
      installInfoStore.delete(`${appName}_${platform}`)
    }
  }

  async markInstalled(appName: string): Promise<void> {
    const installed = await steamCall<InstalledInfo | undefined>(
      async () => {
        // `list -i` reports installed games with their full install info
        const games = await runAurelia<AureliaLibraryGame[]>(['list', '-i'])
        const game = games.find((value) => String(value.app_id) === appName)
        return game?.is_installed && game.install_path
          ? this.toInstalledInfo(appName, game)
          : undefined
      },
      {
        fallback: undefined,
        failure: `Unable to mark ${appName} as installed`,
        level: 'warning'
      }
    )
    if (!installed) return
    // Installed language changed
    this.forgetInstallInfo(appName)

    installedGames.set(appName, installed)
    installedGamesStore.set('installed', Array.from(installedGames.values()))

    this.pushInstallState(appName, installed)
  }

  /**
   * Lists the Steam library folders (one per drive/location) a game can be
   * installed into, with each drive's free space. Backs the install dialog's
   * drive-selection dropdown.
   */
  async getInstallLibraries(
    platform?: InstallPlatform
  ): Promise<SteamInstallLibrary[]> {
    if (!isSteamSupported()) {
      return []
    }
    return getSteamInstallLibraries(platform)
  }

  async getLaunchOptions(appName: string): Promise<LaunchOption[]> {
    if (!this.getGameInfo(appName)?.is_installed) {
      return []
    }
    const platform = await this.getGame(appName).getLaunchPlatform()
    return this.fetchLaunchOptions(appName, platform)
  }

  /**
   * Launch options for one platform.
   */
  private async fetchLaunchOptions(
    appName: string,
    platform: string
  ): Promise<LaunchOption[]> {
    const osList = aureliaPlatform(platform) ?? currentOsList
    return steamCall<LaunchOption[]>(
      async () => {
        const response = await runAurelia<AureliaLaunchOptionsResponse>([
          'launch-options',
          appName
        ])
        return (
          (response.launch_options ?? [])
            // Aurelia lists every platform's options
            .filter(
              (option) =>
                !option.oslist || option.oslist.toLowerCase().includes(osList)
            )
            .map((option) => ({
              type: 'basic',
              name:
                option.description ||
                option.executable ||
                `Option ${option.id}`,
              parameters: option.arguments ?? '',
              steamLaunchId: String(option.id)
            }))
        )
      },
      {
        fallback: [],
        failure: `Unable to get Steam launch options for ${appName}`,
        report: { appId: appName, data: 'launchOptions' },
        level: 'warning'
      }
    )
  }

  getBackupPaths(): RunnerBackupPaths {
    // Steam accounts and installs are owned by the Steam client, so there is
    // nothing Zero-specific to carry between machines.
    return {
      credentials: [],
      libraryCache: []
    }
  }
}
