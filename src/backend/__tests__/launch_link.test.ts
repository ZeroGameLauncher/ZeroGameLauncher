import { shell } from 'electron'
import type LogWriter from 'backend/logger/log_writer'
import type { Game } from 'common/types/game_manager'
import { runWineCommand } from '../launcher'
import { launchGame } from '../storeManagers/storeManagerCommon/games'

jest.mock('electron', () => ({
  ...jest.requireActual<object>('../__mocks__/electron'),
  shell: { openExternal: jest.fn() }
}))
jest.mock('../logger')
jest.mock('../launcher', () => ({ runWineCommand: jest.fn() }))
jest.mock('../constants/environment', () => ({
  ...jest.requireActual<object>('../constants/environment'),
  isWindows: false,
  isLinux: true
}))
jest.mock('../game_config', () => ({
  GameConfig: { get: () => ({ config: {} }) }
}))

it.each([
  ['the system', true, 'steam://rungameid/220'],
  ['Wine', false, 'uplay://launch/1/0']
])('opens a link with %s', async (_name, isNative, launchUrl) => {
  const game = {
    getGameInfo: () => ({
      app_name: 'a',
      runner: 'sideload',
      install: {},
      launchUrl
    }),
    isNative: () => isNative
  } as unknown as Game

  expect(await launchGame(game, {} as LogWriter)).toBe(true)
  if (isNative) {
    expect(shell.openExternal).toHaveBeenCalledWith(launchUrl)
    expect(runWineCommand).not.toHaveBeenCalled()
  } else {
    expect(shell.openExternal).not.toHaveBeenCalled()
    expect(runWineCommand).toHaveBeenCalledWith(
      expect.objectContaining({ commandParts: ['start', launchUrl] })
    )
  }
})
