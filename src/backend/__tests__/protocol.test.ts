import { app, dialog } from 'electron'
import type { GameInfo, Runner } from 'common/types'
import { sendFrontendMessage } from '../ipc'
import { launchEventCallback } from '../launcher'
import { getMainWindow, openMainWindow } from '../main_window'
import {
  handleProtocol,
  isGameLaunchArgs,
  shouldHideWindowForProtocolArgs
} from '../protocol'

const mockState = {
  isCLINoGui: false,
  hideWindowOnProtocolLaunch: false,
  games: [] as Partial<GameInfo>[]
}

jest.mock('electron', () => ({
  app: { quit: jest.fn() },
  dialog: { showMessageBox: jest.fn() }
}))
jest.mock('../constants/environment', () => ({
  get isCLINoGui() {
    return mockState.isCLINoGui
  }
}))
jest.mock('../constants/paths', () => ({ windowIcon: 'mock-icon-path' }))
jest.mock('../config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => mockState }) }
}))
jest.mock('../main_window', () => ({
  getMainWindow: jest.fn(),
  openMainWindow: jest.fn()
}))
jest.mock('../ipc', () => ({ sendFrontendMessage: jest.fn() }))
jest.mock('../launcher', () => ({ launchEventCallback: jest.fn() }))
jest.mock('../logger', () => ({
  logInfo: jest.fn(),
  logError: jest.fn(),
  LogPrefix: {}
}))
jest.mock('../storeManagers', () => ({
  // Every store answers with its own games only
  libraryManagerMap: new Proxy(
    {},
    {
      get: (_target, runner: Runner) => ({
        getGame: (appName: string) => ({
          getGameInfo: () =>
            mockState.games.find(
              (game) => game.runner === runner && game.app_name === appName
            ) ?? {},
          getSettings: () => ({ ignoreGameUpdates: false })
        })
      })
    }
  )
}))

const LINK = 'heroic://launch/test-game'
const mainWindow = { hide: jest.fn(), isVisible: jest.fn() }

const setup = (is_installed: boolean, state: Partial<typeof mockState> = {}) =>
  Object.assign(
    mockState,
    {
      isCLINoGui: false,
      hideWindowOnProtocolLaunch: false,
      games: [
        {
          app_name: 'test-game',
          title: 'Test Game',
          runner: 'legendary',
          is_installed
        },
        {
          app_name: 'humble-game',
          title: 'Humble Game',
          runner: 'humble-bundle',
          is_installed
        }
      ]
    },
    state
  )

const answer = (response: number) =>
  jest
    .mocked(dialog.showMessageBox)
    .mockResolvedValue({ response, checkboxChecked: false })

beforeEach(() => {
  mainWindow.isVisible.mockReturnValue(true)
  jest.mocked(getMainWindow).mockReturnValue(mainWindow as never)
})

describe('a link to a game which is not installed', () => {
  it.each([
    ['quits with --no-gui', true, 1],
    ['does nothing with a window', false, 0]
  ])('%s when declined', async (_name, isCLINoGui, quits) => {
    setup(false, { isCLINoGui })
    answer(1)
    await handleProtocol([LINK])

    expect(app.quit).toHaveBeenCalledTimes(quits)
    expect(openMainWindow).not.toHaveBeenCalled()
    expect(sendFrontendMessage).not.toHaveBeenCalled()
  })

  it.each([
    ['--no-gui', { isCLINoGui: true }, 1],
    ['the hide setting', { hideWindowOnProtocolLaunch: true }, 1],
    ['a visible window', {}, 0]
  ])('installs it with %s when accepted', async (_name, state, shows) => {
    setup(false, state)
    answer(0)
    await handleProtocol([LINK])

    expect(sendFrontendMessage).toHaveBeenCalledWith(
      'installGame',
      'test-game',
      'legendary'
    )
    expect(openMainWindow).toHaveBeenCalledTimes(shows)
    expect(app.quit).not.toHaveBeenCalled()
  })

  it('asks nothing without a main window', async () => {
    setup(false)
    jest.mocked(getMainWindow).mockReturnValue(null as never)
    await handleProtocol([LINK])
    expect(dialog.showMessageBox).not.toHaveBeenCalled()
  })
})

describe('a link to an installed game', () => {
  it.each([
    ['a path', LINK, 'test-game', 'legendary'],
    [
      'parameters',
      'heroic://launch?appName=humble-game&runner=humble-bundle&gui=false',
      'humble-game',
      'humble-bundle'
    ]
  ])('launches it from %s', async (_name, url, appName, runner) => {
    setup(true, { isCLINoGui: true })
    await handleProtocol([url])

    expect(launchEventCallback).toHaveBeenCalledWith(
      expect.objectContaining({ appName, runner })
    )
    expect(dialog.showMessageBox).not.toHaveBeenCalled()
  })

  it.each([
    ['hides the window for gui=false', `${LINK}?gui=false`, false, true, 1],
    ['hides the window with the setting', LINK, true, true, 1],
    ['keeps the window otherwise', LINK, false, true, 0],
    ['ignores a hidden window', LINK, true, false, 0]
  ])('%s', async (_name, url, hideWindowOnProtocolLaunch, visible, hides) => {
    setup(true, { hideWindowOnProtocolLaunch })
    mainWindow.isVisible.mockReturnValue(visible)
    await handleProtocol([url])
    expect(mainWindow.hide).toHaveBeenCalledTimes(hides)
  })
})

it.each(['not-a-heroic-url', 'heroic://launch/unknown-game'])(
  'ignores %s',
  async (url) => {
    setup(true)
    await handleProtocol([url])
    expect(launchEventCallback).not.toHaveBeenCalled()
    expect(dialog.showMessageBox).not.toHaveBeenCalled()
  }
)

test.each([
  // The link, whether it launches a game, and whether the window is hidden
  // without and with the setting
  [LINK, true, false, true],
  ['heroic://launch?appName=foo&runner=legendary', true, false, true],
  ['heroic://launch?appName=foo&gui=false', true, true, true],
  ['heroic://launch?appName=foo&gui=0', true, true, true],
  ['heroic://launch?appName=foo&gui=no', true, true, true],
  ['heroic://ping', false, false, false],
  ['--some-flag', false, false, false]
])('%s as an argument', (argument, launches, hides, hidesWithSetting) => {
  const args = ['/path/to/heroic', argument]
  setup(true)
  expect(isGameLaunchArgs(args)).toBe(launches)
  expect(shouldHideWindowForProtocolArgs(args)).toBe(hides)
  setup(true, { hideWindowOnProtocolLaunch: true })
  expect(shouldHideWindowForProtocolArgs(args)).toBe(hidesWithSetting)
})
