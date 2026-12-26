import { copyFileSync, existsSync } from 'graceful-fs'

import { getGamePrograms } from 'backend/running_game'
import {
  ExecResult,
  ExtraInfo,
  GameInfo,
  GameSettings,
  InstallArgs,
  InstallPlatform,
  LaunchOption,
  CloudSyncResult
} from 'common/types'
import { GlobalConfig } from '../../config'
import { libraryManagerMap } from '..'
import {
  downloadFile,
  killPattern,
  sendGameStatusUpdate,
  shutdownWine,
  startWindowsProcess,
  axiosClient,
  moveStoreGame
} from '../../utils'
import {
  logDebug,
  logError,
  logInfo,
  logWarning,
  LogPrefix,
  createGameLogWriter
} from 'backend/logger'
import { httpStatus, summarizeError } from 'backend/utils/text'
import { launchCleanup, getWinePath } from '../../launcher'
import { addShortcuts, removeShortcuts } from '../../shortcuts/shortcuts'
import { basename, join } from 'path'
import { epicPlaytimeSyncQueue, gameInfoStore } from './electronStores'
import { removeNonSteamGame } from '../../shortcuts/nonesteamgame/nonesteamgame'
import shlex from 'shlex'
import { isOnline, runOnceWhenOnline } from '../../online_monitor'
import { Catalog, Product, EpicPlaytimeSession } from 'common/types/legendary'
import { sendFrontendMessage } from '../../ipc'
import { Game, InstallResult } from 'common/types/game_manager'
import { parseLegendaryOutput } from 'backend/cloud_saves/parse'
import { backupSaves } from 'backend/cloud_saves/backup'
import {
  AllowedWineFlags,
  getWineFlags
} from 'backend/utils/compatibility_layers'
import {
  LegendaryAppName,
  LegendaryPlatform,
  NonEmptyString,
  PositiveInteger,
  LegendaryCommand
} from './commands'
import { removeOldManifests } from './manifests'
import { isRetryableStatus } from './playtime'
import { LegendaryUser } from './user'
import thirdParty, { formatEpicTags } from './thirdParty'
import { Path } from 'backend/schemas'
import { mkdirSync } from 'fs'
import { configStore } from 'backend/constants/key_value_stores'
import { epicRedistPath } from './constants'
import { getEpicScreenshots } from '../storeManagerCommon/screenshots'
import { isCLINoGui, isMac, isWindows } from 'backend/constants/environment'
import { fakeEpicExePath } from 'backend/constants/paths'

import {
  DownloadProgress,
  getAppSettings,
  launchParameters,
  isInstalledOnDisk,
  missingGameInfo,
  prepareStoreLaunch
} from '../storeManagerCommon/games'
import type LogWriter from 'backend/logger/log_writer'

function queuePlaytimeSession(
  session: EpicPlaytimeSession,
  accountId?: string
) {
  const queue = epicPlaytimeSyncQueue.get('queue', [])
  queue.push({ session, accountId })
  epicPlaytimeSyncQueue.set('queue', queue)
}

const emptyExtraInfo: ExtraInfo = {
  about: { description: '', shortDescription: '' },
  reqs: [],
  storeUrl: ''
}

const slugFromTitle = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .replace(/ +/g, '-')

const queryEpicStore = async <T>(query: string): Promise<T> => {
  const { data } = await axiosClient.post<{ data: T }>(
    'https://launcher.store.epicgames.com/graphql',
    { query },
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) EpicGamesLauncher'
      }
    }
  )
  return data.data
}

export default class LegendaryGame implements Game {
  private readonly appName: LegendaryAppName

  private readonly progress: DownloadProgress

  private get library() {
    return libraryManagerMap['legendary']
  }

  constructor(appName: LegendaryAppName) {
    this.appName = appName
    this.progress = new DownloadProgress(
      appName,
      'legendary',
      LogPrefix.Legendary
    )
  }

  /**
   * Alias for `LegendaryLibrary.getGameInfo(appName)`
   *
   * @returns GameInfo
   */
  getGameInfo(): GameInfo {
    return (
      this.library.getGameInfo(this.appName) ??
      missingGameInfo(this.appName, 'legendary', LogPrefix.Legendary)
    )
  }

