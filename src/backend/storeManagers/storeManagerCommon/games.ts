import {
  CloudSyncResult,
  ExecResult,
  GameInfo,
  GameSettings,
  InstalledInfo,
  InstallProgress,
  LaunchOption,
  Runner
} from 'common/types'
import { pagesSession } from 'backend/browser_data'
import {
  getSideloadPreset,
  getSideloadPresetLaunchArgs,
  getSideloadPresetLaunchEnv
} from 'common/sideload_presets'
import { getGameSettings } from '../../game_config'
import {
  getRunnerLogWriter,
  logError,
  logInfo,
  LogPrefix,
  logWarning
} from 'backend/logger'
import { basename, dirname } from 'path'
import { constants as FS_CONSTANTS, existsSync } from 'graceful-fs'
import i18next from 'i18next'
import {
  callRunner,
  getKnownFixesEnvVariables,
  launchCleanup,
  prepareLaunch,
  prepareWineLaunch,
  runWineCommand,
  setupEnvVars,
  setupWrapperEnvVars,
  setupWrappers
} from '../../launcher'
import { isLink } from 'common/utils'
import { access, chmod } from 'fs/promises'
import { quoteWord, splitArguments } from 'backend/utils/arguments'
import { showDialogBoxModalAuto } from '../../dialog'
import {
  createAbortController,
  deleteAbortController
} from '../../utils/aborthandler'
import { getGamePrograms, waitForEnd } from 'backend/running_game'
import { BrowserWindow, dialog, Menu, shell } from 'electron'
import { sendGameStatusUpdate, sendProgressUpdate } from 'backend/utils'
import {
  getWineFlags,
  isUmuSupported
} from 'backend/utils/compatibility_layers'
import { getUmuId } from 'backend/wiki_game_info/umu'
import { isLinux, isMac, isWindows } from 'backend/constants/environment'
import { windowIcon } from 'backend/constants/paths'

import type LogWriter from 'backend/logger/log_writer'
import type CacheStore from 'backend/cache'
import { Game } from '../../../common/types/game_manager'

export async function getAppSettings(appName: string): Promise<GameSettings> {
  return getGameSettings(appName)
}

/** What a store returns for a game which it does not know (anymore) */
export function missingGameInfo(
  appName: string,
  runner: Runner,
  logPrefix: LogPrefix
): GameInfo {
  logError(
    [
      'Could not get game info for',
      `${appName},`,
      'returning empty object. Something is probably gonna go wrong soon'
    ],
    logPrefix
  )
  return {
    app_name: '',
    runner,
    art_cover: '',
    art_square: '',
    install: {},
    is_installed: false,
    title: '',
    canRunOffline: false
  }
}

/** The loaded game, or the stored one while the library is not loaded */
export function findGameInfo(
  appName: string,
  library: Map<string, GameInfo>,
  installedGames: Map<string, InstalledInfo>,
  libraryStore: CacheStore<GameInfo[], 'games'>
): GameInfo | undefined {
  const loaded = library.get(appName)
  if (loaded) return loaded

  const game = libraryStore
    .get('games', [])
    .find(({ app_name }) => app_name === appName)
  const install = installedGames.get(appName)
  return game && install ? { ...game, install, is_installed: true } : game
}

/** Whether games for the platform run here without Wine */
export const isNativePlatform = (platform = '') =>
  isWindows ||
  (isMac && ['osx', 'mac'].includes(platform.toLowerCase())) ||
  (isLinux && platform.toLowerCase() === 'linux')

export const isInstalledOnDisk = ({ is_installed, install }: GameInfo) =>
  Boolean(
    is_installed && install.install_path && existsSync(install.install_path)
  )

export function logGamesList(
  runner: 'gog' | 'zoom' | 'steam',
  games: GameInfo[]
) {
  const lines = games
    .map(
      ({ title, app_name, install, is_installed }) =>
        `* ${title} (App name: ${app_name})${install?.is_dlc ? ' - DLC' : ''}${is_installed ? ' - Installed' : ''}`
    )
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
  void getRunnerLogWriter(runner).logInfo(
    `Games List:\n${lines.join('\n')}\n\nTotal: ${lines.length}\n`
  )
}

/**
 * The error of a download. The store programs end normally after most failures,
 * so these are only in the exit code or in one of the `messages`.
 */
