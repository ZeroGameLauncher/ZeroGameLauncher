import ExternalGame from '../games'

const mockOpen = jest.fn()
const mockWait = jest.fn()
const mockPrograms = jest.fn()
const mockStatus = jest.fn()
const mockCleanup = jest.fn()
const mockLaunch = jest.fn()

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
  launchGame: async (...args: unknown[]) => mockLaunch(...args),
  launchParameters: (option?: { parameters: string }) =>
    option?.parameters ?? '',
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
  libraryStores: {
    ea: {
      get: () => [{ app_name: 'ea_1', launchUrl: 'origin2://game/launch' }]
    },
    ubisoft: {
      get: () => [{ app_name: 'ubisoft_1', launchUrl: 'uplay://launch/1/0' }]
    }
  }
}))

const logWriter = { logInfo: jest.fn() } as never
beforeEach(() => jest.clearAllMocks())

test('the EA app starts the game, and Zero waits for it', async () => {
  const programs = { folder: 'E:\\Game' }
  mockPrograms.mockReturnValue(programs)
  expect(await new ExternalGame('ea_1', 'ea').launch(logWriter)).toBe(true)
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
  expect(await new ExternalGame('ea_1', 'ea').launch(logWriter)).toBe(true)
  expect(mockWait).not.toHaveBeenCalled()
})

test('a game that is gone is not started', async () => {
  expect(await new ExternalGame('ea_2', 'ea').launch(logWriter)).toBe(false)
  expect(mockOpen).not.toHaveBeenCalled()
})

describe('a game of Ubisoft Connect', () => {
  const game = new ExternalGame('ubisoft_1', 'ubisoft')
  let end = () => {}
  let signal: AbortSignal
  beforeEach(() => {
    mockPrograms.mockReturnValue({ folder: 'E:\\Game' })
    mockWait.mockImplementation(
      async (_programs, _since, stop: AbortSignal) =>
        new Promise<void>((resolve) => {
          signal = stop
          end = resolve
          stop.addEventListener('abort', () => resolve())
        })
    )
  })

  test('is over when it and all that the link started have ended', async () => {
    mockLaunch.mockResolvedValue(true)
    let isOver = false
    const launch = game.launch(logWriter).then((result) => {
      isOver = true
      return result
    })
    await new Promise(setImmediate)
    // The link has ended, the game has not
    expect(mockLaunch).toHaveBeenCalled()
    expect(isOver).toBe(false)
    end()
    expect(await launch).toBe(true)
  })

  test('starts the chosen way, or the first one', async () => {
    mockLaunch.mockResolvedValue(false)
    await game.launch(logWriter)
    await game.launch(logWriter, { name: 'Multiplayer', parameters: '1' })
    expect(mockLaunch.mock.calls.map((args: unknown[]) => args[3])).toEqual([
      'uplay://launch/1/0',
      'uplay://launch/1/1'
    ])
  })

  test('can be stopped after the link has ended', async () => {
    mockLaunch.mockResolvedValue(true)
    const launch = game.launch(logWriter)
    await new Promise(setImmediate)
    await game.stop()
    expect(signal.aborted).toBe(true)
    await launch
  })

  test('is not awaited when it was not started', async () => {
    mockLaunch.mockResolvedValue(false)
    expect(await game.launch(logWriter)).toBe(false)
    expect(signal.aborted).toBe(true)
    mockLaunch.mockRejectedValue(new Error('Aborted'))
    await expect(game.launch(logWriter)).rejects.toThrow('Aborted')
    expect(signal.aborted).toBe(true)
  })
})