  private async getProductSlug(namespace: string, title: string) {
    try {
      // If you want to change this graphql query, make sure it works for these games:
      // Rocket League
      // Alba - A Wildlife Adventure
      const { Catalog } = await queryEpicStore<{ Catalog: Catalog }>(`{
          Catalog {
            catalogNs(namespace: "${namespace}") {
              mappings (pageType: "productHome") {
                pageSlug
                pageType
              }
            }
          }
      }`)
      // Epic returns `null` for namespaces it does not know (DLCs, delisted
      // games, bundles), so this cannot assume the mapping list exists.
      const mapping = Catalog.catalogNs?.mappings?.find(
        ({ pageType }) => pageType === 'productHome'
      )
      if (mapping) return mapping.pageSlug
    } catch (error) {
      logWarning(
        `Could not resolve the Epic product slug for ${title}: ${summarizeError(error)}`,
        LogPrefix.Legendary
      )
    }
    return slugFromTitle(title)
  }

  private async getExtraFromAPI(slug: string): Promise<ExtraInfo | null> {
    const language = configStore.get('language', '')
    const epicLanguages: Record<string, string> = {
      pt: 'pt-BR',
      zh_Hans: 'zh-CN',
      es: 'es-ES'
    }

    try {
      logInfo('Getting Info from Epic API', LogPrefix.Legendary)
      const { data } = await axiosClient.get(
        `https://store-content.ak.epicgames.com/api/${epicLanguages[language] ?? language}/content/products/${slug}`
      )
      const home = data?.pages?.find(
        ({ type }: { type: string }) => type === 'productHome'
      )?.data
      if (!home) return null

      return {
        about: home.about,
        reqs: home.requirements.systems[0].details,
        releaseDate: home.meta.releaseDate?.substring(0, 19),
        genres: formatEpicTags(home.meta?.tags),
        storeUrl: `https://www.epicgames.com/store/product/${slug}`,
        screenshots: getEpicScreenshots(home.carousel)
      }
    } catch (error) {
      if (httpStatus(error) === 404) {
        // Normal for DLCs and games Epic no longer lists on the store page.
        logDebug(
          `Epic API has no content page for ${slug} (HTTP 404)`,
          LogPrefix.Legendary
        )
      } else {
        logWarning(
          `Failed to get info from Epic API for ${slug}: ${summarizeError(error)}`,
          LogPrefix.Legendary
        )
      }
      return null
    }
  }

  private async getExtraFromGraphql(
    namespace: string,
    slug: string
  ): Promise<ExtraInfo | null> {
    try {
      const { Product } = await queryEpicStore<{ Product: Product }>(`{
        Product {
          sandbox(sandboxId: "${namespace}") {
            configuration {
              ... on StoreConfiguration {
                configs {
                  shortDescription
                  technicalRequirements {
                    windows {
                      minimum
                      recommended
                      title
                    }
                  }
                }
              }
            }
          }
        }
      }`)
      const configs = Product.sandbox.configuration.at(0)?.configs
      const reqs = configs?.technicalRequirements.windows
      if (!configs || !reqs) return null

      return {
        about: { description: configs.shortDescription, shortDescription: '' },
        reqs,
        storeUrl: `https://www.epicgames.com/store/product/${slug}`
      }
    } catch (error) {
      logError(error, LogPrefix.Legendary)
      return null
    }
  }

  /**
   * Get extra info from Epic's API.
   *
   */
  async getExtraInfo(): Promise<ExtraInfo> {
    const { namespace, title } = this.getGameInfo()
    if (namespace === undefined) return emptyExtraInfo

    const cached = gameInfoStore.get(namespace)
    if (cached) return cached
    if (!isOnline()) return emptyExtraInfo

    // The API works for most games
    const slug = await this.getProductSlug(namespace, title)
    const extraInfo =
      (await this.getExtraFromAPI(slug)) ??
      (await this.getExtraFromGraphql(namespace, slug))
    if (extraInfo) {
      gameInfoStore.set(namespace, extraInfo)
      return extraInfo
    }

    logDebug(
      `No extra info available for ${title} from the Epic API`,
      LogPrefix.Legendary
    )
    return emptyExtraInfo
  }

