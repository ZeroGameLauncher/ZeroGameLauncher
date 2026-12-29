import { isMoved, portableRoot } from './constants/portable'
import { pagesSession } from './browser_data'
import './cli_version'
import { findMissingPaths } from './missing_paths'
import { initImagesCache, clearImagesCache } from './images_cache'
import { fetchLatestReleases } from './community_data'
import { getControllerBatteries } from './utils/controller_battery'
import {
  DiskSpaceData,
  GameStatus,
  MoveGameOutcome,
  Runner,
  ToolArgs,
  ValidGamepadAction,
  WineInstallation,
  canUpdateAndRepair
} from 'common/types'
import type { InstallResult, LibraryManager } from 'common/types/game_manager'
import path, { join, parse } from 'path'
import {
  BrowserWindow,
  Menu,
  app,
  dialog,
  powerSaveBlocker,
  screen,
  clipboard,
  protocol,
  session
} from 'electron'
import {
  addHandler,
  addListener,
  addOneTimeListener,
  sendFrontendMessage
} from 'backend/ipc'
import 'backend/discounts'
import { initFreeGames } from 'backend/discounts/free_games'
import { initUpdater } from 'backend/updater'
import { followMovedOverlay } from 'backend/storeManagers/legendary/eos_overlay'
import 'backend/importExport/ipc_handler'
import { cpus } from 'os'
import { existsSync, readdirSync, readFileSync } from 'graceful-fs'
import { readFile } from 'fs/promises'

import i18next from 'i18next'
import { DXVK, Winetricks } from './tools'
import {
  getGameSettings,
  saveGameSettings,
  setGameSetting
} from './game_config'
import { GlobalConfig } from './config'
import { LegendaryUser } from 'backend/storeManagers/legendary/user'
import { GOGUser } from './storeManagers/gog/user'
import gogPresence from './storeManagers/gog/presence'
import { NileUser } from './storeManagers/nile/user'
import {
  addGameToCatalog,
  forgetOwnedGames
} from './storeManagers/itchio/library'
import { ItchioUser } from './storeManagers/itchio/user'
import { ITCHIO_OAUTH_REDIRECT_URI } from 'common/types/itchio'
import { serializeInstallInfoError } from 'common/utils'
import { ZoomUser } from './storeManagers/zoom/user'
import { HumbleBundleUser } from './storeManagers/humble_bundle/user'
import { keepAurelia } from './storeManagers/steam/aurelia'
import { SteamUser } from './storeManagers/steam/user'
import {
  clearCache,
  isEpicServiceOffline,
  handleExit,
  openUrlOrFile,
  resetApp,
  showItemInFolder,
  getFileSize,
  detectVCRedist,
  downloadDefaultWine,
  sendGameStatusUpdate,
  checkRosettaInstall,
  isMacSonomaOrHigher,
  writeConfig,
  createNecessaryFolders,
  clearAchievementCache,
  getGame
} from './utils'
import { kwinActivateWindow } from './utils/kwin_activate'

import { getDiskInfo, isWritable } from './utils/filesystem'

import { uninstallGameCallback } from './utils/uninstaller'
import {
  handleProtocol,
  isGameLaunchArgs,
  shouldHideWindowForProtocolArgs
} from './protocol'
import {
  init as initLogger,
  logDebug,
  logError,
  logInfo,
  LogPrefix,
  RunnerToLogPrefixMap,
  logWarning,
  createGameLogWriter
} from './logger'
import { gameInfoStore } from 'backend/storeManagers/legendary/electronStores'
import { launchEventCallback, runWineCommand, validWine } from './launcher'
import { initQueue } from './downloadmanager/downloadqueue'
import {
  initOnlineMonitor,
  isOnline,
  runOnceWhenOnline
} from './online_monitor'
import { notify, showDialogBoxModalAuto } from './dialog'
import { callAbortController } from './utils/aborthandler'
import {
  cancelSavePathsDetection,
  detectAndPersistSavePaths,
  getDefaultSavePath,
  refreshSavePathsIfConfigurationChanged
} from './save_sync'
import {
  getSaveBackupFolder,
  getSaveBackups,
  restoreSaveBackupById
} from './cloud_saves/backup'
import { initTrayIcon } from './tray_icon'
import { initProgramIcon } from './program_icon'
import {
  createMainWindow,
  getMainWindow,
  isFrameless,
  openMainWindow
} from './main_window'
import { initWindowSuspend, onInterfaceReady } from './window_suspend'

import {
  autoUpdate,
  initStoreManagers,
  libraryManagerMap
} from './storeManagers'
import {
  detectPresetExecutable,
  downloadPresetInstaller,
  getPresetArtwork,
  getPresetStatuses,
  runPresetInstaller
} from './storeManagers/sideload/presets'
import { getStoreApps } from './storeManagers/sideload/store_apps'
import { readGameFiles } from './storeManagers/sideload/game_files'
import { findCover } from './steamgrid'
import { addScannedGames, scanPresetGames } from './storeManagers/sideload/scan'
import {
  setGameOverrides,
  getAllGameOverrides,
  attachOverrides
} from './game_overrides'
import { backendEvents } from './backend_events'
import { configStore } from './constants/key_value_stores'
import {
  appId,
  isCLIConsoleMode,
  isCLIFullscreen,
  isCLINoGui,
  isIntelMac,
  isLinux,
  isMac,
  isSteamDeckGameMode,
  isWindows
} from './constants/environment'
import {
  configPath,
  defaultInstallFolder,
  gamesConfigPath,
  publicDir,
  webviewPreloadPath
} from './constants/paths'
import { supportedLanguages } from 'common/languages'
import { translationsFrom } from 'common/translations'
import { applyMigrations } from './migration'
import { limitImageMemory } from './video_memory'

