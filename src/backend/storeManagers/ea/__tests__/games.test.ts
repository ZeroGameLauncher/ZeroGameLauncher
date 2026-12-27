import EAGame from '../games'

const mockOpen = jest.fn()
const mockWait = jest.fn()
const mockPrograms = jest.fn()
const mockStatus = jest.fn()
const mockCleanup = jest.fn()

jest.mock('electron', () => ({
  shell: { openExternal: async (url: string) => mockOpen(url) }
}))
jest.mock('backend/constants/environment', () => ({ isWindows: true }))
jest.mock('backend/launcher', () => ({ launchCleanup: () => mockCleanup() }))
jest.mock('backend/logger', () => ({ logError: jest.fn(), LogPrefix: {} }))
jest.mock('backend/running_game', () => ({
  getGamePrograms: async () => mockPrograms(),
  waitForGame: async (...args: unknown[]) => mockWait(...args)
}))
jest.mock('backend/storeManagers/storeManagerCommon/games', () => ({
  prepareStoreLaunch: async () => ({}),
  execFailure: (error: string) => ({ error }),
  noCloudSaves: jest.fn(),
  getAppSettings: jest.fn()
}))
jest.mock(
  'backend/storeManagers/storeManagerCommon/steam_storefront',
  () => ({})
)
jest.mock('backend/utils', () => ({
  sendGameStatusUpdate: (update: unknown) => mockStatus(update)
}))
jest.mock('../electronStores', () => ({
  libraryStore: {
    get: () => [{ app_name: 'ea_1', launchUrl: 'origin2://game/launch' }]
  }
}))

const logWriter = { logInfo: jest.fn() } as never
beforeEach(() => jest.clearAllMocks())

test('the EA app starts the game, and Zero waits for it', async () => {
  const programs = { folder: 'E:\\Game' }
  mockPrograms.mockReturnValue(programs)
  expect(await new EAGame('ea_1').launch(logWriter)).toBe(true)
  expect(mockStatus).toHaveBeenCalledWith(
    expect.objectContaining({ runner: 'ea', status: 'playing' })
  )
  expect(mockOpen).toHaveBeenCalledWith('origin2://game/launch')
  expect(mockWait).toHaveBeenCalledWith(
    programs,
    expect.any(Date),
    expect.any(AbortSignal)
  )
  expect(mockCleanup).toHaveBeenCalled()
})

test('nothing is followed when that is off', async () => {
  mockPrograms.mockReturnValue(undefined)
  expect(await new EAGame('ea_1').launch(logWriter)).toBe(true)
  expect(mockWait).not.toHaveBeenCalled()
})

test('a game that is gone is not started', async () => {
  expect(await new EAGame('ea_2').launch(logWriter)).toBe(false)
  expect(mockOpen).not.toHaveBeenCalled()
})