export function downloadError(
  program: string,
  { error, abort, exitCode, stdout, stderr }: ExecResult,
  messages: RegExp[] = []
): string | undefined {
  if (error || abort) return error
  const output = `${stdout}\n${stderr}`
  return (
    messages
      .map((message) => output.match(message)?.[1].trim())
      .find(Boolean) ??
    (exitCode ? `${program} exited with code ${exitCode}` : undefined)
  )
}

/** For stores which don't keep saves */
export const noCloudSaves = (
  appName: string,
  runner: Runner,
  output = ''
): CloudSyncResult => ({
  appName,
  runner,
  state: 'failed',
  reason: 'not-supported',
  output
})

/** The result of a command that could not do its work */
export const execFailure = (error: string): ExecResult => ({
  stdout: '',
  stderr: error,
  error
})

/** The parameters of a launch option, the other types change what is started */
export const launchParameters = (option?: LaunchOption) =>
  option && (option.type === undefined || option.type === 'basic')
    ? option.parameters
    : ''

/** The program to start for legendary and gogdl, nile can't change it */
export const overrideExeArgs = (
  option: LaunchOption | undefined,
  { targetExe }: GameSettings
) => {
  const exe = option?.type === 'altExe' ? option.executable : targetExe
  return exe ? ['--override-exe', exe] : []
}

/** What legendary, gogdl and nile start the game with */
export async function wrapperArgs({
  gameSettings,
  isNative,
  wrappers
}: {
  gameSettings: GameSettings
  isNative: boolean
  wrappers: string[]
}): Promise<string[]> {
  const wrapper = wrappers.map(quoteWord).join(' ')
  if (!isNative) return getWineFlags(gameSettings, wrapper)
  return wrapper ? ['--wrapper', wrapper] : []
}

const readNumber = (data: string, pattern: RegExp) => {
  const value = Number(data.match(pattern)?.[1])
  return Number.isNaN(value) ? undefined : value
}

/**
 * Collects the progress lines of a store's command line tool, and sends them
 * to the interface each time all values are known
 */
export class DownloadProgress {
  private progress: InstallProgress = { bytes: undefined, eta: '' }

  constructor(
    private readonly appName: string,
    private readonly runner: Runner,
    private readonly logPrefix: LogPrefix
  ) {}

  /** The next part of the download counts from zero */
  restart(status: 'installing' | 'updating') {
    this.progress = { bytes: undefined, eta: '' }
    sendProgressUpdate({
      appName: this.appName,
      runner: this.runner,
      status,
      progress: { eta: '' }
    })
  }

  read(
    status: 'installing' | 'updating',
    data: string,
    title: () => string,
    percentOf?: (bytes: number) => number | undefined
  ) {
    const progress = this.progress
    progress.eta ||= data.match(/ETA: (\d\d:\d\d:\d\d)/m)?.[1] ?? ''
    progress.bytes ??= readNumber(data, /Downloaded: (\S+) MiB/m)
    progress.downSpeed ||= readNumber(data, /Download\t- (\S+.) MiB/m)
    progress.diskSpeed ||= readNumber(data, /Disk\t- (\S+.) MiB/m)
    if (!percentOf) {
      progress.percent ||= readNumber(data, /Progress: (\d+\.\d+) /m)
    } else if (progress.bytes !== undefined) {
      progress.percent = percentOf(progress.bytes)
    }

    const { percent, bytes, eta, downSpeed, diskSpeed } = progress
    if (
      !eta ||
      [percent, bytes, downSpeed, diskSpeed].some(
        (value) => value === undefined
      )
    ) {
      return
    }

    logInfo(
      [
        `Progress for ${title()}:`,
        `${percent}%/${bytes}/${eta}`,
        `Down: ${downSpeed}MB/s / Disk: ${diskSpeed}MB/s`
      ],
      this.logPrefix
    )
    sendProgressUpdate({
      appName: this.appName,
      runner: this.runner,
      status,
      progress
    })
    this.progress = { bytes: undefined, eta: '' }
  }
}

/**
 * The part of a launch which is the same for all command line tools: checks,
 * environment, wrappers and Wine. Returns undefined if the launch was aborted.
 */