  /**
   * Alias for `GameConfig.get(appName).config`
   * If it doesn't exist, uses getSettings() instead.
   *
   * @returns GameConfig
   */
  async getSettings(): Promise<GameSettings> {
    return getAppSettings(this.appName)
  }

  /**
   * Parent folder to move app to.
   * Amends install path by adding the appropriate folder name.
   */
  async moveInstall(newInstallPath: string): Promise<InstallResult> {
    return moveStoreGame(newInstallPath, this.getGameInfo())
  }

  // used when downloading games, store the download size read from Legendary's output
  private currentDownloadSize: number | undefined

  setCurrentDownloadSize(size: number) {
    this.currentDownloadSize = size
  }

  onInstallOrUpdateOutput(
    action: 'installing' | 'updating',
    data: string,
    totalDownloadSize: number
  ) {
    const downloadSizeMatch = data.match(/Download size: ([\d.]+) MiB/)
    // store the download size, needed for correct calculation
    // when cancel/resume downloads
    if (downloadSizeMatch) {
      this.currentDownloadSize = parseFloat(downloadSizeMatch[1])
    }

    // original is in bytes, convert to MiB with 2 decimals
    const total = Math.round((totalDownloadSize / 1024 / 1024) * 100) / 100

    this.progress.read(
      action,
      data,
      () => this.getGameInfo().title,
      (bytes) => {
        const done = bytes + total - (this.currentDownloadSize ?? 0)
        const percent = Math.round((done / total) * 10000) / 100
        return percent >= 0 ? percent : undefined
      }
    )
  }

  /** Installs, updates or repairs the game with legendary */
  private async download(
    subcommand: 'install' | 'update' | 'repair',
    options: Partial<LegendaryCommand>,
    downloadSize = 0
  ): Promise<ExecResult> {
    const { maxWorkers, downloadNoHttps } = GlobalConfig.get().getSettings()
    const logWriter = await createGameLogWriter(
      this.appName,
      'legendary',
      subcommand
    )
    const run = async (moreOptions: Partial<LegendaryCommand> = {}) =>
      this.library.runRunnerCommand(
        {
          subcommand,
          appName: this.appName,
          '-y': true,
          ...(maxWorkers && {
            '--max-workers': PositiveInteger.parse(maxWorkers)
          }),
          ...(downloadNoHttps && { '--no-https': true }),
          ...options,
          ...moreOptions
        } as LegendaryCommand,
        {
          abortId: this.appName,
          logWriters: [logWriter],
          onOutput: (data) => {
            if (subcommand === 'repair') return
            this.onInstallOrUpdateOutput(
              subcommand === 'install' ? 'installing' : 'updating',
              data,
              downloadSize
            )
          },
          logMessagePrefix: `Running ${subcommand} of ${this.appName}`
        }
      )

    let res = await run()
    // Try again with a higher memory limit
    if (res.stderr.includes('MemoryError:')) {
      res = await run({ '--max-shared-memory': PositiveInteger.parse(5000) })
    }
    if (res.error && !res.abort) {
      logError(
        [`Failed to ${subcommand} ${this.appName}:`, res.error],
        LogPrefix.Legendary
      )
    }
    return res
  }

  /**
   * Update game.
   * Does NOT check for online connectivity.
   */
  async update(): Promise<InstallResult> {
    const { manifest } = await this.library.getInstallInfo(
      this.appName,
      this.getGameInfo().install.platform!
    )
    const res = await this.download(
      'update',
      { '--skip-sdl': true },
      manifest?.download_size
    )
    if (res.abort) return { status: 'abort' }
    if (res.error) return { status: 'error', error: res.error }
    await removeOldManifests(this.appName)
    return { status: 'done' }
  }

