import {
  CallRunnerOptions,
  GameInfo,
  GameStatus,
  Runner,
  ExecResult,
  LaunchPreperationResult,
  RpcClient,
  WineInstallation,
  WineCommandArgs,
  GameSettings,
  LaunchParams,
  StatusPromise
} from 'common/types'
// This handles launching games, prefix creation etc..

import i18next from 'i18next'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from 'graceful-fs'
import { join, dirname, isAbsolute } from 'path'

import {
  constructAndUpdateRPC,
  isEpicServiceOffline,
  quoteIfNecessary,
  errorHandler,
  removeQuoteIfNecessary,
  memoryLog,
  quotePowerShell,
  quoteWindowsArg,
  sendGameStatusUpdate,
  checkWineBeforeLaunch,
  isMacSonomaOrHigher,
  askForceUninstall,
  getGame
} from './utils'
import {
  createGameLogWriter,
  getRunnerLogWriter,
  logDebug,
  logError,
  logInfo,
  LogPrefix,
  logWarning
} from './logger'
import { GlobalConfig } from './config'
import { DXVK, runWineCommandOnGame, Winetricks } from './tools'
import gogSetup from './storeManagers/gog/setup'
import nileSetup from './storeManagers/nile/setup'
import { spawn, spawnSync } from 'child_process'
import shlex from 'shlex'
import { isOnline } from './online_monitor'
import { showDialogBoxModalAuto } from './dialog'
import { legendarySetup } from './storeManagers/legendary/setup'
import { libraryManagerMap } from 'backend/storeManagers'
import { LegendaryCommand } from './storeManagers/legendary/commands'
import { setTimeout as sleep } from 'timers/promises'
import { searchForExecutableOnPath } from './utils/path'
import {
  createAbortController,
  deleteAbortController
} from './utils/aborthandler'
import { download, isInstalled } from './wine/runtimes'
import { getMainWindow } from './main_window'
import { backendEvents } from './backend_events'
import { releaseForGame } from './window_suspend'
import {
  endGame,
  GamePrograms,
  getGamePrograms,
  helperEnvironment,
  waitForEnd,
  waitForGame,
  windowsHelper
} from './running_game'
import { getUmuPath, isUmuSupported } from './utils/compatibility_layers'
import { extractWinePath } from './cloud_saves/paths'
import { app, powerSaveBlocker } from 'electron'
import gogPresence from './storeManagers/gog/presence'
import { addRecentGame } from './recent_games'
import { tsStore } from './constants/key_value_stores'
import {
  defaultUmuPath,
  sharedWinePrefix,
  flatpakHome,
  galaxyCommunicationExePath,
  gamesConfigPath,
  runtimePath,
  toolsCachePath,
  toolsPath,
  userHome
} from './constants/paths'
import { portableRoot } from './constants/portable'
import {
  isCLINoGui,
  isLinux,
  isMac,
  isSteamDeckGameMode,
  isWindows,
  isIntelMac,
  isSteamDeck,
  isFlatpak,
  flatpakRuntimeVersion
} from './constants/environment'
import { formatSystemInfo, getSystemInfo } from './utils/systeminfo'
import { gameAnticheatInfo, getKnownFixesFor } from './community_data'

import type { PartialDeep } from 'type-fest'
import type LogWriter from './logger/log_writer'
import {
  followMovedOverlay,
  isEnabled
} from './storeManagers/legendary/eos_overlay'
import { stopAureliaDaemonOnExit } from './storeManagers/steam/aurelia'
import { Game } from 'common/types/game_manager'
import { unquotePath } from 'common/utils'

/** How long a game that ended can come back after its launcher */
const COMES_BACK_MS = 5 * 60_000

export const launchEventCallback = async ({
  appName,
  launchArguments,
  runner,
  skipVersionCheck,
  args
}: LaunchParams): StatusPromise => {
  const game = libraryManagerMap[runner].getGame(appName)
  const gameInfo = game.getGameInfo()
  const sendStatus = (
    status: 'done' | 'launching' | 'playing' | 'syncing-saves'
  ) => sendGameStatusUpdate({ appName, runner, status })

  if (
    gameInfo.install.install_path &&
    !existsSync(gameInfo.install.install_path)
  ) {
    await askForceUninstall(game)

    sendStatus('done')

    return { status: 'abort' }
  }

  const gameSettings = await game.getSettings()
  let { savesPath, gogSaves = [] } = gameSettings
  // Steam syncs inside its own launch
  const autoSyncSaves = runner !== 'steam' && gameSettings.autoSyncSaves

  const refreshSavePaths = async () => {
    const { refreshSavePathsIfConfigurationChanged } =
      await import('./save_sync')
    if (await refreshSavePathsIfConfigurationChanged(appName, runner)) {
      const updated = await game.getSettings()
      savesPath = updated.savesPath
      gogSaves = updated.gogSaves ?? []
    }
  }

  if (!launchArguments && gameSettings.lastUsedLaunchOption) {
    launchArguments = gameSettings.lastUsedLaunchOption
  }

  const { title } = gameInfo

  const { minimizeOnLaunch, noTrayIcon } = GlobalConfig.get().getSettings()

  if (!tsStore.has(appName)) {
    tsStore.set(`${appName}.firstPlayed`, new Date().toISOString())
  }

  logInfo(`Launching ${title} (${appName})`, LogPrefix.Backend)

  const syncSaves = async (direction: 'download' | 'upload') => {
    if (!autoSyncSaves || !isOnline()) return

    // The game is over, uploading its saves is a separate step
    if (direction === 'upload') sendStatus('done')
    sendStatus('syncing-saves')
    logInfo(`Starting to ${direction} saves for ${title}`, LogPrefix.Backend)
    try {
      await refreshSavePaths()
      const { state, reason } = await game.syncSaves(
        direction === 'download' ? '--skip-upload' : '--skip-download',
        savesPath,
        gogSaves
      )
      if (state === 'ok') {
        logInfo(
          `Finished ${direction} of saves for ${title}`,
          LogPrefix.Backend
        )
      } else {
        logWarning(
          `Could not ${direction} saves for ${title}: ${state}${reason ? ` (${reason})` : ''}`,
          LogPrefix.Backend
        )
      }
    } catch (error) {
      logError(
        `Could not ${direction} saves for ${title}. ${error}`,
        LogPrefix.Backend
      )
    }
  }
  await syncSaves('download')

  sendStatus('launching')

  const mainWindow = getMainWindow()
  if (minimizeOnLaunch && !noTrayIcon && mainWindow?.isVisible()) {
    mainWindow.hide()
  }

  const logWriter = await createGameLogWriter(appName, runner)

  if (!gameSettings.verboseLogs) {
    await logWriter.logWarning('IMPORTANT: Logs are disabled', {
      forceLog: true
    })
    await logWriter.logWarning(
      "Enable verbose logs in Game's settings > Advanced tab > 'Enable verbose logs' before reporting an issue.",
      { forceLog: true }
    )
  }

  const isNative = game.isNative()

  // check if isNative, if not, check if wine is valid
  if (!isNative) {
    const isWineOkToLaunch = await checkWineBeforeLaunch(
      gameInfo,
      gameSettings,
      logWriter
    )

    if (!isWineOkToLaunch) {
      logError(
        `Was not possible to launch using ${gameSettings.wineVersion.name}`,
        LogPrefix.Backend
      )

      sendStatus('done')

      await logWriter.close()

      return { status: 'error' }
    }
  }

  // Every game has its own, another one may still run when this one ends
  logInfo('Preventing display from sleep', LogPrefix.Backend)
  const displayBlocker = powerSaveBlocker.start('prevent-display-sleep')

  // Browser games run inside Zero, there is nothing to make room for
  const restoreWindow = gameInfo.browserUrl ? undefined : await releaseForGame()

  const { launchDelay: ownDelay = -1 } = gameSettings
  const delay =
    ownDelay < 0 ? GlobalConfig.get().getSettings().launchDelay : ownDelay
  if (delay && !gameInfo.browserUrl) {
    logInfo(`Waiting ${delay} s before the game starts`, LogPrefix.Backend)
    await new Promise((resolve) => setTimeout(resolve, delay * 1000))
  }

  let launchErrorMsg: string | undefined = undefined
  let launchedAt = new Date()
  let finishedPlayingDate = launchedAt
  const programs = await getGamePrograms(game)

  const launch = async () => {
    await runLaunchScript(gameInfo, gameSettings, 'before', logWriter)
    launchedAt = new Date()

    sendStatus('launching')

    const command = game.launch(
      logWriter,
      launchArguments,
      args,
      skipVersionCheck
    )

    if (runner === 'gog') {
      gogPresence.setCurrentGame(appName)
      void gogPresence.setPresence()
    }
    return command
  }

  const launchResult = await launch()
    .catch(async (exception) => {
      logError(exception, LogPrefix.Backend)
      await logWriter.logError([
        `An exception occurred when launching the game:`
      ])
      await logWriter.logError(exception)
      launchErrorMsg =
        exception instanceof Error ? exception.message : String(exception)

      return false
    })
    .then(async (started) => {
      finishedPlayingDate = new Date()
      // The window would cover the game of a link, which could still run
      const isOver = programs || gameInfo.browserUrl || !isWindows || !started
      if (isOver) restoreWindow?.()
      await runLaunchScript(gameInfo, gameSettings, 'after', logWriter).catch(
        (error) => logError(error, LogPrefix.Backend)
      )
      await logWriter.close()
      return started
    })

  if (runner === 'gog') {
    gogPresence.setCurrentGame('')
    await gogPresence.setPresence()
  }
  logInfo('Stopping Display Power Saver Blocker', LogPrefix.Backend)
  powerSaveBlocker.stop(displayBlocker)

  await endSession(launchedAt, finishedPlayingDate)

  // Exit if we've been launched without UI
  if (isCLINoGui) {
    await stopAureliaDaemonOnExit()
    app.exit()
  }

  if (programs && launchResult) {
    void waitForReturn(programs, launchedAt).catch((error) =>
      logError(['Could not look for the game:', error], LogPrefix.Backend)
    )
  }

  return { status: launchResult ? 'done' : 'error', error: launchErrorMsg }

  async function endSession(from: Date, to: Date) {
    // Update playtime and last played date
    tsStore.set(`${appName}.lastPlayed`, to.toISOString())
    // Playtime of this session in minutes
    const sessionPlaytime = (to.getTime() - from.getTime()) / 1000 / 60
    const totalPlaytime =
      sessionPlaytime + tsStore.get(`${appName}.totalPlayed`, 0)
    tsStore.set(`${appName}.totalPlayed`, Math.round(totalPlaytime))

    const { disablePlaytimeSync } = GlobalConfig.get().getSettings()
    if (!disablePlaytimeSync) {
      if (runner === 'gog') {
        await libraryManagerMap['gog']
          .getGame(appName)
          .updateGOGPlaytime(from, to)
      } else if (runner === 'legendary') {
        await libraryManagerMap['legendary']
          .getGame(appName)
          .updateEpicPlaytime(from, to)
      }
    } else if (runner === 'gog' || runner === 'legendary') {
      logWarning(
        'Posting playtime session to server skipped - playtime sync disabled',
        { prefix: LogPrefix.Backend }
      )
    }
    addRecentGame(gameInfo)

    await syncSaves('upload')

    sendStatus('done')
  }

  /** A launcher can ask a store to start the game, and quit before it runs */
  async function waitForReturn(gamePrograms: GamePrograms, since: Date) {
    const giveUp = new AbortController()
    const timer = setTimeout(() => giveUp.abort(), COMES_BACK_MS)
    // It is started again, updated or uninstalled
    const onStatus = (update: GameStatus) => {
      if (update.appName === appName) giveUp.abort()
    }
    backendEvents.on('gameStatusUpdate', onStatus)
    const stopLooking = () => {
      clearTimeout(timer)
      backendEvents.off('gameStatusUpdate', onStatus)
    }
    const stop = new AbortController()
    let from = since
    let blocker: number | undefined
    let bringBack: Promise<() => void> | undefined

    const isBack = await waitForGame({
      programs: gamePrograms,
      since,
      stop: stop.signal,
      giveUp: giveUp.signal,
      onStart: () => {
        stopLooking()
        from = new Date()
        createAbortController(appName).signal.addEventListener('abort', () =>
          stop.abort()
        )
        sendStatus('playing')
        blocker = powerSaveBlocker.start('prevent-display-sleep')
        bringBack = releaseForGame()
      }
    })
    stopLooking()
    if (!isBack) return

    deleteAbortController(appName)
    if (blocker !== undefined) powerSaveBlocker.stop(blocker)
    ;(await bringBack)?.()
    await endSession(from, new Date())
    await waitForReturn(gamePrograms, from)
  }
}