export async function prepareStoreLaunch(
  game: Game,
  appName: string,
  runner: Runner,
  logWriter: LogWriter
) {
  const gameSettings = await game.getSettings()
  const gameInfo = game.getGameInfo()
  const isNative = game.isNative()

  const prepared = await prepareLaunch(
    gameSettings,
    logWriter,
    gameInfo,
    isNative
  )
  const { rpcClient, steamRuntime, offlineMode } = prepared

  const abort = (reason?: string) => {
    logWriter.logError(['Launch aborted:', reason])
    launchCleanup(rpcClient)
    if (reason) {
      showDialogBoxModalAuto({
        title: i18next.t('box.error.launchAborted'),
        message: reason,
        type: 'ERROR'
      })
    }
    return undefined
  }

  if (!prepared.success) return abort(prepared.failureReason)

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...setupWrapperEnvVars({ appName, appRunner: runner }),
    ...setupEnvVars(gameSettings, gameInfo.install.install_path),
    ...getKnownFixesEnvVariables(appName, runner)
  }

  const wrappers = setupWrappers(
    gameSettings,
    prepared.mangoHudCommand,
    prepared.gameModeBin,
    prepared.gameScopeCommand,
    // The other stores start Wine games with runWineCommand, which adds umu
    // itself. Doing it here as well would run umu inside umu.
    steamRuntime?.length &&
      (isNative || ['legendary', 'gog', 'nile'].includes(runner))
      ? [...steamRuntime]
      : undefined
  )

  if (!isNative) {
    const wine = await prepareWineLaunch(game, logWriter)
    if (!wine.success) return abort(wine.failureReason)
    Object.assign(env, wine.envVars)

    if (await isUmuSupported(gameSettings)) {
      const gameId =
        gameSettings.umuGameId?.trim() || (await getUmuId(appName, runner))
      if (gameId) env.GAMEID = gameId
    }
  }

  return {
    gameSettings,
    gameInfo,
    isNative,
    rpcClient,
    offlineMode,
    env,
    wrappers
  }
}

type BrowserGameOptions = {
  browserUrl: string
  abortId: string
  customUserAgent?: string
  launchFullScreen?: boolean
}

