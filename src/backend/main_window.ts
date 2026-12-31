import { AppSettings, WindowProps } from 'common/types'
import {
  BrowserWindow,
  clipboard,
  Menu,
  screen,
  type ContextMenuParams,
  type MenuItemConstructorOptions,
  type WebContents
} from 'electron'
import { t } from 'i18next'
import { mainPreloadPath } from './constants/paths'
import { storeCachePath } from './constants/portable'
import { configStore } from './constants/key_value_stores'
import { limitTileMemory } from './video_memory'

let mainWindow: BrowserWindow | null = null

export const getMainWindow = () => {
  if (mainWindow) return mainWindow
  return BrowserWindow.getAllWindows().at(0)
}

/** Brings the window back, also from the taskbar or the tray */
export const openMainWindow = () => {
  const window = getMainWindow()
  // Showing alone would lose that it was maximized
  if (window?.isMinimized()) window.restore()
  window?.show()
}

let windowProps: WindowProps | null = null

export const isFrameless = () =>
  windowProps?.frame === false || windowProps?.titleBarStyle === 'hidden'

/** For the pages of Zero and for the store pages in them */
export function addContextMenu(contents: WebContents) {
  contents.on('context-menu', (_event, params) => {
    const template = buildContextMenuTemplate(contents, params)
    if (!template.length) return
    Menu.buildFromTemplate(template).popup({ window: mainWindow ?? undefined })
  })
}

export function buildContextMenuTemplate(
  contents: WebContents,
  {
    isEditable,
    selectionText,
    linkURL
  }: Pick<ContextMenuParams, 'isEditable' | 'selectionText' | 'linkURL'>
): MenuItemConstructorOptions[] {
  if (isEditable && contents.getType() !== 'webview') {
    return [
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { type: 'separator' },
      { role: 'selectAll' }
    ]
  }

  const template: MenuItemConstructorOptions[] = []
  if (selectionText.trim()) {
    template.push({
      label: t('contextMenu.copyText'),
      click: () => contents.copy()
    })
  }
  // The links of Zero to its own pages mean nothing elsewhere
  if (/^https?:/i.test(linkURL)) {
    template.push({
      label: t('contextMenu.copyLink'),
      click: () => clipboard.writeText(linkURL)
    })
  }
  return template
}

/** Whether the title bar can be reached. The screen it was on may be gone */
const isOnScreen = ({ x, y, width }: WindowProps) =>
  screen
    .getAllDisplays()
    .some(
      ({ workArea }) =>
        x + width - 100 > workArea.x &&
        x + 100 < workArea.x + workArea.width &&
        y + 40 > workArea.y &&
        y + 40 < workArea.y + workArea.height
    )

// creates the mainWindow based on the configuration
export const createMainWindow = () => {
  windowProps = {
    height: 690,
    width: 1200,
    x: 0,
    y: 0,
    maximized: false
  }

  const stored = configStore.has('window-props')
    ? configStore.get('window-props', windowProps)
    : null
  if (stored && isOnScreen(stored)) {
    windowProps = stored
  } else {
    // make sure initial screen size is not bigger than the available screen space
    const screenInfo = screen.getPrimaryDisplay()

    if (screenInfo?.workAreaSize?.height < windowProps.height) {
      windowProps.height = screenInfo.workAreaSize.height * 0.8
    }

    if (screenInfo?.workAreaSize?.width < windowProps.width) {
      windowProps.width = screenInfo.workAreaSize.width * 0.8
    }
  }
  // Set up frameless window if enabled in settings
  const settings = configStore.get('settings', <AppSettings>{})
  if (settings?.framelessWindow) {
    // use native overlay controls where supported
    if (['darwin', 'win32'].includes(process.platform)) {
      windowProps.titleBarStyle = 'hidden'
      windowProps.titleBarOverlay = true
    } else {
      windowProps.frame = false
    }
  }

  limitTileMemory(windowProps)
  // Create the browser window.
  mainWindow = new BrowserWindow({
    ...windowProps,
    minHeight: 345,
    minWidth: 600,
    show: false,

    webPreferences: {
      webviewTag: true,
      contextIsolation: true,
      // The preload script reads the stores
      sandbox: false,
      preload: mainPreloadPath,
      additionalArguments: [`--store-cache=${storeCachePath}`]
    }
  })

  addContextMenu(mainWindow.webContents)

  return mainWindow
}