type SettingKeys = (keyof GameSettings)[]

const WINE_ONLY_SETTINGS: SettingKeys = [
  'wineVersion',
  'winePrefix',
  'autoInstallDxvk',
  'autoInstallDxvkNvapi',
  'autoInstallVkd3d',
  'enableDXVKFpsLimit'
]
const LINUX_ONLY_SETTINGS: SettingKeys = [
  'useGameMode',
  'gamescope',
  'nvidiaPrime',
  'battlEyeRuntime',
  'eacRuntime',
  'enableFSR',
  'enableWineWayland',
  'enableHDR',
  'enableWoW64',
  'showMangohud',
  'disableUMU',
  'steamRuntime',
  'enableFsync'
]
const MAC_ONLY_SETTINGS: SettingKeys = [
  'enableMsync',
  'wineCrossoverBottle',
  'advertiseAvxForRosetta'
]

/** Settings that have no effect on this system or for this kind of game */
function unusedSettings(
  { wineVersion }: GameSettings,
  notNative: boolean
): SettingKeys {
  if (isWindows) {
    return [
      ...WINE_ONLY_SETTINGS,
      ...LINUX_ONLY_SETTINGS,
      ...MAC_ONLY_SETTINGS,
      'enableEsync',
      'DXVKFpsCap',
      'showFps',
      'preferSystemLibs'
    ]
  }

  if (isLinux) {
    if (!notNative) {
      return [
        ...MAC_ONLY_SETTINGS,
        ...WINE_ONLY_SETTINGS,
        'enableFsync',
        'enableEsync',
        'enableFSR',
        'enableWineWayland',
        'enableHDR',
        'enableWoW64',
        'showFps',
        'eacRuntime',
        'battlEyeRuntime',
        'useGameMode'
      ]
    }
    const unused: SettingKeys = [...MAC_ONLY_SETTINGS, 'steamRuntime']
    if (wineVersion?.type === 'proton') {
      unused.push('autoInstallDxvk', 'autoInstallVkd3d')
    }
    if (isSteamDeck) unused.push('autoInstallDxvkNvapi')
    return unused
  }

  if (!notNative) {
    return [
      ...LINUX_ONLY_SETTINGS,
      ...WINE_ONLY_SETTINGS,
      'wineCrossoverBottle',
      'advertiseAvxForRosetta'
    ]
  }
  const unused: SettingKeys = [
    ...LINUX_ONLY_SETTINGS,
    'preferSystemLibs',
    'autoInstallVkd3d',
    'autoInstallDxvkNvapi'
  ]
  switch (wineVersion?.type) {
    case 'wine':
      unused.push('wineCrossoverBottle', 'advertiseAvxForRosetta')
      if (wineVersion.name?.includes('DXMT')) unused.push('autoInstallDxvk')
      break
    case 'toolkit':
      unused.push('autoInstallDxvk', 'wineCrossoverBottle')
      break
    case 'crossover':
      unused.push('autoInstallDxvk', 'winePrefix')
      break
  }
  return unused
}

function filterGameSettingsForLog(
  originalSettings: GameSettings,
  notNative: boolean
): PartialDeep<GameSettings> {
  const gameSettings: PartialDeep<GameSettings> =
    structuredClone(originalSettings)

  // if this is visible, it means verboseLogs is true, no need to print it
  delete gameSettings.verboseLogs

  const { gamescope } = gameSettings
  if (gamescope && !gamescope.enableLimiter) {
    delete gamescope.fpsLimiter
    delete gamescope.fpsLimiterNoFocus
  }
  if (gamescope && !gamescope.enableUpscaling) {
    delete gamescope.upscaleMethod
    delete gamescope.upscaleHeight
    delete gamescope.upscaleWidth
    delete gamescope.gameHeight
    delete gamescope.gameWidth
    delete gamescope.windowType
  }

  for (const key of unusedSettings(originalSettings, notNative)) {
    delete gameSettings[key]
  }
  return gameSettings
}