  /**
   * Install game.
   * Does NOT check for online connectivity.
   */
  async install({
    path,
    sdlList,
    platformToInstall
  }: InstallArgs): Promise<InstallResult> {
    const gameInfo = this.getGameInfo()
    if (gameInfo.thirdPartyManagedApp) {
      if (gameInfo.isEAManaged) {
        return this.installThirdParty(
          'EA App',
          'https://origin-a.akamaihd.net/EA-Desktop-Client-Download/installer-releases/EAappInstaller.exe',
          ['EAX_LAUNCH_CLIENT=0', 'IGNORE_INSTALLED=1'],
          platformToInstall
        )
      } else if (gameInfo.isUbisoftManaged) {
        return this.installThirdParty(
          'Ubisoft',
          'https://static3.cdn.ubi.com/orbit/launcher_installer/UbisoftConnectInstaller.exe',
          ['/S'],
          platformToInstall
        )
      }

      logError(
        ['Third party app', gameInfo.thirdPartyManagedApp, 'not supported'],
        LogPrefix.Legendary
      )
      return { status: 'error' }
    }
    const { manifest } = await this.library.getInstallInfo(
      this.appName,
      platformToInstall
    )

    const tagSizes =
      ('tag_download_size' in manifest && manifest.tag_download_size) || []
    const taggedSize = (sdlList ?? []).reduce(
      (sum, tag) =>
        sum + (tagSizes.find((tagged) => tagged.tag === tag)?.size ?? 0),
      0
    )

    const res = await this.download(
      'install',
      {
        '--platform': LegendaryPlatform.parse(platformToInstall),
        '--base-path': Path.parse(path),
        '--skip-dlcs': true,
        ...(sdlList?.length
          ? { sdlList: sdlList.map((tag) => NonEmptyString.parse(tag)) }
          : { '--skip-sdl': true })
      },
      taggedSize || manifest.download_size
    )
    if (res.abort) return { status: 'abort' }
    if (res.error) return { status: 'error', error: res.error }

    addShortcuts(this)

    this.library.refreshInstalled()

    return { status: 'done' }
  }

  private async installThirdParty(
    name: string,
    url: string,
    args: string[],
    platformToInstall: string
  ): Promise<InstallResult> {
    logInfo(`Getting ${name} installer`, LogPrefix.Legendary)
    const installerPath = join(epicRedistPath, basename(url))
    mkdirSync(epicRedistPath, { recursive: true })

    if (!existsSync(installerPath)) {
      try {
        await downloadFile({ url, dest: installerPath })
      } catch (e) {
        return { status: 'error', error: `${e}` }
      }
    }

    // On Linux and macOS it runs while the prefix is set up
    if (isWindows) {
      // Shows Windows' question for administrator rights where needed
      const { code } = await startWindowsProcess(installerPath, args, {
        ignoreChildren: true
      })
      if (code === 1 || code === 3) return { status: 'abort' }
    }

    await thirdParty.addInstalledGame(this.appName, platformToInstall)
    return { status: 'done' }
  }

  async uninstall(): Promise<ExecResult> {
    const gameInfo = this.getGameInfo()
    if (gameInfo.thirdPartyManagedApp) {
      await thirdParty.removeInstalledGame(this.appName)
      return { stdout: '', stderr: '' }
    }

    const command: LegendaryCommand = {
      subcommand: 'uninstall',
      appName: this.appName,
      '-y': true
    }

    const res = await this.library.runRunnerCommand(command, {
      abortId: this.appName,
      logMessagePrefix: `Uninstalling ${this.appName}`
    })

    if (res.error) {
      logError(
        ['Failed to uninstall', `${this.appName}:`, res.error],
        LogPrefix.Legendary
      )
    } else if (!res.abort) {
      this.library.installState(this.appName, false)
      await removeShortcuts(this)
      await removeNonSteamGame(this)
      await removeOldManifests(this.appName)
    }
    sendFrontendMessage('refreshLibrary', 'legendary')
    return res
  }

  /**
   * Repair game.
   * Does NOT check for online connectivity.
   */
  async repair(): Promise<ExecResult> {
    return this.download('repair', { '--skip-sdl': true })
  }

