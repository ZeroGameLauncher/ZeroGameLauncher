import type { GameSettings } from 'common/types'
import NileGame from '../games'
import { prepareStoreLaunch, wrapperArgs } from '../../storeManagerCommon/games'

const mockRun = jest.fn()
jest.mock('backend/storeManagers', () => ({
  libraryManagerMap: {
    nile: {
      getGameInfo: () => ({ title: 'Game', install: {} }),
      runRunnerCommand: async (...args: unknown[]) => mockRun(...args) as object
    }
  }
}))
jest.mock('../../storeManagerCommon/games', () => ({
  ...jest.requireActual<typeof import('../../storeManagerCommon/games')>(
    '../../storeManagerCommon/games'
  ),
  prepareStoreLaunch: jest.fn(),
  wrapperArgs: jest.fn()
}))
jest.mock('backend/running_game', () => ({ getGamePrograms: jest.fn() }))
jest.mock('backend/utils', () => ({
  ...jest.requireActual<typeof import('backend/utils')>('backend/utils'),
  sendGameStatusUpdate: jest.fn()
}))

it('gives the arguments of a game to the game, not to nile', async () => {
  const gameSettings = {
    launcherArgs: '-borderless -json -map test -name ""',
    targetExe: 'C:\\other.exe',
    winePrefix: '/prefix'
  } as GameSettings
  jest.mocked(prepareStoreLaunch).mockResolvedValue({
    gameSettings,
    gameInfo: { title: 'Game' },
    env: {},
    isNative: false
  } as never)
  jest.mocked(wrapperArgs).mockResolvedValue(['--wine', '/wine'])
  mockRun.mockReturnValue({})

  await new NileGame('id').launch({} as never)

  expect(mockRun.mock.calls[0][0]).toEqual(
    // prettier-ignore
    [
      'launch', '--wine', '/wine', '--wine-prefix', '/prefix', '--', 'id',
      '-borderless', '-json', '-map', 'test', '-name', ''
    ]
  )
})