export async function prepareLaunch(
  gameSettings: GameSettings,
  logWriter: LogWriter,
  gameInfo: GameInfo,
  isNative: boolean
): Promise<LaunchPreperationResult> {
  const globalSettings = GlobalConfig.get().getSettings()

  let offlineMode = gameSettings.offlineMode || !isOnline()

  if (!offlineMode && gameInfo.runner === 'legendary') {
    offlineMode = await isEpicServiceOffline()
  }

  // Check if the game needs an internet connection
  if (!gameInfo.canRunOffline && offlineMode) {
    logWriter.logWarning(
      'Offline Mode is on but the game does not allow offline mode explicitly.'
    )
  }

  // Update Discord RPC if enabled
  let rpcClient = undefined
  if (globalSettings.discordRPC) {
    rpcClient = constructAndUpdateRPC(gameInfo)
  }

  await logWriter.logInfo([
    'Launching',
    `"${gameInfo.title}" (${gameInfo.runner})`
  ])
  await logWriter.logInfo(['Native?', isNative])

  if (gameInfo.thirdPartyManagedApp) {
    const folder = isWindows ? null : await getPrefixFolder(gameSettings)
    if (folder) await logWriter.logInfo(['Installed in:', folder])

    await logWriter.logInfo([
      'Managed by a third-party app:',
      gameInfo.thirdPartyManagedApp,
      '\n\n'
    ])
  } else {
    const installPath =
      gameInfo.runner === 'sideload'
        ? gameInfo.folder_name
        : gameInfo.install.install_path

    await logWriter.logInfo(['Installed in:', installPath, '\n\n'])
  }

  await logWriter.logInfo([
    'System Info:',
    getSystemInfo()
      .then(formatSystemInfo)
      .then((s) => `\n${s}\n\n`)
  ])

  await logWriter.logInfo([
    'Game Settings:',
    filterGameSettingsForLog(gameSettings, !isNative),
    '\n',
    `Stored at: ${join(gamesConfigPath, gameInfo.app_name + '.json')}`,
    '\n\n'
  ])

  const acInfoPromise = gameAnticheatInfo(gameInfo.namespace)
  logWriter.logInfo(
    acInfoPromise.then((info) =>
      info?.status ? `Anticheat Status: ${info.status}` : ''
    )
  )
  logWriter.logInfo([
    acInfoPromise.then((info) =>
      info?.anticheats ? `Anticheats: ${info.anticheats}\n\n` : ''
    )
  ])

  const knownFixes = getKnownFixesFor(gameInfo.app_name, gameInfo.runner)
  if (knownFixes && knownFixes.wikiLink) {
    logWriter.logInfo(`Wiki Link, read this: ${knownFixes.wikiLink}\n\n`)
  }

  // If we're not on Linux, we can return here
  if (!isLinux) {
    return { success: true, rpcClient, offlineMode }
  }

  // Figure out where MangoHud/GameMode/Gamescope are located, if they're enabled
  let mangoHudCommand: string[] = []
  let gameModeBin: string | null = null
  const gameScopeCommand: string[] = []
  if (gameSettings.showMangohud && !isSteamDeckGameMode) {
    const mangoHudBin = await searchForExecutableOnPath('mangohud')
    if (!mangoHudBin) {
      let reason =
        'Mangohud is enabled, but `mangohud` executable could not be found on $PATH'
      if (isFlatpak) {
        reason = `${reason}. Make sure to install Mangohud's flatpak package with runtime ${flatpakRuntimeVersion} and restart Zero.`
      }
      logWarning(reason)
    } else {
      mangoHudCommand = [mangoHudBin, '--dlsym']
    }
  }

  if (gameSettings.useGameMode) {
    gameModeBin = await searchForExecutableOnPath('gamemoderun')
    if (!gameModeBin) {
      return {
        success: false,
        failureReason:
          'GameMode is enabled, but `gamemoderun` executable could not be found on $PATH'
      }
    }
  }

  const gamescopeSettings = gameSettings.gamescope
  const wantsGamescope =
    gamescopeSettings &&
    (gamescopeSettings.enableLimiter ||
      gamescopeSettings.enableUpscaling ||
      gamescopeSettings.enableForceGrabCursor ||
      gamescopeSettings.enableHDR ||
      gamescopeSettings.enableAdaptiveSync ||
      !!gamescopeSettings.additionalOptions?.trim())

  if (wantsGamescope && !isSteamDeckGameMode) {
    const gameScopeBin = await searchForExecutableOnPath('gamescope')
    if (!gameScopeBin) {
      let warningMessage =
        'Gamescope is enabled, but `gamescope` executable could not be found on $PATH'
      if (isFlatpak) {
        warningMessage = `${warningMessage}. Make sure to install Gamescope's flatpak package with runtime ${flatpakRuntimeVersion}`
      }

      logWarning(warningMessage)
    } else {
      gameScopeCommand.push(
        gameScopeBin,
        ...gamescopeArgs(gameScopeBin, gamescopeSettings),
        ...(gameSettings.showMangohud ? ['--mangoapp'] : []),
        ...shlex.split(gamescopeSettings.additionalOptions ?? ''),
        // Has to be the last option
        '--'
      )
    }
  }

  let steamRuntime = undefined
  const umuAvailable =
    (await isInstalled('umu')) || (await getUmuPath()) !== defaultUmuPath
  const useUmu =
    (!isNative && (await isUmuSupported(gameSettings, false))) ||
    (isNative && gameSettings.steamRuntime)

  if (useUmu && !umuAvailable) {
    await download('umu')
  }

  if (useUmu) steamRuntime = [await getUmuPath()]

  return {
    success: true,
    rpcClient,
    mangoHudCommand,
    gameModeBin: gameModeBin ?? undefined,
    gameScopeCommand,
    steamRuntime,
    offlineMode
  }
}

function gamescopeArgs(
  gameScopeBin: string,
  settings: NonNullable<GameSettings['gamescope']>
): string[] {
  // Gamescope does not provide a version option and they changed
  // cli options on version 3.12. So we do what lutris does.
  const { stderr } = spawnSync(gameScopeBin, ['--help'], { encoding: 'utf-8' })
  const oldVersion = !stderr?.includes('-F, --filter')

  const args: string[] = []
  const add = (flag: string, value?: string) => {
    if (value) args.push(flag, value)
  }

  if (settings.enableUpscaling) {
    add('-w', settings.gameWidth)
    add('-h', settings.gameHeight)
    add('-W', settings.upscaleWidth)
    add('-H', settings.upscaleHeight)

    // The old version has no known option for stretch
    const methods: Record<string, { old: string[]; current: string[] }> = {
      fsr: { old: ['-U'], current: ['-F', 'fsr'] },
      nis: { old: ['-Y'], current: ['-F', 'nis'] },
      integer: { old: ['-i'], current: ['-S', 'integer'] },
      stretch: { old: [], current: ['-S', 'stretch'] }
    }
    const method = methods[settings.upscaleMethod]
    if (method) args.push(...(oldVersion ? method.old : method.current))

    if (settings.windowType === 'fullscreen') args.push('-f')
    if (settings.windowType === 'borderless') args.push('-b')
  }

  if (settings.enableLimiter) {
    add('-r', settings.fpsLimiter)
    add('-o', settings.fpsLimiterNoFocus)
  }
  if (settings.enableForceGrabCursor) args.push('--force-grab-cursor')
  if (settings.enableHDR && !oldVersion) args.push('--hdr-enabled')
  if (settings.enableAdaptiveSync && !oldVersion) args.push('--adaptive-sync')
  return args
}

/** Null if the bottle of CrossOver is not configured properly */
async function getPrefixFolder(gameSettings: GameSettings) {
  if (!isMac || gameSettings.wineVersion.type !== 'crossover') {
    return gameSettings.winePrefix
  }
  try {
    // The verbose output has the path of the bottle
    const { stderr } = await runWineCommand({
      commandParts: [
        '--bottle',
        gameSettings.wineCrossoverBottle,
        '--verbose', // so it prints the WINEPREFIX env value
        'whoami' // using whoami because we have to call a command
      ],
      gameSettings,
      skipPrefixCheckIKnowWhatImDoing: true
    })
    // match the `WINEPREFIX = .....` line to extract the bottle folder
    return stderr.match(/WINEPREFIX = "(.*)"\n/)?.[1] ?? null
  } catch {
    return null
  }
}