  async importGame(
    folderPath: string,
    platform: InstallPlatform
  ): Promise<ExecResult> {
    const command: LegendaryCommand = {
      subcommand: 'import',
      appName: this.appName,
      installationDirectory: Path.parse(folderPath),
      '--with-dlcs': true,
      '--platform': LegendaryPlatform.parse(platform)
    }

    logInfo(`Importing ${this.appName}.`, LogPrefix.Legendary)

    const logWriter = await createGameLogWriter(
      this.appName,
      'legendary',
      'import'
    )
    const res = await this.library.runRunnerCommand(command, {
      abortId: this.appName,
      logWriters: [logWriter]
    })
    const errorMatch = res.stderr.match(/^.*ERROR:.*$/gm)?.join('') ?? ''
    res.error = (res.error ?? '') + errorMatch
    if (res.error) {
      logError(
        ['Failed to import', `${this.appName}:`, res.error],
        LogPrefix.Legendary
      )
    } else {
      addShortcuts(this)
    }
    return res
  }

  /**
   * Sync saves.
   * Does NOT check for online connectivity.
   */
  async syncSaves(arg: string, path: string): Promise<CloudSyncResult> {
    const { title } = this.getGameInfo()
    const result: CloudSyncResult = {
      appName: this.appName,
      runner: 'legendary',
      state: 'failed',
      output: ''
    }
    const backUp = (force?: boolean) =>
      backupSaves({
        appName: this.appName,
        title,
        locations: [path],
        force
      })

    if (!path) {
      logError(
        'No path provided for SavesSync, check your settings!',
        LogPrefix.Legendary
      )
      return { ...result, reason: 'no-path', output: 'No path provided.' }
    }

    const isDownload = arg === '--skip-upload' || arg === '--force-download'
    if (isDownload && !backUp(true)) {
      return {
        ...result,
        reason: 'provider-error',
        output:
          'Could not back up the current saves, aborting the download to protect them'
      }
    }

    const command: LegendaryCommand = {
      subcommand: 'sync-saves',
      appName: this.appName,
      [arg]: true,
      '--save-path': Path.parse(path),
      '-y': true
    }

    let fullOutput = ''
    const res = await this.library.runRunnerCommand(command, {
      abortId: this.appName,
      logMessagePrefix: `Syncing saves for ${title}`,
      onOutput: (output) => (fullOutput += output)
    })

    if (res.error) {
      logError(
        ['Failed to sync saves for', `${this.appName}:`, res.error],
        LogPrefix.Legendary
      )
    }

    const parsed = parseLegendaryOutput(res.stdout, res.stderr)
    if (res.error || res.abort) {
      parsed.state = 'failed'
      parsed.reason = 'provider-error'
    }

    if (parsed.state !== 'failed') backUp()

    return {
      ...result,
      state: parsed.state,
      action: parsed.action,
      reason: parsed.reason,
      remoteDate: parsed.remoteDate,
      localDate: parsed.localDate,
      output: fullOutput
    }
  }

