import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron'
import i18next from 'i18next'
import { RecentGame } from 'common/types'
import { handleProtocol } from './protocol'
import { getRecentGames, visibleRecentGames } from './recent_games'
import { handleExit, showAboutWindow } from './utils'
import { GlobalConfig } from './config'
import { backendEvents } from './backend_events'
import { isMac } from 'backend/constants/environment'
import { openMainWindow } from './main_window'
import { programIcon } from './program_icon'

const RECENT_GAMES = 5

export const initTrayIcon = (mainWindow: BrowserWindow) => {
  const { noTrayIcon } = GlobalConfig.get().getSettings()
  if (noTrayIcon) return null

  // create icon
  const appIcon = new Tray(getIcon(process.platform))

  // helper function to set/update the context menu and on macOS the dock menu
  const loadContextMenu = (recentGames = getRecentGames()) => {
    const newContextMenu = contextMenu(
      mainWindow,
      visibleRecentGames(recentGames).slice(0, RECENT_GAMES)
    )
    appIcon.setContextMenu(newContextMenu)
    if (isMac) app.dock?.setMenu(newContextMenu)
  }
  loadContextMenu()

  appIcon.setToolTip('Zero')

  // event listeners
  appIcon.on('click', () => {
    const { exitToTray } = GlobalConfig.get().getSettings()

    if (exitToTray && mainWindow.isVisible()) {
      mainWindow.hide()
    } else {
      openMainWindow()
    }
  })

  backendEvents.on('languageChanged', () => loadContextMenu())

  backendEvents.on('programIconChanged', () =>
    appIcon.setImage(getIcon(process.platform))
  )

  backendEvents.on('recentGamesChanged', loadContextMenu)

  return appIcon
}

const getIcon = (platform = process.platform) => {
  // Has every size already
  if (platform === 'win32') return programIcon()
  const size = platform === 'darwin' ? 20 : 32

  return nativeImage
    .createFromPath(programIcon())
    .resize({ width: size, height: size })
}

// generate the context menu
const contextMenu = (
  mainWindow: BrowserWindow,
  recentGames: RecentGame[],
  platform = process.platform
) => {
  const recentsMenu = recentGames.map(({ appName, title, runner }) => ({
    click: () =>
      handleProtocol([
        `heroic://launch?appName=${encodeURIComponent(appName)}&runner=${runner ?? ''}`
      ]),
    label: title
  }))

  return Menu.buildFromTemplate([
    ...recentsMenu,
    { type: 'separator' },
    {
      click: openMainWindow,
      label: i18next.t('tray.show')
    },
    {
      click: () => showAboutWindow(),
      label: i18next.t('tray.about')
    },
    {
      accelerator: platform === 'darwin' ? 'Cmd+R' : 'Ctrl+R',
      click: () => mainWindow.reload(),
      label: i18next.t('tray.reload')
    },
    {
      label: 'Debug',
      accelerator: platform === 'darwin' ? 'Alt+Cmd+I' : 'Ctrl+Shift+I',
      click: () => mainWindow.webContents.openDevTools()
    },
    {
      click: () => void handleExit(),
      label: i18next.t('tray.quit'),
      accelerator: platform === 'darwin' ? 'Cmd+Q' : 'Ctrl+Q'
    }
  ])
}

// Exported only for testing purpose
export const testingExportsTrayIcon = {
  contextMenu,
  getIcon
}