export async function prepareWineLaunch(
  game: Game,
  logWriter: LogWriter
): Promise<{
  success: boolean
  failureReason?: string
  envVars?: Record<string, string>
}> {
  const gameInfo = game.getGameInfo()

  const gameSettings = await game.getSettings()

  if (!(await validWine(gameSettings.wineVersion))) {
    const defaultWine = GlobalConfig.get().getSettings().wineVersion
    // now check if the default wine is valid as well
    if (!(await validWine(defaultWine))) {
      return { success: false }
    }
  }

  // Verify that the CrossOver bottle exists
  if (isMac && gameSettings.wineVersion.type === 'crossover') {
    const bottleExists = existsSync(
      join(
        userHome,
        'Library/Application Support/CrossOver/Bottles',
        gameSettings.wineCrossoverBottle,
        'cxbottle.conf'
      )
    )
    if (!bottleExists) {
      showDialogBoxModalAuto({
        title: i18next.t('box.error.cx-bottle-not-found.title'),
        message: i18next.t('box.error.cx-bottle-not-found.message', {
          bottle_name: gameSettings.wineCrossoverBottle
        }),
        type: 'ERROR'
      })
      return {
        success: false,
        failureReason: `CrossOver bottle "${gameSettings.wineCrossoverBottle}" does not exist`
      }
    }
  }

  logWriter.logInfo(
    Winetricks.listInstalled(game).then((installedPackages) => {
      const packagesString = installedPackages.join(', ')
      return `Winetricks packages: ${packagesString}\n\n`
    })
  )

  // We only want to log this for legendary on Linux
  // On windows, the overlay is installed globally
  // On mac, the overlay doesn't work
  if (gameInfo.runner === 'legendary' && isLinux) {
    await followMovedOverlay(gameInfo.app_name)
    const checkEOSOverlayStatusPromise = isEnabled(gameInfo.app_name)

    // The first time a game runs, the overlay is not enabled yet at this point
    void logWriter.logInfo(
      checkEOSOverlayStatusPromise.then(
        (enabled) => `EOS Overlay: ${enabled ? 'Enabled' : 'Not enabled'}`
      )
    )
  }

  if (gameSettings.offlineMode && !gameInfo.canRunOffline) {
    void logWriter.logWarning(
      "Warning: 'offlineMode' is turned on but the game does not support offline mode. Disable 'offlineMode' in the game's settings."
    )
  }

  await verifyWinePrefix(gameSettings)
  const experimentalFeatures =
    GlobalConfig.get().getSettings().experimentalFeatures

  const prefixFolder = await getPrefixFolder(gameSettings)
  if (prefixFolder && isNewInPrefix(prefixFolder, gameInfo)) {
    logInfo(
      ['Created/Updated Wineprefix at', gameSettings.winePrefix],
      LogPrefix.Backend
    )
    if (gameInfo.runner === 'gog') {
      await gogSetup(gameInfo.app_name)
      sendGameStatusUpdate({
        appName: gameInfo.app_name,
        runner: 'gog',
        status: 'launching'
      })
    }
    if (gameInfo.runner === 'nile') {
      await nileSetup(gameInfo.app_name)
    }
    if (gameInfo.runner === 'legendary') {
      await legendarySetup(gameInfo.app_name, logWriter)
    }

    await installFixes(gameInfo.app_name, gameInfo.runner)
  }

  try {
    if (
      gameInfo.runner === 'gog' &&
      experimentalFeatures?.cometSupport !== false
    ) {
      const galaxyCommWinePath =
        'C:\\ProgramData\\GOG.com\\Galaxy\\redists\\GalaxyCommunication.exe'
      const communicationDest = await getWinePath({
        path: galaxyCommWinePath,
        gameSettings,
        variant: 'unix'
      })

      if (!existsSync(communicationDest)) {
        mkdirSync(dirname(communicationDest), { recursive: true })
        copyFileSync(galaxyCommunicationExePath, communicationDest)
        await runWineCommand({
          commandParts: [
            'sc',
            'create',
            'GalaxyCommunication',
            `binpath=${galaxyCommWinePath}`
          ],
          gameSettings,
          protonVerb: 'run'
        })
      }
      await runWineCommand({
        commandParts: [
          'reg',
          'add',
          'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\GalaxyClient\\paths',
          '/v',
          'client',
          '/t',
          'REG_SZ',
          '/d',
          'C:\\Program Files\\GOG Galaxy',
          '/f'
        ],
        gameSettings,
        protonVerb: 'run'
      })
    }
  } catch (err) {
    logError([
      'Failed to install GalaxyCommunication dummy into the prefix:',
      err
    ])
  }

  // If DXVK/VKD3D installation is enabled, install it
  if (gameSettings.wineVersion.type === 'wine') {
    if (gameSettings.autoInstallDxvk) {
      await DXVK.installRemove(gameSettings, 'dxvk', 'backup')
    }
    if (isLinux && gameSettings.autoInstallDxvkNvapi) {
      await DXVK.installRemove(gameSettings, 'dxvk-nvapi', 'backup')
    }
    if (isLinux && gameSettings.autoInstallVkd3d) {
      await DXVK.installRemove(gameSettings, 'vkd3d', 'backup')
    }
  }

  for (const [enabled, runtime] of [
    [gameSettings.eacRuntime, 'eac_runtime'],
    [gameSettings.battlEyeRuntime, 'battleye_runtime']
  ] as const) {
    if (enabled && isOnline() && !(await isInstalled(runtime))) {
      await download(runtime)
    }
  }

  const envVars = setupWineEnvVars(gameSettings, gameInfo.folder_name)

  return { success: true, envVars: envVars }
}

/** Remembers the games which were set up in a prefix */
function isNewInPrefix(folder: string, { app_name }: GameInfo) {
  const listPath = join(folder, 'installed_games')
  mkdirSync(folder, { recursive: true })
  const installedGames: string[] = existsSync(listPath)
    ? JSON.parse(readFileSync(listPath, 'utf-8'))
    : []
  if (installedGames.includes(app_name)) return false
  writeFileSync(listPath, JSON.stringify([...installedGames, app_name]))
  return true
}

async function installFixes(appName: string, runner: Runner) {
  const knownFixes = getKnownFixesFor(appName, runner)

  if (!knownFixes) return

  if (knownFixes.winetricks) {
    sendGameStatusUpdate({
      appName,
      runner: runner,
      status: 'winetricks'
    })

    for (const winetricksPackage of knownFixes.winetricks) {
      await Winetricks.install(runner, appName, winetricksPackage)
    }
  }

  if (knownFixes.runInPrefix) {
    const gameInfo = getGame(appName, runner).getGameInfo()

    sendGameStatusUpdate({
      appName,
      runner: runner,
      status: 'redist',
      context: 'FIXES'
    })

    for (const filePath of knownFixes.runInPrefix) {
      const fullPath = join(gameInfo.install.install_path!, filePath)
      await runWineCommandOnGame(runner, appName, {
        commandParts: [fullPath],
        wait: true,
        protonVerb: 'run'
      })
    }
  }
}

export function getKnownFixesEnvVariables(appName: string, runner: Runner) {
  const knownFixes = getKnownFixesFor(appName, runner)

  return knownFixes?.envVariables || {}
}

/** umu downloads the Steam Runtime into these */
const umuFolders = portableRoot && {
  UMU_FOLDERS_PATH: toolsPath,
  XDG_CACHE_HOME: toolsCachePath
}

/**
 * Maps general settings to environment variables
 * @param gameSettings The GameSettings to get the environment variables for
 * @returns A big string of environment variables, structured key=value
 */
export function setupEnvVars(gameSettings: GameSettings, installPath?: string) {
  const ret: Record<string, string> = {}
  if (gameSettings.nvidiaPrime) {
    ret.DRI_PRIME = '1'
    ret.__NV_PRIME_RENDER_OFFLOAD = '1'
    ret.__GLX_VENDOR_LIBRARY_NAME = 'nvidia'
  }

  if (isMac && gameSettings.showFps) {
    ret.MTL_HUD_ENABLED = '1'
  }

  if (isLinux && installPath) {
    // Used by steam runtime to mount the game directory to the container
    ret.STEAM_COMPAT_INSTALL_PATH = installPath
  }

  if (isLinux && gameSettings.steamRuntime) {
    // Umu uses "PROTONPATH" to dictate the runtime to use
    ret.PROTONPATH = gameSettings.steamRuntime
    Object.assign(ret, umuFolders)
  }

  gameSettings.enviromentOptions?.forEach(({ key, value }) => {
    ret[key] = removeQuoteIfNecessary(value)
  })

  // setup LD_PRELOAD if not defined
  // fixes the std::log_error for Fall Guys
  // thanks to https://github.com/Diyou
  if (!process.env.LD_PRELOAD && !ret.LD_PRELOAD) {
    ret.LD_PRELOAD = ''
  }

  return ret
}

// Values of HEROIC_APP_SOURCE and STORE
const WRAPPER_SOURCES: Partial<Record<Runner, [string, string?]>> = {
  gog: ['gog', 'gog'],
  legendary: ['epic', 'egs'],
  nile: ['amazon', 'amazon'],
  sideload: ['sideload'],
  itchio: ['itchio'],
  zoom: ['zoom', 'zoomplatform'],
  'humble-bundle': ['humble-bundle']
}

/**
 * Maps launcher info to environment variables for consumption by wrappers
 * @param wrapperEnv The info to be added into the environment variables
 * @returns Environment variables
 */