  async launch(
    logWriter: LogWriter,
    launchArguments?: LaunchOption,
    args: string[] = [],
    skipVersionCheck = false
  ): Promise<boolean> {
    const prepared = await prepareStoreLaunch(
      this,
      this.appName,
      'legendary',
      logWriter
    )
    if (!prepared) return false
    const { gameSettings, gameInfo, rpcClient, offlineMode, env, wrappers } =
      prepared

    const languageCode =
      gameSettings.language || configStore.get('language', '')

    if (
      ![undefined, '0', 'false'].includes(env['USE_FAKE_EPIC_EXE']) &&
      existsSync(fakeEpicExePath)
    ) {
      if (isWindows) {
        env['LEGENDARY_WRAPPER_EXE'] = fakeEpicExePath
      } else {
        // on linux and mac, we copy the fake exe
        const fakeExeWinPath = 'C:\\windows\\command\\EpicGamesLauncher.exe'
        const fakeEpicExePathInPrefix = await getWinePath({
          path: fakeExeWinPath,
          gameSettings,
          variant: 'unix'
        })

        // we copy the file inside the prefix to avoid permission issues
        if (!existsSync(fakeEpicExePathInPrefix))
          copyFileSync(fakeEpicExePath, fakeEpicExePathInPrefix)
        env['LEGENDARY_WRAPPER_EXE'] = fakeExeWinPath
      }
    }

    let wineFlags: AllowedWineFlags = {}
    if (!prepared.isNative) {
      wineFlags = await getWineFlags(gameSettings, shlex.join(wrappers))
    } else if (wrappers.length) {
      wineFlags = {
        '--wrapper': NonEmptyString.parse(shlex.join(wrappers))
      }
    }

    const appNameToLaunch =
      launchArguments?.type === 'dlc'
        ? launchArguments.dlcAppName
        : this.appName

    const command: LegendaryCommand = {
      subcommand: 'launch',
      appName: LegendaryAppName.parse(appNameToLaunch),
      extraArguments: [
        ...args,
        launchParameters(launchArguments),
        gameSettings.launcherArgs
      ]
        .filter(Boolean)
        .join(' '),
      ...wineFlags
    }
    if (skipVersionCheck || gameSettings.ignoreGameUpdates)
      command['--skip-version-check'] = true
    if (languageCode) command['--language'] = NonEmptyString.parse(languageCode)
    if (launchArguments?.type === 'altExe')
      command['--override-exe'] = launchArguments.executable
    else if (gameSettings.targetExe)
      command['--override-exe'] = Path.parse(gameSettings.targetExe)
    if (offlineMode) command['--offline'] = true
    if (isCLINoGui) command['--skip-version-check'] = true
    if (gameInfo.isEAManaged) command['--origin'] = true
    if (gameInfo.isUbisoftManaged) command['--ubisoft'] = true

    sendGameStatusUpdate({
      appName: this.appName,
      runner: 'legendary',
      status: 'playing'
    })

    const { error } = await this.library.runRunnerCommand(command, {
      abortId: this.appName,
      env,
      logMessagePrefix: `Launching ${gameInfo.title}`,
      logWriters: gameSettings.verboseLogs ? [logWriter] : [],
      programs: await getGamePrograms(this)
    })

    launchCleanup(rpcClient)

    return !error
  }

  isNative(): boolean {
    return isWindows || (isMac && this.getGameInfo().install.platform === 'Mac')
  }

  async forceUninstall() {
    // Changes legendary's list of installed games
    await this.library.runRunnerCommand(
      {
        subcommand: 'uninstall',
        appName: this.appName,
        '-y': true,
        '--keep-files': true
      },
      { abortId: this.appName }
    )
    sendFrontendMessage('refreshLibrary', 'legendary')
  }

  async stop(stopWine = true) {
    // On Windows, aborting the command already ended everything it started.
    // Legendary may be busy with another game, so it can't be ended by name.
    if (!isWindows) killPattern(this.appName)

    if (stopWine && !this.isNative()) {
      await shutdownWine(await this.getSettings())
    }
  }

  async isGameAvailable(): Promise<boolean> {
    return isInstalledOnDisk(this.getGameInfo())
  }

  async updateEpicPlaytime(startPlayingDate: Date, finishedPlayingDate: Date) {
    const sessionMinutes =
      (finishedPlayingDate.getTime() - startPlayingDate.getTime()) / 1000 / 60

    if (sessionMinutes < 1) {
      return
    }

    const session: EpicPlaytimeSession = {
      appName: this.appName,
      startTime: startPlayingDate.toISOString(),
      endTime: finishedPlayingDate.toISOString()
    }

    if (!isOnline()) {
      logWarning('App offline, unable to post new session at this time', {
        prefix: LogPrefix.Legendary
      })
      queuePlaytimeSession(session)
      runOnceWhenOnline(() => this.library.syncQueuedEpicPlaytime())
      return
    }

    const auth = await LegendaryUser.getAuthToken()
    if (!auth) {
      logWarning('Unable to post session, credentials not present', {
        prefix: LogPrefix.Legendary
      })
      queuePlaytimeSession(session)
      return
    }

    const response = await this.library
      .postEpicPlaytimeSession(session)
      .catch(() => null)

    const status = response?.status
    if (!status || status < 200 || status >= 300) {
      if (status && !isRetryableStatus(status)) {
        logWarning(
          ['Discarding playtime session rejected with HTTP', status],
          LogPrefix.Legendary
        )
        return
      }
      logError('Failed to post session', { prefix: LogPrefix.Legendary })
      queuePlaytimeSession(session, auth.accountId)
      return
    }

    logInfo('Posted session to Epic', { prefix: LogPrefix.Legendary })
  }
}
