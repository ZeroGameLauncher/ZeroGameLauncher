import { EventEmitter } from 'node:events'
import {
  BrowserWindowConstructorOptions,
  MenuItemConstructorOptions
} from 'electron'
import { tmpdir } from 'os'
import { join } from 'path'

const appBasePath = tmpdir()
export const dialog = {
  // dialog override
  showErrorBox: jest.fn(),
  showMessageBox: jest.fn()
}

export const app = {
  // app override
  getPath: (path: string) => {
    if (path === 'exe') return join(appBasePath, 'heroic')
    return join(appBasePath, path)
  },
  getVersion(): string {
    // TODO: What should we return here?
    return '1.0.0'
  },
  commandLine: { appendSwitch: jest.fn() }
}

export class Notification {
  public show() {
    return
  }

  public isSupported() {
    return false
  }
}

export class BrowserWindow {
  static windows: BrowserWindow[] = []
  options: BrowserWindowConstructorOptions = {}
  webContents = new EventEmitter()

  constructor(options: BrowserWindowConstructorOptions) {
    this.options = options
  }

  static getAllWindows() {
    return this.windows
  }

  static setAllWindows(windows: BrowserWindow[]) {
    this.windows = windows
  }

  public getOptions() {
    return this.options
  }
}

export const Menu = {
  buildFromTemplate(options: MenuItemConstructorOptions[]) {
    return options
  }
}

export const clipboard = { writeText: (text: string) => text }

export const nativeImage = {
  createFromPath: (path: string) => ({
    resize: (size: { width: number; height: number }) =>
      `${path} width=${size.width} height=${size.height}`
  })
}

export const screen = {
  getPrimaryDisplay: () => {
    return {
      workAreaSize: {
        height: 1280,
        width: 1920
      }
    }
  },
  getDisplayMatching: () => ({
    size: { width: 1920, height: 1280 },
    scaleFactor: 1
  }),
  getAllDisplays: () => [
    { workArea: { x: 0, y: 0, width: 1920, height: 1280 } }
  ]
}

export class Tray {
  icon = ''
  menu: MenuItemConstructorOptions[] = []
  tooltip = ''

  constructor(icon: string) {
    this.icon = icon
  }

  on() {}

  setContextMenu(menu: MenuItemConstructorOptions[]) {
    this.menu = menu
  }

  setToolTip(tooltip: string) {
    this.tooltip = tooltip
  }
}

export const ipcMain = new EventEmitter()

export const powerSaveBlocker = { start: () => 1, stop: () => true }