export function setupWrapperEnvVars({
  appName,
  appRunner
}: {
  appName: string
  appRunner: Runner
}) {
  const ret: Record<string, string> = {
    HEROIC_APP_NAME: appName,
    HEROIC_APP_RUNNER: appRunner,
    GAMEID: 'umu-0'
  }
  const [source, store] = WRAPPER_SOURCES[appRunner] ?? []
  if (source) ret.HEROIC_APP_SOURCE = source
  if (store) ret.STORE = store
  return ret
}

/**
 * Maps Wine-related settings to environment variables
 * @param gameSettings The GameSettings to get the environment variables for
 * @param gameId If Proton and the Steam Runtime are used, the SteamGameId variable will be set to `heroic-gameId` if it's unset
 * @returns A Record that can be passed to execAsync/spawn
 */
export function setupWineEnvVars(gameSettings: GameSettings, gameId = '0') {
  const { wineVersion, winePrefix, wineCrossoverBottle } = gameSettings

  const ret: Record<string, string> = {}

  // Add WINEPREFIX / STEAM_COMPAT_DATA_PATH / CX_BOTTLE
  const steamInstallPath = join(flatpakHome, '.steam', 'steam')
  switch (wineVersion.type) {
    case 'wine': {
      ret.WINEPREFIX = winePrefix

      // Disable Winemenubuilder to not mess with file associations
      const wmbDisableString = 'winemenubuilder.exe=d'
      // If the user already set WINEDLLOVERRIDES, append to the end. A partial
      // config (a preset that was just created, for example) may not carry the
      // list at all, and that used to crash before the prefix existed.
      const dllOverridesVar = (gameSettings.enviromentOptions ?? []).find(
        ({ key }) => key.toLowerCase() === 'winedlloverrides'
      )
      if (dllOverridesVar) {
        ret[dllOverridesVar.key] =
          dllOverridesVar.value + ';' + wmbDisableString
      } else {
        ret.WINEDLLOVERRIDES = wmbDisableString
      }

      break
    }
    case 'proton':
      ret.STEAM_COMPAT_CLIENT_INSTALL_PATH = steamInstallPath
      ret.WINEPREFIX = winePrefix
      ret.STEAM_COMPAT_DATA_PATH = winePrefix
      ret.PROTONPATH = dirname(gameSettings.wineVersion.bin)
      Object.assign(ret, umuFolders)
      break
    case 'crossover':
      ret.CX_BOTTLE = wineCrossoverBottle
      break
    case 'toolkit':
      ret.WINEPREFIX = winePrefix
      break
  }

  if (gameSettings.showFps) {
    if (isMac) ret.MTL_HUD_ENABLED = '1'
    else ret.DXVK_HUD = 'fps'
  }
  if (gameSettings.enableDXVKFpsLimit) {
    ret.DXVK_FRAME_RATE = gameSettings.DXVKFpsCap
  }
  if (gameSettings.enableFSR) {
    ret.WINE_FULLSCREEN_FSR = '1'
    ret.WINE_FULLSCREEN_FSR_STRENGTH =
      gameSettings.maxSharpness?.toString() || '2'
  } else {
    ret.WINE_FULLSCREEN_FSR = '0'
  }
  if (gameSettings.enableEsync && wineVersion.type !== 'proton') {
    ret.WINEESYNC = '1'
  }
  if (!gameSettings.enableEsync && wineVersion.type === 'proton') {
    ret.PROTON_NO_ESYNC = '1'
  }
  if (
    isMac &&
    (gameSettings.enableMsync || wineVersion.name.endsWith('-DXMT'))
  ) {
    ret.WINEMSYNC = '1'
    // This is to solve a problem with d3dmetal
    if (wineVersion.type === 'toolkit') {
      ret.WINEESYNC = '1'
    }
  }
  if (isLinux && gameSettings.enableFsync && wineVersion.type !== 'proton') {
    ret.WINEFSYNC = '1'
  }
  if (isLinux && !gameSettings.enableFsync && wineVersion.type === 'proton') {
    ret.PROTON_NO_FSYNC = '1'
  }
  if (isLinux && gameSettings.disableNTSync && wineVersion.type === 'proton') {
    if (/cachyos/i.test(wineVersion.name)) {
      ret.PROTON_USE_NTSYNC = '0'
    } else {
      ret.PROTON_NO_NTSYNC = '1'
    }
  }
  if (isLinux && gameSettings.enableWineWayland) {
    if (wineVersion.type === 'proton') {
      ret.PROTON_ENABLE_WAYLAND = '1'
    } else {
      ret.DISPLAY = ''
    }
  }
  if (isLinux) {
    const hdrMode =
      gameSettings.hdrMode ??
      (gameSettings.enableHDR === true
        ? 'force'
        : gameSettings.enableHDR === false
          ? 'off'
          : 'auto')
    if (hdrMode === 'off') {
      ret.DXVK_HDR = '0'
      ret.DXVK_NO_HDR = '1'
    } else if (hdrMode === 'force') {
      if (wineVersion.type === 'proton') {
        ret.PROTON_FORCE_HDR = '1'
        // Legacy alias used by older GE-Proton/Proton-CachyOS builds.
        ret.PROTON_ENABLE_HDR = '1'
      }
      ret.DXVK_HDR = '1'
    }
  }
  if (isLinux && gameSettings.enableWoW64) {
    if (wineVersion.type === 'proton') {
      ret.PROTON_USE_WOW64 = '1'
    } else {
      ret.WINEARCH = 'wow64'
    }
  }
  if (wineVersion.type === 'proton') {
    const nvapiMode = gameSettings.nvapiMode ?? 'auto'
    if (nvapiMode === 'off') {
      ret.PROTON_DISABLE_NVAPI = '1'
    } else {
      if (nvapiMode === 'force') {
        ret.PROTON_FORCE_NVAPI = '1'
      }
      if (gameSettings.autoInstallDxvkNvapi) {
        // Legacy aliases still needed by Proton < 9 and non-NVIDIA drivers.
        ret.PROTON_ENABLE_NVAPI = '1'
        ret.DXVK_NVAPI_ALLOW_OTHER_DRIVERS = '1'
      }
    }
    if (gameSettings.fsr4Upgrade) {
      ret.PROTON_FSR4_UPGRADE = '1'
    }
    if (gameSettings.dlssUpgrade) {
      ret.PROTON_DLSS_UPGRADE = '1'
      ret.PROTON_STREAMLINE_UPGRADE = '1'
    }
    if (gameSettings.useOptiScaler) {
      ret.PROTON_USE_OPTISCALER = '1'
    }
  }
  if (
    isLinux &&
    gameSettings.autoInstallDxvkNvapi &&
    wineVersion.type === 'wine'
  ) {
    ret.DXVK_ENABLE_NVAPI = '1'
    ret.DXVK_NVAPI_ALLOW_OTHER_DRIVERS = '1'
  }
  if (isLinux && gameSettings.eacRuntime) {
    ret.PROTON_EAC_RUNTIME = join(runtimePath, 'eac_runtime')
  }
  if (isLinux && gameSettings.battlEyeRuntime) {
    ret.PROTON_BATTLEYE_RUNTIME = join(runtimePath, 'battleye_runtime')
  }
  if (wineVersion.type === 'proton') {
    // If we don't set this, GE-Proton tries to guess the AppID from the prefix path, which doesn't work in our case
    ret.STEAM_COMPAT_APP_ID = process.env.STEAM_COMPAT_APP_ID || '0'
    ret.SteamAppId = process.env.SteamAppId || ret.STEAM_COMPAT_APP_ID
    // This sets the name of the log file given when setting PROTON_LOG=1
    ret.SteamGameId = process.env.SteamGameId || `heroic-${gameId}`
    ret.PROTON_LOG_DIR = flatpakHome
    if (gameSettings.disableProtonFixes) {
      ret.PROTONFIXES_DISABLE = '1'
    }
    // add back default wine/dxvk debug logging
    if (gameSettings?.verboseLogs) {
      const envOptions = gameSettings.enviromentOptions ?? []
      if (!envOptions.find((env) => env.key === 'WINEDEBUG'))
        ret.WINEDEBUG = '+fixme'
      if (!envOptions.find((env) => env.key === 'DXVK_LOG_LEVEL'))
        ret.DXVK_LOG_LEVEL = 'info'
      if (!envOptions.find((env) => env.key === 'VKD3D_DEBUG'))
        ret.VKD3D_DEBUG = 'fixme'
    }
  }
  if (!gameSettings.preferSystemLibs && wineVersion.type === 'wine') {
    // https://github.com/ValveSoftware/Proton/blob/4221d9ef07cc38209ff93dbbbca9473581a38255/proton#L1091-L1093
    if (!process.env.ORIG_LD_LIBRARY_PATH) {
      ret.ORIG_LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH ?? ''
    }

    const { lib32, lib } = wineVersion
    if (lib32 && lib) {
      // append wine libs at the beginning
      ret.LD_LIBRARY_PATH = [lib, lib32, process.env.LD_LIBRARY_PATH]
        .filter(Boolean)
        .join(':')

      // https://github.com/ValveSoftware/Proton/blob/4221d9ef07cc38209ff93dbbbca9473581a38255/proton#L1099
      // NOTE: Proton does not make sure that these folders exist first, I believe we should :^)
      const gstp_path_lib64 = join(lib, 'gstreamer-1.0')
      const gstp_path_lib32 = join(lib32, 'gstreamer-1.0')
      if (existsSync(gstp_path_lib64) && existsSync(gstp_path_lib32)) {
        ret.GST_PLUGIN_SYSTEM_PATH_1_0 = gstp_path_lib64 + ':' + gstp_path_lib32
      }

      // https://github.com/ValveSoftware/Proton/blob/4221d9ef07cc38209ff93dbbbca9473581a38255/proton#L1097
      const winedll_path_lib64 = join(lib, 'wine')
      const winedll_path_lib32 = join(lib32, 'wine')
      if (existsSync(winedll_path_lib64) && existsSync(winedll_path_lib32)) {
        ret.WINEDLLPATH = winedll_path_lib64 + ':' + winedll_path_lib32
      }
    } else {
      logError(
        [
          `Couldn't find all library folders of ${wineVersion.name}!`,
          `Missing ${lib32} and/or ${lib}!`,
          `Falling back to system libraries!`
        ].join('\n')
      )
    }
  }
  if (
    gameSettings.advertiseAvxForRosetta &&
    isMac &&
    wineVersion.type === 'toolkit'
  ) {
    ret.ROSETTA_ADVERTISE_AVX = '1'
  }
  // Workaround for Steam Input virtual gamepad not working for games launched through HGL from Steam
  // using deprecated WineGE/ProtonGE releases (<= 8.x) following SDL behavior change on version >= 2.30
  // (included with flatpak Freedesktop runtime 24.08 or newer)
  // https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/issues/4708
  // https://github.com/libsdl-org/SDL/issues/14410
  // https://gitlab.com/freedesktop-sdk/freedesktop-sdk/-/issues/1818
  if (
    isLinux &&
    /(GE|Wine|Proton)-(Proton[7-8]|[4-7].*-GE|GE-4.[0-9]*)/.test(
      wineVersion.name
    )
  ) {
    ret.SteamVirtualGamepadInfo = ''
    logWarning(
      `Deprecated Wine-GE/Proton-GE release (<= 8.x) detected. Applying workaround for Steam Input virtual gamepad detection.`
    )
  }
  return ret
}

