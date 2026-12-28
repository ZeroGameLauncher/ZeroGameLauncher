import { SteamUser } from '../user'
import { hasAureliaSession, runAurelia } from '../aurelia'

const mockForget = jest.fn<void, [string]>()
const mockUsername = jest.fn<string | undefined, []>()

jest.mock('../aurelia', () => ({
  AureliaError: class extends Error {},
  hasAureliaSession: jest.fn(),
  runAurelia: jest.fn(),
  runAureliaCommand: jest.fn(),
  parseAureliaJson: jest.fn(),
  makeAureliaQrHandler: jest.fn(),
  makeAureliaLoginHandler: jest.fn()
}))
jest.mock('../electronStores', () => ({
  configStore: {
    get_nodefault: () => mockUsername(),
    set: jest.fn(),
    delete: (key: string) => {
      mockForget(key)
    }
  }
}))
jest.mock('backend/logger', () => ({
  logError: jest.fn(),
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Steam: 'Steam' }
}))
jest.mock('backend/utils', () => ({ clearCache: jest.fn() }))
jest.mock('backend/ipc', () => ({ sendFrontendMessage: jest.fn() }))
jest.mock('backend/utils/aborthandler', () => ({
  callAbortController: jest.fn()
}))
jest.mock('backend/recent_games', () => ({
  notifyRecentGamesChanged: jest.fn()
}))

const session = hasAureliaSession as jest.MockedFunction<
  typeof hasAureliaSession
>
const run = runAurelia as jest.MockedFunction<typeof runAurelia>

describe('Steam account checks', () => {
  it('never starts Aurelia without a session', async () => {
    session.mockReturnValue(false)

    await expect(SteamUser.getUserDetails()).resolves.toBeUndefined()

    expect(run).not.toHaveBeenCalled()
    expect(mockForget).toHaveBeenCalledWith('isLoggedIn')
  })

  it('asks Aurelia when a session exists', async () => {
    session.mockReturnValue(true)
    run.mockResolvedValueOnce({ account_name: 'gabe' })

    await expect(SteamUser.getUserDetails()).resolves.toEqual({
      username: 'gabe'
    })
    expect(run).toHaveBeenCalledWith(['account'])
  })

  it('keeps the account when Aurelia does not answer', async () => {
    session.mockReturnValue(true)
    mockUsername.mockReturnValue('gabe')
    run.mockRejectedValue(new Error('daemon not ready'))

    await expect(SteamUser.getUserDetails()).resolves.toEqual({
      username: 'gabe'
    })
    expect(mockForget).not.toHaveBeenCalled()
  })

  it('forgets the account once Steam signed it out', async () => {
    session.mockReturnValue(true)
    mockUsername.mockReturnValue('gabe')
    run
      .mockRejectedValueOnce(new Error('not signed in'))
      .mockResolvedValueOnce({ logged_in: false, account: null })

    await expect(SteamUser.getUserDetails()).resolves.toBeUndefined()
    expect(mockForget).toHaveBeenCalledWith('isLoggedIn')
  })
})
