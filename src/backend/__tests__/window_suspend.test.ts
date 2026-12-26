import type { BrowserWindow } from 'electron'
import { initWindowSuspend, releaseForGame } from '../window_suspend'

jest.mock('../constants/environment', () => ({ isWindows: false }))

function createWindow() {
  let state = 'open'
  const change = (to: string) => () => {
    state = to
  }
  const window = {
    on: jest.fn(),
    isDestroyed: () => false,
    isVisible: () => state !== 'tray',
    isMinimized: () => state === 'taskbar',
    minimize: change('taskbar'),
    hide: change('tray'),
    show: change('open'),
    restore: change('open'),
    // The interface stays, as if it was at a login
    webContents: { getURL: () => 'login', once: jest.fn() }
  }
  initWindowSuspend(window as unknown as BrowserWindow)
  return { window, state: () => state }
}

it.each([
  [false, 'taskbar'],
  [true, 'tray']
])('comes back after a game, to the tray: %s', async (toTray, place) => {
  const { state } = createWindow()
  const comeBack = await releaseForGame(toTray)
  expect(state()).toBe(place)
  comeBack()
  expect(state()).toBe('open')
})

it('stays in the tray if it was there before the game', async () => {
  const { window, state } = createWindow()
  window.hide()
  const comeBack = await releaseForGame(true)
  comeBack()
  expect(state()).toBe('tray')
})