// Zero's own prefix and identity
const PROTON_LAUNCH_KEYS = [
  'STEAM_COMPAT_CLIENT_INSTALL_PATH',
  'WINEPREFIX',
  'STEAM_COMPAT_DATA_PATH',
  'PROTONPATH',
  'UMU_FOLDERS_PATH',
  'XDG_CACHE_HOME',
  'STEAM_COMPAT_APP_ID',
  'SteamAppId',
  'SteamGameId',
  'PROTON_LOG_DIR',
  'PROTON_EAC_RUNTIME',
  'PROTON_BATTLEYE_RUNTIME'
]

/** Proton tweaks for an external launcher. */
export function setupProtonSettingsEnvVars(
  gameSettings: GameSettings
): Record<string, string> {
  const { wineVersion } = gameSettings
  const proton: WineInstallation =
    wineVersion?.type === 'proton'
      ? wineVersion
      : { bin: '', name: '', type: 'proton' }
  const env = setupWineEnvVars({ ...gameSettings, wineVersion: proton })
  for (const key of PROTON_LAUNCH_KEYS) delete env[key]
  return env
}

export function setupWrappers(
  gameSettings: GameSettings,
  mangoHudCommand?: string[],
  gameModeBin?: string,
  gameScopeCommand?: string[],
  steamRuntime?: string[]
): Array<string> {
  const ownWrappers = (gameSettings.wrapperOptions ?? []).flatMap(
    ({ exe, args }) => [exe, ...shlex.split(args ?? '')]
  )
  return [
    // let gamescope be first wrapper always
    ...(gameScopeCommand ?? []),
    ...ownWrappers,
    // Gamescope shows it itself
    ...(gameScopeCommand?.length === 0 ? (mangoHudCommand ?? []) : []),
    gameModeBin ?? '',
    ...(steamRuntime ?? [])
  ].filter(Boolean)
}

/**
 * Checks if the game's selected Wine version exists
 * @param wineVersion an object of type WineInstallation with binary path and name to check
 * @returns true if the wine version exists, false if it doesn't
 */
export async function validWine(
  wineVersion: WineInstallation
): Promise<boolean> {
  if (!wineVersion) {
    return false
  }

  logInfo(
    `Checking if wine version exists: ${wineVersion.name}`,
    LogPrefix.Backend
  )

  // verify if necessary binaries exist
  const { bin, wineserver, type } = wineVersion
  const necessary = type === 'wine' ? [bin, wineserver] : [bin]

  if (isMac && type === 'toolkit' && (isIntelMac || !isMacSonomaOrHigher())) {
    return false
  }

  return necessary.every((binary) => existsSync(binary as string))
}

/** Makes sure Wine and the prefix of a game are ready for its setup */
export async function prepareWineSetup(
  gameInfo: GameInfo,
  settings: GameSettings
): Promise<boolean> {
  const logWriter = getRunnerLogWriter(gameInfo.runner)
  if (!(await checkWineBeforeLaunch(gameInfo, settings, logWriter))) {
    logError(
      `Was not possible to run setup using ${settings.wineVersion.name}`,
      LogPrefix.Backend
    )
    return false
  }
  await verifyWinePrefix(settings)
  return true
}

/**
 * Verifies that a Wineprefix exists by running 'wineboot --init'
 * @param gameSettings The settings of the game to verify the Wineprefix of
 * @returns stderr & stdout of 'wineboot --init'
 */
export async function verifyWinePrefix(
  settings: GameSettings
): Promise<{ res: ExecResult }> {
  const { winePrefix = sharedWinePrefix, wineVersion } = settings

  if (!(await validWine(wineVersion)) || wineVersion.type === 'crossover') {
    return { res: { stdout: '', stderr: '' } }
  }

  if (!existsSync(winePrefix) && !(await isUmuSupported(settings))) {
    mkdirSync(winePrefix, { recursive: true })
  }

  // If the registry isn't available yet, things like DXVK installers might fail. So we have to wait on wineboot then
  const systemRegPath =
    wineVersion.type === 'proton'
      ? join(winePrefix, 'pfx', 'system.reg')
      : join(winePrefix, 'system.reg')
  const haveToWait = !existsSync(systemRegPath)

  try {
    const res = await runWineCommand({
      commandParts: (await isUmuSupported(settings))
        ? ['createprefix']
        : ['wineboot', '--init'],
      wait: haveToWait,
      gameSettings: settings,
      protonVerb: 'run',
      skipPrefixCheckIKnowWhatImDoing: true
    })
    return { res }
  } catch (error) {
    logError(['Unable to create Wineprefix: ', error], LogPrefix.Backend)
    throw error
  }
}

export function launchCleanup(rpcClient?: RpcClient) {
  if (rpcClient) {
    rpcClient.destroy()
    logInfo('Stopped Discord Rich Presence', LogPrefix.Backend)
  }
}

