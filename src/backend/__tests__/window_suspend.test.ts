import type { BrowserWindow } from 'electron'
import { showBlackScreen } from '../black_screen'
import {
  holdMessage,
  initWindowSuspend,
  isInterfaceEnded,
  onInterfaceReady,
  releaseForGame
} from '../window_suspend'

jest.mock('../black_screen', () => ({ showBlackScreen: jest.fn() }))
jest.mock('../video_memory')
jest.mock('../constants/environment', () => ({ isWindows: false }))

// What waits for the interface to end would go on after the last test
beforeEach(() => {
  jest.useFakeTimers()
})
afterEach(() => {
  jest.useRealTimers()
})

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
    webContents: { getURL: () => 'file:///index.html#/login', once: jest.fn() }
  }
  initWindowSuspend(window as unknown as BrowserWindow)
  return { window, state: () => state }
}

it.each([
  [false, 'taskbar'],
  [true, 'tray']
])('comes back after a game, to the tray: %s', async (toTray, place) => {
  const { state } = createWindow()
  const comeBack = await releaseForGame({ toTray })
  expect(state()).toBe(place)
  comeBack()
  expect(state()).toBe('open')
})

it('stays in the tray if it was there before the game', async () => {
  const { window, state } = createWindow()
  window.hide()
  const comeBack = await releaseForGame({ toTray: true })
  comeBack()
  expect(state()).toBe('tray')
})

it('minimizes and comes back behind a black screen', async () => {
  const { state } = createWindow()
  const steps: string[] = []
  jest.mocked(showBlackScreen).mockImplementation(async () => {
    steps.push(`black, ${state()}`)
    return Promise.resolve({
      toFront: async () => {
        steps.push(`in front, ${state()}`)
        return Promise.resolve()
      },
      end: () => steps.push(`gone, ${state()}`)
    })
  })
  const comeBack = await releaseForGame({ isBlack: true })
  expect(state()).toBe('taskbar')
  comeBack()
  await jest.advanceTimersByTimeAsync(0)
  expect(steps).toEqual(['black, open', 'in front, taskbar', 'gone, open'])
})

it('keeps what the interface has to learn when it starts again', async () => {
  const { window } = createWindow()
  const send = jest.fn()
  Object.assign(window.webContents, {
    getURL: () => 'file:///index.html#/',
    forcefullyCrashRenderer: jest.fn(),
    once: (_event: string, handler: () => void) => handler(),
    send
  })
  expect(holdMessage('refreshLibrary', ['nile'])).toBe(false)
  const comeBack = await releaseForGame({})
  expect(isInterfaceEnded()).toBe(true)

  for (const runner of ['nile', 'nile', 'gog']) {
    expect(holdMessage('refreshLibrary', [runner])).toBe(true)
  }
  expect(holdMessage('progressUpdate', [{}])).toBe(true)
  Object.assign(window.webContents, { reload: jest.fn() })
  comeBack()
  expect(send).not.toHaveBeenCalled()

  onInterfaceReady()
  expect(isInterfaceEnded()).toBe(false)
  expect(send.mock.calls).toEqual([
    ['refreshLibrary', 'nile'],
    ['refreshLibrary', 'gog']
  ])
})