if (isLinux) app.commandLine?.appendSwitch('--gtk-version', '3')
// Every store page has its own browser cache, each may have 50 MB
app.commandLine?.appendSwitch('disk-cache-size', `${50 * 1024 * 1024}`)
limitImageMemory()

// Closing the window may only hide it. The dock, a shutdown of macOS and the
// reset of the settings really want to end Zero.
let isQuitting = false
app.on('before-quit', () => (isQuitting = true))

async function initializeWindow(): Promise<BrowserWindow> {
  createNecessaryFolders()
  configStore.set('defaultInstallFolder', defaultInstallFolder)
  const mainWindow = createMainWindow()
  initWindowSuspend(mainWindow)

  if ((isSteamDeckGameMode || isCLIFullscreen) && !isCLINoGui) {
    logInfo(
      [
        isSteamDeckGameMode
          ? 'Zero started via Steam-Deck gamemode.'
          : 'Zero started with --fullscreen',
        'Switching to fullscreen'
      ],
      LogPrefix.Backend
    )
    mainWindow.setFullScreen(true)
  }

  if (!isWindows) {
    setTimeout(async () => {
      // Will download Wine/GPTK if none was found
      const availableWine = await GlobalConfig.get().getAlternativeWine()
      const shouldDownloadWine =
        !availableWine.length ||
        (isMacSonomaOrHigher() &&
          !isIntelMac &&
          !availableWine.some(({ type }) => type === 'toolkit'))

      const settings = GlobalConfig.get().getSettings()

      if (
        settings.autoInstallDxvk ||
        settings.autoInstallVkd3d ||
        settings.autoInstallDxvkNvapi
      ) {
        void DXVK.getLatest()
      }

      Winetricks.download()
      if (shouldDownloadWine) downloadDefaultWine()
      if (isMac) checkRosettaInstall()
    }, 2500)
  }

  const globalConf = GlobalConfig.get().getSettings()

  initProgramIcon(mainWindow)
  app.commandLine.appendSwitch('enable-spatial-navigation')

  mainWindow.on('minimize', () => {
    const { minimizeToTray, noTrayIcon } = GlobalConfig.get().getSettings()
    if (minimizeToTray && !noTrayIcon) mainWindow.hide()
  })

  mainWindow.on('close', async (e) => {
    e.preventDefault()

    if (!isCLIFullscreen && !isSteamDeckGameMode) {
      // store windows properties
      configStore.set('window-props', {
        // The size to go back to, also if it is maximized or in console mode
        ...mainWindow.getNormalBounds(),
        maximized: mainWindow.isMaximized()
      })
    }

    const { exitToTray, noTrayIcon } = GlobalConfig.get().getSettings()

    const wasQuit = isQuitting
    isQuitting = false
    if (exitToTray && !noTrayIcon && !wasQuit) {
      logInfo('Exiting to tray instead of quitting', LogPrefix.Backend)
      return mainWindow.hide()
    }

    handleExit()
  })

  void detectVCRedist(mainWindow)

  const startHash =
    isCLIConsoleMode ||
    globalConf.startInConsoleMode ||
    (globalConf.rememberConsoleMode &&
      configStore.get('consoleModeOpen', false))
      ? '/console'
      : ''

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${startHash}`)
    // Open the DevTools.
    mainWindow.webContents.openDevTools()
  } else {
    Menu.setApplicationMenu(null)
    mainWindow.loadFile(join(publicDir, 'index.html'), { hash: startHash })
  }

  // Creates the session of a page before the page does
  mainWindow.webContents.on(
    'will-attach-webview',
    (_event, _preferences, { partition }) => {
      if (partition) pagesSession(partition.replace('persist:', ''))
    }
  )

  // Only the interface itself may run in this window, as it can use the backend
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const [ownPage] = mainWindow.webContents.getURL().split('#')
    if (url.split('#')[0] === ownPage) return
    event.preventDefault()
    if (/^(https?|mailto):/i.test(url)) void openUrlOrFile(url)
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) openPage(url)
    return { action: 'deny' }
  })

  addListener('setZoomFactor', (event, zoomFactor) =>
    setZoom(mainWindow, parseFloat(zoomFactor))
  )

  // Electron resets the zoom each time
  const applyZoom = () => setZoom(mainWindow)
  mainWindow.on('maximize', () => {
    sendFrontendMessage('maximized')
    applyZoom()
  })
  mainWindow.on('unmaximize', () => {
    sendFrontendMessage('unmaximized')
    applyZoom()
  })
  mainWindow.on('enter-full-screen', () => {
    sendFrontendMessage('fullscreen', true)
    applyZoom()
  })
  mainWindow.on('leave-full-screen', () => {
    sendFrontendMessage('fullscreen', false)
    applyZoom()
  })
  mainWindow.on('restore', applyZoom)
  mainWindow.webContents.on('did-navigate', applyZoom)

  return mainWindow
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
const gotTheLock = app.requestSingleInstanceLock()
let openUrlArgument = ''

/** Small screens get a smaller interface */
function setZoom(
  { webContents }: BrowserWindow,
  factor = configStore.get('zoomPercent', 100) / 100
) {
  const { width } = screen.getPrimaryDisplay().workAreaSize
  webContents.setZoomLevel((factor * Math.min(width / 1200, 1) - 1) / 0.2)
  webContents.setVisualZoomLevelLimits(1, 1)
}

if (!gotTheLock) {
  console.log('Zero is already running, quitting this instance')
  app.quit()
} else {
  app.on('second-instance', (event, argv) => {
    // Someone tried to run a second instance, we should focus our window,
    // unless this is a game launch: starting a game should never change the
    // main window's current visibility state (open, minimized, or hidden),
    // it should just be left as it is.
    if (!isGameLaunchArgs(argv)) openMainWindow()

    handleProtocol(argv)
  })

  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return

    const interceptItchioOAuth = (event: Electron.Event, url: string) => {
      if (!url.startsWith(ITCHIO_OAUTH_REDIRECT_URI)) return

      event.preventDefault()
      logInfo('Intercepted itch.io OAuth callback', LogPrefix.Itchio)
      sendFrontendMessage('itchioOAuthCallback', url)
    }

    contents.on('will-navigate', interceptItchioOAuth)
    contents.on('will-redirect', interceptItchioOAuth)
  })
  app.whenReady().then(async () => {
    initLogger()

    await applyMigrations()

    initOnlineMonitor()
    initStoreManagers()
    initImagesCache()

    // Add User-Agent Client hints to behave like Windows
    if (process.argv.includes('--spoof-windows')) {
      session.defaultSession.webRequest.onBeforeSendHeaders(
        (details, callback) => {
          details.requestHeaders['sec-ch-ua-platform'] = 'Windows'
          callback({ cancel: false, requestHeaders: details.requestHeaders })
        }
      )
    }

    // try to fix notification app name on windows
    if (isWindows) {
      app.setAppUserModelId(appId)
    }

    runOnceWhenOnline(async () => {
      if (!LegendaryUser.isLoggedIn()) {
        logInfo('User Not Found, removing it from Store', {
          prefix: LogPrefix.Backend,
          forceLog: true
        })
        configStore.delete('userInfo')
      }

      // Update user details
      if (GOGUser.isLoggedIn()) {
        GOGUser.getUserDetails()
      }
    })

    const settings = GlobalConfig.get().getSettings()

    if (settings?.disableSmoothScrolling) {
      app.commandLine.appendSwitch('disable-smooth-scrolling')
    }

    if (!settings.disablePlaytimeSync) {
      runOnceWhenOnline(() => libraryManagerMap['gog'].syncQueuedPlaytime())
      runOnceWhenOnline(() =>
        libraryManagerMap['legendary'].syncQueuedEpicPlaytime()
      )
    } else {
      logDebug('Skipping playtime sync queue upload - playtime sync disabled', {
        prefix: LogPrefix.Backend
      })
    }
    runOnceWhenOnline(gogPresence.setPresence)
    const translations = translationsFrom(async (name) =>
      readFile(path.join(publicDir, 'locales', name), 'utf-8')
    )
    await i18next.use(translations).init({
      debug: false,
      returnEmptyString: false,
      returnNull: false,
      fallbackLng: 'en',
      lng: settings.language,
      supportedLngs: supportedLanguages
    })

    const mainWindow = await initializeWindow()

    protocol.handle('heroic', (request) => {
      handleProtocol([request.url])
      return new Response('Operation initiated.', { status: 201 })
    })
    if (portableRoot) {
      logInfo('Portable: not registering the protocol', LogPrefix.Backend)
    } else if (!app.isDefaultProtocolClient('heroic')) {
      if (app.setAsDefaultProtocolClient('heroic')) {
        logInfo('Registered protocol with OS.', LogPrefix.Backend)
      } else {
        logWarning('Failed to register protocol with OS.', LogPrefix.Backend)
      }
    } else {
      logWarning('Protocol already registered.', LogPrefix.Backend)
    }

    const hideForProtocol = shouldHideWindowForProtocolArgs([
      openUrlArgument,
      ...process.argv
    ])
    const headless =
      isCLINoGui ||
      hideForProtocol ||
      (settings.startInTray && !settings.noTrayIcon)
    if (!headless) {
      const isWayland = Boolean(process.env.WAYLAND_DISPLAY)
      const showWindow = () => {
        const props = configStore.get_nodefault('window-props')
        mainWindow.show()
        // Apply maximize only if we show the window
        if (props?.maximized) {
          mainWindow.maximize()
        }
      }
      if (isWayland) {
        // Electron + Wayland don't send ready-to-show
        mainWindow.webContents.once('did-finish-load', showWindow)
      } else {
        mainWindow.once('ready-to-show', showWindow)
      }
    }

    // set initial zoom level after a moment, if set in sync the value stays as 1
    setTimeout(() => setZoom(mainWindow), 200)

    addListener('changeLanguage', async (event, language) => {
      logInfo(['Changing Language to:', language], LogPrefix.Backend)
      await i18next.changeLanguage(language)
      gameInfoStore.clear()
      GlobalConfig.get().setSetting('language', language)
      backendEvents.emit('languageChanged')
    })

    fetchLatestReleases()

    initTrayIcon(mainWindow)

    return
  })
}

addListener('notify', (event, args) => notify(args))

// The interface starts again whenever a suspended window is shown, and has to
// learn which games are running or being worked on
const activeGames = new Map<string, GameStatus>()
backendEvents.on('gameStatusUpdate', (status) => {
  if (status.status === 'done' || status.status === 'error') {
    activeGames.delete(status.appName)
  } else {
    activeGames.set(status.appName, status)
  }
})

addListener('frontendReady', () => {
  onInterfaceReady()
  logInfo(
    ['Hardware acceleration:', app.getGPUFeatureStatus().gpu_compositing],
    LogPrefix.Backend
  )
  for (const status of activeGames.values()) {
    sendFrontendMessage('gameStatusUpdate', status)
  }
})

addOneTimeListener('frontendReady', () => {
  logInfo('Frontend Ready', LogPrefix.Backend)
  handleProtocol([openUrlArgument, ...process.argv])

  // skip the download queue if we are running in CLI mode
  if (isCLINoGui) return

  initFreeGames()
  initUpdater()
  if (isWindows && isMoved) void followMovedOverlay()
  setTimeout(() => {
    logInfo('Starting the Download Queue', LogPrefix.Backend)
    initQueue()
  }, 5000)
})

// Maybe this can help with white screens
process.on('uncaughtException', async (err) => {
  logError(err, LogPrefix.Backend)

  showDialogBoxModalAuto({
    title: i18next.t('box.error.uncaught-exception.title'),
    message: i18next.t('box.error.uncaught-exception.message', {
      newLine: '\n',
      error: err
    }),
    type: 'ERROR'
  })
})

type PowerSaveBlocker = Parameters<typeof powerSaveBlocker.start>[0]
const powerSaveBlockers = new Map<PowerSaveBlocker, number>()

addListener('lock', (e, playing: boolean) => {
  const type = playing ? 'prevent-display-sleep' : 'prevent-app-suspension'
  if (powerSaveBlockers.has(type)) return
  logInfo(['Keeping the computer awake:', type], LogPrefix.Backend)
  powerSaveBlockers.set(type, powerSaveBlocker.start(type))
})

addListener('unlock', () => {
  if (!powerSaveBlockers.size) return
  logInfo('The computer can sleep again', LogPrefix.Backend)
  powerSaveBlockers.forEach((id) => powerSaveBlocker.stop(id))
  powerSaveBlockers.clear()
})

addHandler('checkDiskSpace', async (_e, folder): Promise<DiskSpaceData> => {
  // FIXME: Propagate errors
  if (!parse(folder).root) throw new Error(`${folder} is not a full path`)
  const { freeSpace, totalSpace } = await getDiskInfo(folder)
  return {
    free: freeSpace,
    diskSize: totalSpace,
    validPath: await isWritable(folder),
    message: `${getFileSize(freeSpace)} / ${getFileSize(totalSpace)}`
  }
})

addHandler('isFrameless', () => isFrameless())
addHandler('isMaximized', () => !!getMainWindow()?.isMaximized())
addListener('minimizeWindow', () => getMainWindow()?.minimize())
addListener('maximizeWindow', () => getMainWindow()?.maximize())
addListener('unmaximizeWindow', () => getMainWindow()?.unmaximize())
addListener('closeWindow', () => getMainWindow()?.close())
addListener('setConsoleMode', (_e, isOpen) => {
  configStore.set('consoleModeOpen', isOpen)
  const mainWindow = getMainWindow()
  const isFull = isOpen || isSteamDeckGameMode || isCLIFullscreen
  if (mainWindow && mainWindow.isFullScreen() !== isFull) {
    mainWindow.setFullScreen(isFull)
  }
})
addListener('quit', async () => handleExit())

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (!isMac) {
    app.quit()
  }
})

// The dock icon on macOS brings back a hidden window
app.on('activate', openMainWindow)

app.on('open-url', (event, url) => {
  event.preventDefault()
  const mainWindow = getMainWindow()

  if (mainWindow) {
    handleProtocol([url])
  } else {
    openUrlArgument = url
  }
})

addListener('openExternalUrl', async (event, url) => openUrlOrFile(url))
addListener('openFolder', async (event, folder) => openUrlOrFile(folder))
addListener('focusMainWindow', async () => {
  const mainWindow = getMainWindow()
  if (!mainWindow) return
  openMainWindow()
  mainWindow.focus()
  if (mainWindow.isFocused()) return
  // Wayland compositors reject plain focus()
  await kwinActivateWindow(mainWindow.getTitle()).catch((error) =>
    logWarning(
      ['Failed to activate window via KWin:', error],
      LogPrefix.Backend
    )
  )
})
addListener('showConfigFileInFolder', async (event, appName) => {
  if (appName === 'default') {
    return openUrlOrFile(configPath)
  }
  const gameConfigPath = path.join(gamesConfigPath, `${appName}.json`)
  if (!existsSync(gameConfigPath)) {
    saveGameSettings(appName, getGameSettings(appName))
  }
  return openUrlOrFile(gameConfigPath)
})

addHandler('runWineCommand', async (e, args) => {
  const { logToApp, ...command } = args
  if (logToApp) {
    const logWriter = await createGameLogWriter(
      logToApp.appName,
      logToApp.runner,
      'install'
    )
    command.options = {
      ...command.options,
      logWriters: [...(command.options?.logWriters ?? []), logWriter]
    }
  }
  return runWineCommand(command)
})

async function checkGameUpdates(): Promise<string[]> {
  const { autoUpdateGames } = GlobalConfig.get().getSettings()
  // Stores without an update flow never contribute to the update badges
  const runners = (Object.keys(libraryManagerMap) as Runner[]).filter(
    canUpdateAndRepair
  )
  const updates = await Promise.all(
    runners.map(async (runner) => {
      try {
        const games = await libraryManagerMap[runner].listUpdateableGames()
        return autoUpdateGames ? await autoUpdate(runner, games) : games
      } catch (error) {
        logError(
          ['Could not check for updates:', error],
          RunnerToLogPrefixMap[runner]
        )
        return []
      }
    })
  )
  return updates.flat()
}

addHandler('getMaxCpus', () => cpus().length)
addHandler('getPrimaryDisplay', () => {
  const display = screen.getPrimaryDisplay()
  return {
    width: Math.round(display.size.width * display.scaleFactor),
    height: Math.round(display.size.height * display.scaleFactor),
    scaleFactor: display.scaleFactor
  }
})

addHandler('getAppVersion', () => app.getVersion())
addHandler('getControllerBatteries', () => getControllerBatteries())
addHandler('isFullscreen', () => !!getMainWindow()?.isFullScreen())
addHandler('getGameOverride', async () =>
  libraryManagerMap['legendary'].getGameOverride()
)
addHandler('getGameSdl', async (event, appName) =>
  libraryManagerMap['legendary'].getGameSdl(appName)
)

addListener('clearCache', (event, showDialog) => {
  clearCache()
  sendFrontendMessage('refreshLibrary')

  if (showDialog) {
    showDialogBoxModalAuto({
      title: i18next.t('box.cache-cleared.title'),
      message: i18next.t('box.cache-cleared.message'),
      type: 'MESSAGE',
      buttons: [{ text: i18next.t('box.ok') }]
    })
  }
})

addListener('clearAchievementCache', (event, appName: string) => {
  clearAchievementCache(appName)
  logInfo(
    'Achievement cache was cleared for game: ' + appName,
    LogPrefix.Backend
  )
})

addHandler('clearImagesCache', () => {
  clearImagesCache()
  logInfo('Image cache was cleared', LogPrefix.Backend)
})

addListener('resetApp', () => resetApp())

/** Opens a page in a window of its own, without access to the backend */
function openPage(url: string) {
  void new BrowserWindow({ height: 700, width: 1200 }).loadURL(url)
}
addListener('createNewWindow', (e, url) => openPage(url))

addHandler('isGameAvailable', async (e, { appName, runner }) =>
  getGame(appName, runner).isGameAvailable()
)

// A GOG game can be asked for as an Epic one, before it is known to be from GOG
const isMissingEpicGame = (appName: string, runner: Runner) =>
  runner === 'legendary' && !libraryManagerMap[runner].hasGame(appName)

addHandler('getGameInfo', async (event, appName, runner) => {
  if (isMissingEpicGame(appName, runner)) return null
  const tempGameInfo = getGame(appName, runner).getGameInfo()
  // The game managers return an empty object if they couldn't fetch the game
  // info, since most of the backend assumes getting it can never fail (and
  // an empty object is a little easier to work with than `null`)
  // The frontend can however handle being passed an explicit `null` value, so
  // we return that here instead if the game info is empty
  if (!Object.keys(tempGameInfo).length) return null
  return attachOverrides(tempGameInfo)
})

addHandler(
  'getAchievements',
  async (event, appName, runner, lang = 'en-US') =>
    getGame(appName, runner).getAchievements?.(lang) ?? []
)

addHandler('getExtraInfo', async (event, appName, runner, lang) => {
  if (isMissingEpicGame(appName, runner)) return null
  return getGame(appName, runner).getExtraInfo(lang)
})

addHandler('getGameSettings', async (event, appName, runner) => {
  try {
    return await getGame(appName, runner).getSettings()
  } catch (error) {
    logError(error, LogPrefix.Backend)
    return null
  }
})

addHandler(
  'getInstallInfoResult',
  async (event, appName, runner, installPlatform, build, branch) => {
    const manager: LibraryManager = libraryManagerMap[runner]
    try {
      const info = await manager.getInstallInfo(appName, installPlatform, {
        branch,
        build
      })
      return { info: info ?? null }
    } catch (error) {
      logError(error, RunnerToLogPrefixMap[runner])
      return { info: null, error: serializeInstallInfoError(error) }
    }
  }
)

addHandler('getUserInfo', async () => LegendaryUser.getUserInfo())
addHandler('getHumbleBundleUserInfo', async () =>
  HumbleBundleUser.getUserInfo()
)
addHandler('getAmazonUserInfo', async () => NileUser.getUserData())

addHandler('login', async (event, sid) => LegendaryUser.login(sid))
addHandler('authGOG', async (event, code) => GOGUser.login(code))
addHandler('authHumbleBundle', () => HumbleBundleUser.login())
addHandler('logoutLegendary', () => LegendaryUser.logout())
addHandler('logoutHumble', () => HumbleBundleUser.logout())
addListener('logoutGOG', () => GOGUser.logout())

addHandler('getAmazonLoginData', () => NileUser.getLoginData())
addHandler('authAmazon', async (event, data) => NileUser.login(data))
addHandler('logoutAmazon', () => NileUser.logout())

addHandler('getItchioUserInfo', async () => ItchioUser.getUserData())
addHandler('authItchio', async (_event, data) => ItchioUser.login(data))
addHandler('getItchioOAuthUrl', async () => ItchioUser.getOAuthUrl())
addHandler('authItchioOAuth', async (_event, data) =>
  ItchioUser.loginWithOAuthCode(data)
)
addHandler('logoutItchio', async () => {
  await ItchioUser.logout()
  forgetOwnedGames()
})
addHandler('itchioAddGameToCatalog', async (_event, appName) => {
  const result = await addGameToCatalog(appName)
  return result.error
    ? { status: 'failed' as const, error: result.error }
    : { status: 'done' as const }
})

/** The name of the account is read right after its login */
async function loginWithDetails<T extends { status: string }>(
  login: Promise<T>,
  user: { getUserDetails: () => Promise<unknown> }
) {
  const result = await login
  if (result.status === 'done') await user.getUserDetails()
  return result
}

addHandler('authZoom', async (event, url) =>
  loginWithDetails(ZoomUser.login(url), ZoomUser)
)

addListener('logoutZoom', () => ZoomUser.logout())
addHandler('getZoomUserInfo', async () => ZoomUser.getUserDetails())

addHandler('loginSteam', async (event, credentials) =>
  keepAurelia(async () =>
    loginWithDetails(SteamUser.login(credentials), SteamUser)
  )
)
addHandler('loginSteamQr', async () =>
  keepAurelia(async () => loginWithDetails(SteamUser.loginQr(), SteamUser))
)

addListener('cancelSteamQrLogin', () => SteamUser.cancelQrLogin())
addListener('submitSteamGuardCode', (_e, code) =>
  SteamUser.submitGuardCode(code)
)

addHandler('getSteamUserInfo', async () => SteamUser.getUserDetails())

addHandler('getAlternativeWine', async () =>
  GlobalConfig.get().getAlternativeWine()
)

addHandler('requestAppSettings', () => GlobalConfig.get().getSettings())
addHandler('requestGameSettings', (_e, appName) => getGameSettings(appName))

const toggleTool =
  (tool: 'dxvk' | 'dxvk-nvapi' | 'vkd3d') =>
  async (event: unknown, { appName, action }: ToolArgs) =>
    DXVK.installRemove(getGameSettings(appName), tool, action)

addHandler('toggleDXVK', toggleTool('dxvk'))
addHandler('toggleDXVKNVAPI', toggleTool('dxvk-nvapi'))
addHandler('toggleVKD3D', toggleTool('vkd3d'))

addHandler('writeConfig', (event, { appName, config }) =>
  writeConfig(appName, config)
)

addListener('setSetting', (event, { appName, key, value }) => {
  if (appName === 'default') {
    GlobalConfig.get().setSetting(key, value)
  } else {
    setGameSetting(appName, key, value)
  }
})

async function refreshLibrary(library: Runner | 'all') {
  if (library !== 'all') {
    await libraryManagerMap[library].refresh()
    return
  }
  const { sideload, ...stores } = libraryManagerMap
  await Promise.allSettled(
    Object.values(stores).map((manager) => manager.refresh())
  )
  // Links to games of a store are looked up in its new list
  await sideload.refresh()
}

addHandler('refreshLibrary', async (e, libraries, checkForUpdates) =>
  keepAurelia(async () => {
    await Promise.all(libraries.map(refreshLibrary))
    return checkForUpdates ? checkGameUpdates() : undefined
  })
)

addHandler('launch', (event, args) => launchEventCallback(args))

addHandler('openDialog', async (e, args) => {
  const mainWindow = getMainWindow()
  if (!mainWindow) return false
  const { filePaths } = await dialog.showOpenDialog(mainWindow, args)
  return filePaths[0] ?? false
})

addHandler('openFilesDialog', async (e, args) => {
  const { filePaths } = await dialog.showOpenDialog(getMainWindow()!, args)
  return filePaths
})

addListener('showItemInFolder', async (e, item) => showItemInFolder(item))

addHandler('uninstall', uninstallGameCallback)

addHandler('repair', async (event, appName, runner) => {
  if (!isOnline()) {
    logWarning(
      `App offline, skipping repair for game '${appName}'.`,
      LogPrefix.Backend
    )
    return
  }

  sendGameStatusUpdate({ appName, runner, status: 'repairing' })

  const { title } = getGame(appName, runner).getGameInfo()

  try {
    const { error, abort } = await getGame(appName, runner).repair()
    if (error) throw new Error(error)
    if (!abort) {
      notify({ title, body: i18next.t('notify.finished.reparing') })
      logInfo('Finished repairing', LogPrefix.Backend)
    }
  } catch (error) {
    notify({ title, body: i18next.t('notify.error.reparing') })
    logError(error, LogPrefix.Backend)
  }

  sendGameStatusUpdate({ appName, runner, status: 'done' })
})

const isInside = (folder: string, parent: string) => {
  const relative = path.relative(parent, folder)
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative)
}

addHandler(
  'moveInstall',
  async (
    event,
    { appName, path, runner, restartSteam, unify }
  ): Promise<MoveGameOutcome> => {
    sendGameStatusUpdate({ appName, runner, status: 'moving' })

    const game = getGame(appName, runner)
    const { title, install } = game.getGameInfo()
    notify({ title, body: i18next.t('notify.moving') })

    const outcome: MoveGameOutcome = {}
    try {
      // Moving into the current folder would delete all files with it
      if (install.install_path && isInside(path, install.install_path)) {
        throw new Error(
          `New install path (${path}) cannot be inside the current install path (${install.install_path}).`
        )
      }
      const result: InstallResult = await game.moveInstall(path, {
        restartSteam,
        unify
      })
      if (result.status === 'done') {
        outcome.warnings = result.warnings
        notify({ title, body: i18next.t('notify.moved') })
        logInfo(`Finished moving ${appName} to ${path}.`, LogPrefix.Backend)
      } else if (
        result.status === 'error' &&
        runner === 'steam' &&
        // A retry already chose; fail then.
        !unify &&
        result.kind === 'already_installed'
      ) {
        // Not a failure: the frontend asks which copy to keep.
        outcome.duplicate = true
      } else if (result.status === 'error') {
        throw new Error(result.error)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      notify({ title, body: i18next.t('notify.error.move') })
      logError(
        `Error while moving ${appName} to ${path}: ${message}`,
        LogPrefix.Backend
      )
      showDialogBoxModalAuto({
        title: i18next.t('box.error.title'),
        message: i18next.t('box.error.moving', { error: message }),
        type: 'ERROR'
      })
    }

    sendGameStatusUpdate({ appName, runner, status: 'done' })
    return outcome
  }
)

addHandler(
  'importGame',
  async (
    event,
    {
      appName,
      path,
      runner,
      platform,
      winePrefix,
      wineVersion,
      wineCrossoverBottle
    }
  ) => {
    if (runner === 'legendary' && (await isEpicServiceOffline())) {
      showDialogBoxModalAuto({
        title: i18next.t('box.warning.title'),
        message: i18next.t('box.warning.epic.import'),
        type: 'ERROR'
      })
      return
    }

    const game = getGame(appName, runner)
    const { title } = game.getGameInfo()
    sendGameStatusUpdate({ appName, runner, status: 'importing' })

    try {
      const { abort, error } = await game.importGame(path, platform)
      if (abort || error) throw new Error(error || 'Import was stopped')

      if (winePrefix && wineVersion) {
        await writeConfig(appName, {
          ...(await game.getSettings()),
          winePrefix,
          wineVersion,
          wineCrossoverBottle
        })
      }
      notify({ title, body: i18next.t('notify.install.imported') })
      logInfo(`imported ${title}`, LogPrefix.Backend)
    } catch (error) {
      notify({ title, body: i18next.t('notify.import.failed') })
      logError([`Could not import ${title}:`, error], LogPrefix.Backend)
    }
    sendGameStatusUpdate({ appName, runner, status: 'done' })
  }
)

addHandler('kill', async (event, appName, runner) => {
  callAbortController(appName)
  return getGame(appName, runner).stop()
})

addHandler('changeInstallPath', async (event, { appName, path, runner }) => {
  await libraryManagerMap[runner].changeGameInstallPath(appName, path)
  logInfo(
    `Finished changing install path of ${appName} to ${path}.`,
    LogPrefix.Backend
  )
})

addHandler('egsSync', async (event, args) => {
  return libraryManagerMap['legendary'].toggleGamesSync(args)
})

addHandler('syncGOGSaves', async (event, gogSaves, appName, arg) => {
  const game = libraryManagerMap['gog'].getGame(appName)
  const changed = await refreshSavePathsIfConfigurationChanged(appName, 'gog')
  if (!changed) {
    return game.syncSaves(arg, '', gogSaves)
  }
  const { gogSaves: refreshed } = await game.getSettings()
  return game.syncSaves(arg, '', refreshed?.length ? refreshed : gogSaves)
})

addHandler('getLaunchOptions', async (event, appName, runner) => {
  const manager: LibraryManager = libraryManagerMap[runner]
  const availableLaunchOptions =
    (await manager.getLaunchOptions?.(appName)) ?? []

  // add a default option if there are other options but no default
  if (
    runner !== 'steam' &&
    runner !== 'ubisoft' &&
    availableLaunchOptions.length > 0 &&
    !availableLaunchOptions.some(
      (option) =>
        (option.type === undefined || option.type === 'basic') &&
        option.name === 'Default' &&
        option.parameters === ''
    )
  ) {
    availableLaunchOptions.unshift({
      name: i18next.t('launch.default', { ns: 'gamepage' }),
      parameters: '',
      type: 'basic'
    })
  }

  return availableLaunchOptions
})

addHandler('syncSaves', async (event, { arg = '', path, appName, runner }) => {
  if (runner === 'legendary' ? await isEpicServiceOffline() : !isOnline()) {
    const output = 'Offline right now, cannot sync saves!'
    logWarning(output, LogPrefix.Backend)
    return { appName, runner, state: 'failed', reason: 'offline', output }
  }

  await refreshSavePathsIfConfigurationChanged(appName, runner)
  const game = getGame(appName, runner)
  if (runner === 'legendary') {
    path = (await game.getSettings()).savesPath || path
  }

  const result = await game.syncSaves(arg, path)
  logInfo(result.output, LogPrefix.Backend)
  return result
})

addHandler('getSaveBackups', async (event, appName) => getSaveBackups(appName))

addHandler('getSaveBackupPath', async (event, appName) =>
  getSaveBackupFolder(appName)
)

addHandler('restoreSaveBackup', async (event, appName, runner, backupId) => {
  const game = getGame(appName, runner)
  const { title } = game.getGameInfo()
  const settings = await game.getSettings()
  const currentLocations =
    runner === 'gog'
      ? (settings.gogSaves ?? []).map(({ location }) => location)
      : [settings.savesPath]

  return restoreSaveBackupById({
    appName,
    title,
    backupId,
    currentLocations: currentLocations.filter(Boolean)
  })
})

addHandler(
  'getDefaultSavePath',
  async (event, appName, runner, alreadyDefinedGogSaves) =>
    getDefaultSavePath(appName, runner, alreadyDefinedGogSaves)
)

addHandler('detectSavePaths', async (event, appName, runner) =>
  detectAndPersistSavePaths(appName, runner)
)

addListener('cancelSavePathsDetection', (event, appName, runner) =>
  cancelSavePathsDetection(appName, runner)
)

// Simulate keyboard and mouse actions as if the real input device is used
// Key codes: https://www.electronjs.org/docs/latest/api/accelerator
const gamepadKeys: Partial<Record<ValidGamepadAction, string>> = {
  prevPage: 'PageUp',
  nextPage: 'PageDown',
  padUp: 'Up',
  padDown: 'Down',
  padLeft: 'Left',
  padRight: 'Right',
  leftStickUp: 'Up',
  leftStickDown: 'Down',
  leftStickLeft: 'Left',
  leftStickRight: 'Right',
  esc: 'Esc',
  tab: 'Tab',
  shiftTab: 'Tab',
  enter: 'Return'
}

addHandler('gamepadAction', async (event, { action, metadata }) => {
  // we can only receive gamepad events if the main window exists
  const mainWindow = getMainWindow()!
  const { webContents } = mainWindow

  const keyCode = gamepadKeys[action]
  if (keyCode) {
    const modifiers: Electron.KeyboardInputEvent['modifiers'] =
      action === 'shiftTab' ? ['shift'] : []
    webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
    webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
  } else if (action === 'rightStickUp' || action === 'rightStickDown') {
    const { width, height } = mainWindow.getBounds()
    webContents.sendInputEvent({
      type: 'mouseWheel',
      deltaY: action === 'rightStickUp' ? 50 : -50,
      x: width / 2,
      y: height / 2
    })
  } else if (action === 'rightClick') {
    // `metadata` comes from getBoundingClientRect() (CSS pixels) while
    // sendInputEvent expects window coordinates, so a zoomed UI would click
    // somewhere else entirely.
    const zoomFactor = webContents.zoomFactor || 1
    const x = Math.round(metadata.x * zoomFactor)
    const y = Math.round(metadata.y * zoomFactor)
    webContents.sendInputEvent({ type: 'mouseDown', button: 'right', x, y })
    webContents.sendInputEvent({ type: 'mouseUp', button: 'right', x, y })
  } else if (action === 'back') {
    webContents.goBack()
  }
})

addHandler('getWebviewPreloadPath', () => webviewPreloadPath)

addHandler('clipboardReadText', () => clipboard.readText())

addListener('clipboardWriteText', (e, text) => clipboard.writeText(text))

addHandler('getCustomThemes', async () => {
  const { customThemesPath } = GlobalConfig.get().getSettings()
  return existsSync(customThemesPath)
    ? readdirSync(customThemesPath).filter((name) => name.endsWith('.css'))
    : []
})

addHandler('getThemeCSS', async (event, theme) => {
  const { customThemesPath = '' } = GlobalConfig.get().getSettings()
  const cssPath = path.join(customThemesPath, theme)
  return existsSync(cssPath) ? readFileSync(cssPath, 'utf-8') : ''
})

addHandler(
  'getCustomCSS',
  async () => GlobalConfig.get().getSettings().customCSS
)

// Doesn't exist on macOS
addListener('setTitleBarOverlay', (e, args) =>
  getMainWindow()?.setTitleBarOverlay?.(args)
)

addListener('addNewApp', (e, args) =>
  libraryManagerMap['sideload'].addNewApp(args)
)

addHandler('getStoreApps', async () => (isWindows ? getStoreApps() : []))

addHandler('readGameFiles', async (e, paths) => readGameFiles(paths))

addHandler('findCover', async (e, title) => findCover(title))

addHandler('getSideloadPresetArtwork', async (e, presetId) =>
  getPresetArtwork(presetId)
)

addHandler('downloadSideloadPresetInstaller', async (e, presetId) =>
  downloadPresetInstaller(presetId)
)

addHandler('runSideloadPresetInstaller', async (e, presetId, silent) =>
  runPresetInstaller(presetId, silent)
)

addHandler('detectSideloadPresetExecutable', async (e, presetId) =>
  detectPresetExecutable(presetId)
)

addHandler('getSideloadPresetStatuses', async () => getPresetStatuses())

addHandler('scanSideloadPresetGames', async (e, presetId) =>
  scanPresetGames(presetId)
)

addHandler('addScannedSideloadGames', async (e, presetId, gameIds) =>
  addScannedGames(presetId, gameIds)
)

addListener('setGameMetadataOverride', (e, args) => {
  const { appName, title, art_cover, art_square } = args
  setGameOverrides(appName, { title, art_cover, art_square })
  sendFrontendMessage('metadataChanged', getAllGameOverrides())
})

addHandler('isNative', (e, { appName, runner }) =>
  getGame(appName, runner).isNative()
)
addHandler('pathExists', async (e, path: string) => existsSync(path))
addHandler('findMissingPaths', async (e, paths) => findMissingPaths(paths))

const shortcuts: Record<string, () => void> = {
  'ctrl+r': () => getMainWindow()?.reload(),
  'ctrl+q': () => void handleExit(),
  'ctrl+k': () => sendFrontendMessage('openScreen', '/settings/general'),
  'ctrl+j': () => sendFrontendMessage('openScreen', '/download-manager'),
  'ctrl+l': () => sendFrontendMessage('openScreen', '/library'),
  'ctrl+shift+i': () => getMainWindow()?.webContents.openDevTools()
}
addListener('processShortcut', (e, combination) => shortcuts[combination]?.())

addHandler('getPlaytimeFromRunner', async (e, runner, appName) => {
  if (GlobalConfig.get().getSettings().disablePlaytimeSync) return
  switch (runner) {
    case 'gog':
      return libraryManagerMap[runner].getGame(appName).getGOGPlaytime()
    case 'itchio':
      return libraryManagerMap[runner].getItchioPlaytime(appName)
    case 'legendary':
      return libraryManagerMap[runner].getEpicPlaytime(appName)
  }
  return
})

addHandler('getPrivateBranchPassword', (e, appName) =>
  libraryManagerMap['gog'].getGame(appName).getBranchPassword()
)
addHandler('setPrivateBranchPassword', (e, appName, password) =>
  libraryManagerMap['gog'].getGame(appName).setBranchPassword(password)
)

addHandler('getAvailableCyberpunkMods', async () =>
  libraryManagerMap['gog'].getCyberpunkMods()
)
addHandler('setCyberpunkModConfig', async (e, props) =>
  libraryManagerMap['gog'].setCyberpunkModConfig(props)
)

addListener('changeGameVersionPinnedStatus', (e, appName, runner, status) => {
  const manager: LibraryManager = libraryManagerMap[runner]
  manager.changeVersionPinnedStatus?.(appName, status)
})

addHandler('wine.isValidVersion', async (e, wineVersion: WineInstallation) =>
  validWine(wineVersion)
)

import './ipc_handlers'
import './progress_bar'
import './storeManagers/steam/ipc_handler'