const openNewBrowserGameWindow = async ({
  browserUrl,
  abortId,
  customUserAgent,
  launchFullScreen
}: BrowserGameOptions): Promise<boolean> => {
  const hostname = new URL(browserUrl).hostname
  pagesSession(hostname)

  return new Promise((res) => {
    const browserGame = new BrowserWindow({
      icon: windowIcon,
      fullscreen: launchFullScreen ?? false,
      autoHideMenuBar: true,
      webPreferences: {
        partition: `persist:${hostname}`,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false
      }
    })

    // Remote web apps should never be able to open arbitrary native windows or
    // request sensitive permissions. Login popups are kept inside Electron so
    // that the session (and therefore the login) is shared with the app.
    browserGame.webContents.setWindowOpenHandler(({ url }) => {
      if (!/^https?:\/\//i.test(url)) {
        return { action: 'deny' }
      }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            partition: `persist:${hostname}`,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      }
    })

    const allowedPermissions = new Set([
      'fullscreen',
      'pointerLock',
      'clipboard-sanitized-write'
    ])
    browserGame.webContents.session.setPermissionRequestHandler(
      (_contents, permission, callback) => {
        callback(allowedPermissions.has(permission))
      }
    )
    browserGame.webContents.session.setPermissionCheckHandler(
      (_contents, permission) => allowedPermissions.has(permission)
    )

    browserGame.setMenu(
      Menu.buildFromTemplate([
        { role: 'close' },
        { role: 'reload' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ])
    )

    // Electron's own one is refused by some sites
    const [chromeVersion] = process.versions.chrome.split('.')
    const defaultUserAgent = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion}.0.0.0 Safari/537.36`
    browserGame.webContents.userAgent = customUserAgent || defaultUserAgent

    browserGame.menuBarVisible = false
    browserGame.loadURL(browserUrl).catch((error) => {
      // The window shows the error itself
      logWarning([`Could not load ${browserUrl}:`, error], LogPrefix.Backend)
    })
    browserGame.on('ready-to-show', () => browserGame.show())

    const abortController = createAbortController(abortId)

    abortController.signal.addEventListener('abort', () => {
      browserGame.close()
    })

    browserGame.webContents.on('will-prevent-unload', (event) => {
      const choice = dialog.showMessageBoxSync(browserGame, {
        type: 'question',
        buttons: [i18next.t('box.yes'), i18next.t('box.no')],
        title: i18next.t('box.warning.sideload.confirmExit.title'),
        message: i18next.t('box.warning.sideload.confirmExit.message'),
        defaultId: 0,
        cancelId: 1
      })
      const leave = choice === 0
      if (leave) {
        event.preventDefault()
      }
    })

    browserGame.on('closed', () => {
      deleteAbortController(abortId)
      res(true)
    })
  })
}

export async function launchGame(
  game: Game,
  logWriter: LogWriter,
  args: string[] = [],
  launchUrl = game.getGameInfo().launchUrl
): Promise<boolean> {
  const gameInfo = game.getGameInfo()
  const { app_name: appName, runner, install, browserUrl } = gameInfo
  const settings = await getAppSettings(appName)
  const executable = settings.targetExe || install.executable

  if (browserUrl) {
    sendGameStatusUpdate({ appName, runner, status: 'playing' })
    try {
      return await openNewBrowserGameWindow({
        browserUrl,
        abortId: appName,
        customUserAgent: gameInfo.customUserAgent,
        launchFullScreen: gameInfo.launchFullScreen
      })
    } finally {
      sendGameStatusUpdate({ appName, runner, status: 'done' })
    }
  }

  // An executable takes precedence, so that one chosen in an edit is used
  const target = executable || launchUrl
  if (!target) return false
  if (!isWindows && !executable) {
    logInfo(`Opening ${target} for ${appName}`, LogPrefix.Backend)
    if (game.isNative()) {
      await shell.openExternal(target)
    } else {
      await runWineCommand({
        gameSettings: settings,
        commandParts: ['start', target],
        wait: false,
        protonVerb: 'run'
      })
    }
    return true
  }
  const preset =
    runner === 'sideload' && gameInfo.presetId
      ? getSideloadPreset(gameInfo.presetId)
      : undefined
  const commandParts = [
    ...splitArguments(settings.launcherArgs, game.isNative()),
    ...(preset ? getSideloadPresetLaunchArgs(preset, process.platform) : []),
    ...args
  ]

  const prepared = await prepareStoreLaunch(game, appName, runner, logWriter)
  if (!prepared) return false
  const { gameSettings, isNative, rpcClient, env, wrappers } = prepared

  const programs = await getGamePrograms(game)
  const since = new Date()
  sendGameStatusUpdate({ appName, runner, status: 'playing' })
  logInfo(
    `launching ${isNative ? '' : 'non-'}native: ${target} ${commandParts.join(' ')}`,
    LogPrefix.Backend
  )

  if (isNative) {
    try {
      if (!isWindows) await access(target, FS_CONSTANTS.X_OK)
    } catch {
      logWarning(
        'File not executable, changing permissions temporarily',
        LogPrefix.Backend
      )
      // On Mac, it gives an error when changing the permissions of the file inside the app bundle. But we need it for other executables like scripts.
      if (isLinux || (isMac && !target.endsWith('.app'))) {
        await chmod(target, 0o775)
      }
    }

    await callRunner(
      commandParts,
      {
        name: runner,
        logPrefix: LogPrefix.Backend,
        bin: isLink(target) ? target : basename(target),
        dir: isLink(target) ? undefined : dirname(target)
      },
      {
        env,
        wrappers,
        // Lets Stop end the game and everything it started
        abortId: appName,
        programs,
        logWriters: [logWriter],
        logMessagePrefix: LogPrefix.Backend
      }
    )
  } else {
    await runWineCommand({
      commandParts: [target, ...commandParts],
      gameSettings,
      wait: true,
      protonVerb: 'waitforexitandrun',
      startFolder: dirname(target),
      options: {
        wrappers,
        logWriters: [logWriter],
        env: { ...env, ...(preset ? getSideloadPresetLaunchEnv(preset) : {}) },
        logMessagePrefix: LogPrefix.Backend
      }
    })
    if (programs) {
      const stop = createAbortController(appName).signal
      await waitForEnd(programs, since, stop)
      deleteAbortController(appName)
    }
  }

  launchCleanup(rpcClient)
  return true
}