export async function runWineCommand({
  gameSettings,
  commandParts,
  wait,
  protonVerb = 'run',
  installFolderName,
  gameInstallPath,
  options,
  startFolder,
  skipPrefixCheckIKnowWhatImDoing = false,
  ignoreLogging = false
}: WineCommandArgs): Promise<{
  stderr: string
  stdout: string
  code?: number
}> {
  const settings = gameSettings ?? GlobalConfig.get().getSettings()
  const { wineVersion, winePrefix } = settings

  if (!skipPrefixCheckIKnowWhatImDoing && wineVersion.type !== 'crossover') {
    let requiredPrefixFiles = [
      'dosdevices',
      'drive_c',
      'system.reg',
      'user.reg',
      'userdef.reg'
    ]
    if (wineVersion.type === 'proton') {
      requiredPrefixFiles = [
        'pfx.lock',
        'tracked_files',
        'version',
        'config_info',
        ...requiredPrefixFiles.map((path) => join('pfx', path))
      ]
    }
    requiredPrefixFiles = requiredPrefixFiles.map((path) =>
      join(winePrefix, path)
    )
    requiredPrefixFiles.push(winePrefix)

    if (!requiredPrefixFiles.every((path) => existsSync(path))) {
      logWarning(
        'Required prefix files are missing, running `verifyWinePrefix` to create prefix',
        LogPrefix.Backend
      )
      mkdirSync(winePrefix, { recursive: true })
      await verifyWinePrefix(settings)
    }
  }

  if (!(await validWine(wineVersion))) {
    return { stdout: '', stderr: 'Invalid wine' }
  }

  const env_vars: Record<string, string> = {
    ...process.env,
    ...options?.env,
    ...setupEnvVars(settings, gameInstallPath),
    ...setupWineEnvVars(settings, installFolderName),
    PROTON_VERB: protonVerb
  }

  // UMU uses GAMEID to pick Proton fixes and store metadata. Sideloaded apps
  // (and installers) have no store-provided id, so allow overriding it.
  if (settings.umuGameId?.trim()) {
    env_vars.GAMEID = settings.umuGameId.trim()
  }

  if (ignoreLogging) {
    delete env_vars['PROTON_LOG']
  }

  const wineBin = unquotePath(wineVersion.bin)
  const umuSupported = await isUmuSupported(settings)
  const runnerBin = umuSupported ? await getUmuPath() : wineBin

  if (wineVersion.type === 'proton' && !umuSupported) {
    commandParts.unshift(protonVerb)
  }

  logDebug(['Running Wine command:', commandParts.join(' ')], LogPrefix.Backend)

  return new Promise<{ stderr: string; stdout: string }>((res) => {
    const wrappers = options?.wrappers || []
    let bin = runnerBin

    if (wrappers.length) {
      bin = wrappers.shift()!
      commandParts.unshift(...wrappers, runnerBin)
    }

    const child = spawn(bin, commandParts, {
      env: env_vars,
      cwd: startFolder
    })
    child.stdout.setEncoding('utf-8')
    child.stderr.setEncoding('utf-8')

    options?.logWriters?.forEach((writer) =>
      writer.writeString(
        `Wine Command: ${bin} ${commandParts.join(' ')}\n\nGame Log:\n`
      )
    )

    const stdout = memoryLog()
    const stderr = memoryLog()

    const collect =
      (stream: 'stdout' | 'stderr', log: ReturnType<typeof memoryLog>) =>
      (data: string) => {
        options?.logWriters?.forEach((writer) => writer.writeString(data))
        options?.onOutput?.(data, child, stream)
        log.push(data)
      }
    child.stdout.on('data', collect('stdout', stdout))
    child.stderr.on('data', collect('stderr', stderr))

    child.on('close', async (code) => {
      const response = {
        stderr: stderr.join(''),
        stdout: stdout.join(''),
        code
      }

      if (wait && wineVersion.wineserver) {
        await new Promise<void>((res_wait) => {
          const wait_child = spawn(wineVersion.wineserver!, ['--wait'], {
            env: env_vars,
            cwd: startFolder
          })

          wait_child.on('close', () => res_wait())
          wait_child.on('error', () => res_wait())
        })
      }

      res(response)
    })

    child.on('error', (error) => {
      logError(['Could not start', bin, error], LogPrefix.Backend)
      // It may never close, and nobody should wait for that
      res({ stdout: '', stderr: `${error}` })
    })
  })
}

interface RunnerProps {
  name: Runner
  logPrefix: LogPrefix
  bin: string
  dir?: string
}

const commandsRunning: Record<string, Promise<ExecResult>> = {}

let hasPowerShell: boolean | undefined

function appNameFromCommandParts(commandParts: string[], runner: Runner) {
  const after = (commands: string[], distance = 1) => {
    const index = commandParts.findIndex((part) => commands.includes(part))
    return index < 0 ? undefined : commandParts[index + distance]
  }

  switch (runner) {
    case 'gog':
      // Between `launch` and the app name there's another element
      return (
        after(['launch'], 2) ?? after(['download', 'repair', 'update']) ?? ''
      )
    case 'legendary':
      return after(['launch', 'install', 'repair', 'update']) ?? ''
    case 'nile':
      // The last part is the app name
      return after(['launch', 'install', 'update', 'verify'])
        ? commandParts.at(-1)!
        : ''
    default:
      return ''
  }
}

export function buildPowerShellCommand(
  commandParts: string[],
  fullRunnerPath: string
): string[] {
  const isShortcut = fullRunnerPath.toLowerCase().endsWith('.lnk')
  const file = isShortcut ? 'cmd.exe' : `"${fullRunnerPath}"`
  const args = isShortcut
    ? [`/c ""${fullRunnerPath}""`]
    : commandParts.map(quoteWindowsArg)
  let script =
    `$process = Start-Process ${quotePowerShell(file)} ` +
    '-Wait -NoNewWindow -PassThru'
  if (args.length)
    script += ` -ArgumentList ${args.map(quotePowerShell).join(',')}`
  script += '; if ($null -eq $process) { exit 1 }; exit $process.ExitCode'
  return ['-NoProfile', '-Command', script]
}

// What can be ended when Zero quits: a started game keeps running, and Steam's
// commands belong to its daemon
const endedOnExit = new Set<AbortController>()

export function endStoreCommands() {
  for (const controller of endedOnExit) controller.abort()
}

export async function callRunner(
  commandParts: string[],
  runner: RunnerProps,
  options: CallRunnerOptions
): Promise<ExecResult> {
  const appName = appNameFromCommandParts(commandParts, runner.name)

  // Automatically add the relevant LogWriter for the runner
  options.logWriters ??= []
  options.logWriters.push(getRunnerLogWriter(runner.name))

  // Necessary to get rid of possible undefined or null entries, else
  // TypeError is triggered
  commandParts = commandParts.filter(Boolean)

  const isLaunch = commandParts.includes('launch')

  let bin = runner.bin
  let fullRunnerPath = runner.dir ? join(runner.dir, bin) : bin

  if (options.wrappers?.length) {
    // The first one is started, and starts everything after it
    commandParts.unshift(...options.wrappers.slice(1), fullRunnerPath)
    bin = fullRunnerPath = options.wrappers[0]
  } else if (!isWindows && !isAbsolute(bin) && runner.dir) {
    // macOS/Linux: `spawn`ing an executable in the current working directory
    // requires a "./"
    bin = './' + bin
  }

  // Build the redacted command before any PowerShell rewriting: the
  // sensitive flags are part of the original arguments, not the wrapper.
  const safeCommand = getRunnerCallWithoutCredentials(
    [...commandParts],
    options?.env,
    fullRunnerPath
  )

  // Only the full path is found when the command runs in another folder
  if (isWindows) bin = fullRunnerPath

  // Windows can't start scripts and shortcuts as a program. This waits for
  // everything they start.
  if (isWindows && /\.(bat|cmd|lnk)$/i.test(fullRunnerPath)) {
    hasPowerShell ??= !!(await searchForExecutableOnPath('powershell'))
    if (hasPowerShell) {
      commandParts = buildPowerShellCommand(commandParts, fullRunnerPath)
      bin = 'powershell'
    }
  }

  const prefix = `${options.logMessagePrefix ?? 'Running command'}:`
  logInfo([prefix, safeCommand], runner.logPrefix)

  for (const writer of options.logWriters) {
    await writer.logInfo(`${prefix} ${safeCommand} \n\n`)
    if (appName) await writer.logInfo('Game Output:')
  }

  // check if the same command is currently running
  // if so, return the same promise instead of running it again
  const key = [runner.name, commandParts].join(' ')
  if (key in commandsRunning) return commandsRunning[key]

  const abortId = options?.abortId || appName || Math.random().toString()
  const abortController = createAbortController(abortId)
  if (!isLaunch && runner.name !== 'steam') endedOnExit.add(abortController)

  const { programs } = options
  const since = new Date()
  // Not there when Zero runs from its source
  const hasHelper = isWindows && !!programs && existsSync(windowsHelper)
  if (hasHelper) {
    commandParts = [bin, ...commandParts]
    bin = windowsHelper
  }
  let promise = new Promise<ExecResult>((res, rej) => {
    // Ending only the process itself would leave the game or download it
    // started running. Registered before `spawn` adds its own listener, as the
    // children can't be found anymore once it is gone. Steam's commands may
    // start the shared daemon, which has to stay.
    if (isWindows && runner.name !== 'steam') {
      abortController.signal.addEventListener('abort', () => {
        if (!child.pid) return
        spawnSync('taskkill', ['/F', '/T', '/PID', `${child.pid}`])
      })
    }

    const child = spawn(bin, commandParts, {
      cwd: options?.cwd || runner.dir,
      env: {
        ...process.env,
        // legendary and gogdl unpack a part of themselves into this folder
        ...(!isWindows && portableRoot && { XDG_CACHE_HOME: toolsCachePath }),
        ...options?.env,
        ...(hasHelper && helperEnvironment('run', programs, since))
      },
      signal: abortController.signal
    })

    // JSON results must stay complete
    const stdout = memoryLog(options?.fullOutput ? Infinity : undefined)
    const stderr = memoryLog()

    const collect =
      (stream: 'stdout' | 'stderr', log: ReturnType<typeof memoryLog>) =>
      (data: string) => {
        const stringToLog = options.logSanitizer?.(data) ?? data
        options.logWriters?.forEach((writer) => writer.writeString(stringToLog))
        options.onOutput?.(data, child, stream)
        log.push(options.fullOutput && stream === 'stdout' ? data : data.trim())
      }
    child.stdout.setEncoding('utf-8')
    child.stderr.setEncoding('utf-8')
    child.stdout.on('data', collect('stdout', stdout))
    child.stderr.on('data', collect('stderr', stderr))

    const closed = new Promise((resolve) => child.on('close', resolve))
    child.on('exit', async (code, signal) => {
      if (programs) {
        const stop = abortController.signal
        // On Windows it only ends once the game is over
        if (!isWindows) await waitForEnd(programs, since, stop)
        // Something that is not part of the game can keep its output open
        await Promise.race([closed, sleep(1000)])
        child.stdout.removeAllListeners('data').resume()
        child.stderr.removeAllListeners('data').resume()
      } else {
        await closed
      }

      if (abortController.signal.aborted) {
        rej(new Error('Aborted'))
        return
      }

      errorHandler(
        // Full stdout is data only
        options?.fullOutput
          ? stderr.join()
          : `${stdout.join().concat(stderr.join())}`,
        appName,
        runner.name
      )

      if (signal && !child.killed) {
        rej(new Error(`Process terminated with signal ${signal}`))
        return
      }

      res({
        stdout: stdout.join(),
        stderr: stderr.join('\n'),
        fullCommand: safeCommand,
        exitCode: code ?? undefined
      })
    })

    child.on('error', rej)
  })

  promise = promise
    .catch(async (error) => {
      if (abortController.signal.aborted) {
        logInfo(['Abort command', `"${safeCommand}"`], runner.logPrefix)
        if (programs) await endGame(programs, since)

        return {
          stdout: '',
          stderr: '',
          fullCommand: safeCommand,
          abort: true
        }
      }

      errorHandler(String(error?.message ?? error), appName, runner.name)

      logError(
        ['Error running', 'command', `"${safeCommand}":`, error],
        runner.logPrefix
      )

      return {
        stdout: '',
        stderr: `${error}`,
        fullCommand: safeCommand,
        error: String(error.message ?? error)
      }
    })
    .finally(() => {
      // remove from list when done
      delete commandsRunning[key]
      endedOnExit.delete(abortController)
      deleteAbortController(abortId)
    })

  // keep track of which commands are running
  commandsRunning[key] = promise

  return promise
}

/**
 * Generates a formatted, safe command that can be logged
 * @param command The runner command that's executed, e.g. install, list, etc.
 * Note that this will be modified, so pass a copy of your actual command parts
 * @param env Enviroment variables to use
 * @param runnerPath The full path to the runner executable
 * @returns
 */
export function getRunnerCallWithoutCredentials(
  command: string[] | LegendaryCommand,
  env: Record<string, string> | NodeJS.ProcessEnv = {},
  runnerPath: string
): string {
  if (!Array.isArray(command))
    command = libraryManagerMap['legendary'].commandToArgsArray(command)

  const modifiedCommand = [...command]
  // Redact sensitive arguments (Authorization Code for Legendary, token for
  // GOGDL, password (`-p`)/Steam Guard code for Aurelia)
  for (const sensitiveArg of [
    '--code',
    '--token',
    '--password',
    '-p',
    '--guard'
  ]) {
    const index = modifiedCommand.indexOf(sensitiveArg)
    if (index !== -1) modifiedCommand[index + 1] = '<redacted>'
  }

  // Only add variables if they aren't already defined in our own env
  const formattedEnvVars = Object.entries(env)
    .filter(
      ([key, value]) => !(key in process.env && value === process.env[key])
    )
    .map(([key, value]) => `${key}=${quoteIfNecessary(value ?? '')}`)

  return [
    ...formattedEnvVars,
    quoteIfNecessary(runnerPath),
    ...modifiedCommand.map(quoteIfNecessary)
  ].join(' ')
}

/**
 * Converts Unix paths to Windows ones or vice versa
 * @param path The Windows/Unix path you have
 * @param game Required for runWineCommand
 * @param variant The path variant (Windows/Unix) that you'd like to get (passed to `winepath` as -u/-w)
 * @returns The path returned by `winepath`
 */
export async function getWinePath({
  path,
  gameSettings,
  variant = 'unix'
}: {
  path: string
  gameSettings: GameSettings
  variant?: 'win' | 'unix'
}): Promise<string> {
  logDebug(`Getting wine path for ${path}.`, LogPrefix.Backend)
  // TODO: Proton has a special verb for getting Unix paths, and another one for Windows ones. Use those instead
  //       Note that this would involve running `proton runinprefix cmd /c echo path` first to expand env vars
  //       https://github.com/ValveSoftware/Proton/blob/4221d9ef07cc38209ff93dbbbca9473581a38255/proton#L1526-L1533
  const { stdout, stderr } = await runWineCommand({
    gameSettings,
    commandParts: [
      'cmd',
      '/c',
      'winepath',
      variant === 'unix' ? '-u' : '-w',
      path
    ],
    wait: false,
    protonVerb: 'runinprefix',
    ignoreLogging: true
  })

  const result = extractWinePath(stdout, variant)

  if (!result) {
    logError(
      `Couldn't get wine path for ${path}.\n${stderr}`,
      LogPrefix.Backend
    )
    return ''
  }

  return result
}

/* Execute script before launch/after exit, wait until the script
 * exits to continue
 *
 * The script can start sub-processes with `bash another-command &`
 * if `another-command` should run asynchronously
 *
 * For example:
 *
 * ```
 * #!/bin/bash
 *
 * echo "this runs before/after the game"
 * bash ./another.bash & # this is launched before/after the game but is not waited
 * echo "this also runs before/after the game too" > someoutput.txt
 * ```
 *
 * Notes:
 * - Output and logs are printed in the game's log
 * - Make sure the script is executable
 * - Make sure any async process is not stuck running in the background forever,
 *   use the after script to kill any running process if that's the case
 */
async function runLaunchScript(
  gameInfo: GameInfo,
  gameSettings: GameSettings,
  scriptStage: 'before' | 'after',
  logWriter: LogWriter
): Promise<void> {
  const scriptPath = gameSettings[`${scriptStage}LaunchScriptPath`]
  if (!scriptPath) return

  await logWriter.writeString(
    `Running script ${scriptStage} ${gameInfo.title} (${scriptPath})\n`
  )

  return new Promise((resolve, reject) => {
    const scriptEnv = {
      HEROIC_GAME_APP_NAME: gameInfo.app_name,
      HEROIC_GAME_EXEC: gameInfo.install.executable,
      HEROIC_GAME_PREFIX: gameSettings.winePrefix,
      HEROIC_GAME_RUNNER: gameInfo.runner,
      HEROIC_GAME_SCRIPT_STAGE: scriptStage,
      HEROIC_GAME_TITLE: gameInfo.title,
      HEROIC_GAME_SETTINGS: JSON.stringify(gameSettings),
      HEROIC_GAME_INFO: JSON.stringify(gameInfo),
      ...process.env
    }
    // Windows can only start batch files through its command prompt
    const isBatch = isWindows && /\.(bat|cmd)$/i.test(scriptPath)
    const child = spawn(isBatch ? `"${scriptPath}"` : scriptPath, {
      cwd: gameInfo.install.install_path,
      env: scriptEnv,
      shell: isBatch
    })
    child.stdout.setEncoding('utf-8')
    child.stderr.setEncoding('utf-8')

    // Always read, a script stops at some point when nobody takes its output
    const log = (data: string) => {
      if (gameSettings.verboseLogs) void logWriter.writeString(data)
    }
    child.stdout.on('data', log)
    child.stderr.on('data', log)

    child.on('error', (err) => {
      if (gameSettings.verboseLogs) void logWriter.logError(err)
      reject(err)
    })

    child.on('exit', () => resolve())
  })
}
