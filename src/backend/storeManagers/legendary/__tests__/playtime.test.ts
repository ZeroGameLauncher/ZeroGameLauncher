import { AxiosError, AxiosResponse } from 'axios'
import 'backend/storeManagers'
import LegendaryLibraryManager from '../library'
import LegendaryGame from '../games'
import {
  EPIC_PLAYTIME_HOST,
  getPlaytimeTotals,
  isRetryableStatus,
  parsePlaytimeTotals,
  postPlaytimeSession
} from '../playtime'
import { epicPlaytimeMachineId, epicPlaytimeSyncQueue } from '../electronStores'

const mockAxiosGet = jest.fn<Promise<{ data?: unknown }>, unknown[]>()
const mockAxiosPut = jest.fn<Promise<{ status: number }>, unknown[]>()
const mockGetAuthToken = jest.fn<
  Promise<{ accessToken: string; accountId: string } | undefined>,
  unknown[]
>()
const mockIsOnline = jest.fn<boolean, []>()
const mockRunOnceWhenOnline = jest.fn<void, [() => unknown]>()

jest.mock('electron')
jest.mock('electron-store')
jest.mock('backend/utils', () => ({
  axiosClient: {
    get: (...args: unknown[]) => mockAxiosGet(...args),
    put: (...args: unknown[]) => mockAxiosPut(...args)
  },
  getFileSize: (bytes: number) => `${bytes} B`
}))
jest.mock('backend/logger', () => ({
  logDebug: jest.fn(),
  logError: jest.fn(),
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Legendary: 'Legendary' }
}))
jest.mock('backend/online_monitor', () => ({
  isOnline: () => mockIsOnline(),
  onConnectivityChange: jest.fn(),
  runOnceWhenOnline: (callback: () => unknown) =>
    mockRunOnceWhenOnline(callback)
}))
jest.mock('../user', () => ({
  LegendaryUser: {
    getAuthToken: (...args: unknown[]) => mockGetAuthToken(...args)
  }
}))

function httpError(status: number) {
  return new AxiosError(
    `HTTP ${status}`,
    'ERR_BAD_REQUEST',
    undefined,
    undefined,
    { status } as AxiosResponse
  )
}

const playedSession = (appName: string) => ({
  appName,
  startTime: '2026-01-02T03:04:05.000Z',
  endTime: '2026-01-02T04:05:06.000Z'
})

const auth = { accessToken: 'access-token', accountId: 'account-id' }

beforeEach(() => {
  epicPlaytimeSyncQueue.delete('queue')
  epicPlaytimeMachineId.delete('machineId')
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('parsePlaytimeTotals', () => {
  test('converts seconds to whole minutes', () => {
    expect(
      parsePlaytimeTotals([
        { accountId: 'a', artifactId: 'Fortnite', totalTime: 68363 },
        { accountId: 'a', artifactId: 'Other', totalTime: 59 }
      ])
    ).toEqual({ Fortnite: 1139, Other: 0 })
  })

  test('ignores malformed entries', () => {
    expect(
      parsePlaytimeTotals([
        null,
        undefined,
        { artifactId: 42, totalTime: 100 },
        { artifactId: 'Missing' },
        { artifactId: 'Text', totalTime: '100' },
        { artifactId: 'Negative', totalTime: -10 },
        { accountId: 'a', artifactId: 'Valid', totalTime: 120 }
      ])
    ).toEqual({ Valid: 2 })
  })

  test('returns an empty map for non-array payloads', () => {
    expect(parsePlaytimeTotals(undefined)).toEqual({})
    expect(parsePlaytimeTotals({})).toEqual({})
  })
})

describe('isRetryableStatus', () => {
  test('retries network errors, 401, 429 and 5xx', () => {
    expect(isRetryableStatus(undefined)).toBe(true)
    expect(isRetryableStatus(401)).toBe(true)
    expect(isRetryableStatus(429)).toBe(true)
    expect(isRetryableStatus(500)).toBe(true)
    expect(isRetryableStatus(503)).toBe(true)
  })

  test('does not retry other 4xx responses', () => {
    expect(isRetryableStatus(400)).toBe(false)
    expect(isRetryableStatus(404)).toBe(false)
  })
})

describe('getPlaytimeTotals', () => {
  beforeEach(() => {
    mockAxiosGet.mockResolvedValue({
      data: [{ artifactId: 'Artifact', totalTime: 7200 }]
    })
  })

  test('requests the playtime endpoint with a bearer token', async () => {
    await expect(getPlaytimeTotals('token', 'account-api')).resolves.toEqual({
      Artifact: 120
    })

    expect(mockAxiosGet).toHaveBeenCalledWith(
      `${EPIC_PLAYTIME_HOST}/library/api/public/playtime/account/account-api/all`,
      { headers: { Authorization: 'Bearer token' } }
    )
  })
})

describe('postPlaytimeSession', () => {
  test('returns the HTTP status of the PUT', async () => {
    mockAxiosPut.mockResolvedValue({ status: 204 })
    const body = {
      machineId: 'machine-id',
      artifactId: 'Artifact',
      startTime: '2026-01-02T03:04:05.000Z',
      endTime: '2026-01-02T04:05:06.000Z',
      startSegment: true,
      endSegment: true
    }

    await expect(
      postPlaytimeSession('token', 'account-post', body)
    ).resolves.toBe(204)

    expect(mockAxiosPut).toHaveBeenCalledWith(
      `${EPIC_PLAYTIME_HOST}/library/api/public/playtime/account/account-post`,
      body,
      {
        headers: {
          Authorization: 'Bearer token',
          'Content-Type': 'application/json'
        }
      }
    )
  })
})

describe('LegendaryLibraryManager playtime', () => {
  const manager = new LegendaryLibraryManager()
  let testAccount = 0

  beforeEach(() => {
    testAccount += 1
    mockIsOnline.mockReturnValue(true)
    mockGetAuthToken.mockResolvedValue({
      accessToken: 'access-token',
      accountId: `account-${testAccount}`
    })
  })

  test('maps the matched artifact to minutes', async () => {
    mockAxiosGet.mockResolvedValue({
      data: [
        { artifactId: 'OtherGame', totalTime: 600 },
        { artifactId: 'PlayedGame', totalTime: 3600 }
      ]
    })

    await expect(manager.getEpicPlaytime('PlayedGame')).resolves.toBe(60)
  })

  test.each([
    ['missing from the response', 'OtherGame', 600],
    ['played for less than a minute', 'ShortGame', 30]
  ])('knows nothing of a game %s', async (_name, artifactId, totalTime) => {
    mockAxiosGet.mockResolvedValue({ data: [{ artifactId, totalTime }] })
    await expect(manager.getEpicPlaytime('ShortGame')).resolves.toBe(undefined)
  })

  test('refreshes the token once and retries on 401', async () => {
    mockAxiosGet.mockRejectedValueOnce(httpError(401)).mockResolvedValueOnce({
      data: [{ artifactId: 'RetriedGame', totalTime: 7200 }]
    })

    await expect(manager.getEpicPlaytime('RetriedGame')).resolves.toBe(120)
    expect(mockGetAuthToken).toHaveBeenCalledTimes(2)
    expect(mockGetAuthToken).toHaveBeenLastCalledWith(true)
    expect(mockAxiosGet).toHaveBeenCalledTimes(2)
  })

  test('caches totals so a second read does not hit the network', async () => {
    mockAxiosGet.mockResolvedValue({
      data: [{ artifactId: 'CachedGame', totalTime: 1800 }]
    })

    await expect(manager.getEpicPlaytime('CachedGame')).resolves.toBe(30)
    await expect(manager.getEpicPlaytime('CachedGame')).resolves.toBe(30)

    expect(mockAxiosGet).toHaveBeenCalledTimes(1)
  })

  test('does nothing while offline', async () => {
    mockIsOnline.mockReturnValue(false)

    await expect(manager.getEpicPlaytime('AnyGame')).resolves.toBe(undefined)
    expect(mockAxiosGet).not.toHaveBeenCalled()
    expect(mockGetAuthToken).not.toHaveBeenCalled()
  })

  test('refreshes the token and retries when posting receives a 401', async () => {
    mockAxiosPut
      .mockRejectedValueOnce(httpError(401))
      .mockResolvedValueOnce({ status: 204 })

    await expect(
      manager.postEpicPlaytimeSession(playedSession('PostedGame'))
    ).resolves.toBe(204)
    expect(mockGetAuthToken).toHaveBeenLastCalledWith(true)
  })

  test('returns nothing when the post fails without a status', async () => {
    mockAxiosPut.mockRejectedValue(new AxiosError('timeout', 'ETIMEDOUT'))

    await expect(
      manager.postEpicPlaytimeSession(playedSession('PostedGame'))
    ).resolves.toBeUndefined()
  })

  test('sync drops non-retryable sessions and keeps retryable ones', async () => {
    mockGetAuthToken.mockResolvedValue(auth)
    const queue = [
      {
        session: playedSession('Rejected'),
        accountId: auth.accountId
      },
      {
        session: playedSession('RetryLater'),
        accountId: auth.accountId
      }
    ]
    epicPlaytimeSyncQueue.set('queue', queue)

    const post = jest.spyOn(manager, 'postEpicPlaytimeSession')
    post.mockResolvedValueOnce(400)
    post.mockResolvedValueOnce(500)

    await manager.syncQueuedEpicPlaytime()

    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([queue[1]])
  })

  test('sync drops sessions queued for another account', async () => {
    mockGetAuthToken.mockResolvedValue({
      accessToken: 'access-token',
      accountId: 'current-account'
    })
    epicPlaytimeSyncQueue.set('queue', [
      {
        session: playedSession('OtherAccount'),
        accountId: 'other-account'
      }
    ])

    const post = jest.spyOn(manager, 'postEpicPlaytimeSession')

    await manager.syncQueuedEpicPlaytime()

    expect(post).not.toHaveBeenCalled()
    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([])
  })

  test('sync posts sessions queued without an account', async () => {
    mockGetAuthToken.mockResolvedValue({
      accessToken: 'access-token',
      accountId: 'current-account'
    })
    epicPlaytimeSyncQueue.set('queue', [
      {
        session: playedSession('Legacy')
      }
    ])
    mockAxiosPut.mockResolvedValue({ status: 204 })

    await manager.syncQueuedEpicPlaytime()

    expect(mockAxiosPut).toHaveBeenCalledWith(
      `${EPIC_PLAYTIME_HOST}/library/api/public/playtime/account/current-account`,
      expect.anything(),
      expect.anything()
    )
    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([])
  })

  test('sync keeps the queue untouched while offline', async () => {
    mockIsOnline.mockReturnValue(false)
    const item = {
      session: playedSession('Queued')
    }
    epicPlaytimeSyncQueue.set('queue', [item])

    await manager.syncQueuedEpicPlaytime()

    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([item])
  })
})

describe('LegendaryGame.updateEpicPlaytime', () => {
  const game = new LegendaryGame('PlayedApp')
  const start = new Date('2026-01-02T03:04:05.000Z')
  const end = new Date('2026-01-02T04:05:06.000Z')

  beforeEach(() => {
    mockIsOnline.mockReturnValue(true)
    mockGetAuthToken.mockResolvedValue(auth)
  })

  test('skips sessions shorter than a minute', async () => {
    await game.updateEpicPlaytime(start, new Date(start.getTime() + 30 * 1000))

    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([])
    expect(mockAxiosPut).not.toHaveBeenCalled()
    expect(mockGetAuthToken).not.toHaveBeenCalled()
  })

  test('posts a session and stores nothing on success', async () => {
    mockAxiosPut.mockResolvedValue({ status: 204 })

    await game.updateEpicPlaytime(start, end)

    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([])
    expect(mockAxiosPut).toHaveBeenCalledWith(
      `${EPIC_PLAYTIME_HOST}/library/api/public/playtime/account/account-id`,
      {
        machineId: epicPlaytimeMachineId.get('machineId'),
        artifactId: 'PlayedApp',
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        startSegment: true,
        endSegment: true
      },
      expect.anything()
    )
    expect(epicPlaytimeMachineId.get('machineId')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    )
  })

  test('queues the session when offline', async () => {
    mockIsOnline.mockReturnValue(false)

    await game.updateEpicPlaytime(start, end)

    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([
      {
        session: {
          appName: 'PlayedApp',
          startTime: start.toISOString(),
          endTime: end.toISOString()
        }
      }
    ])
    expect(mockRunOnceWhenOnline).toHaveBeenCalled()
    expect(mockGetAuthToken).not.toHaveBeenCalled()
    expect(mockAxiosPut).not.toHaveBeenCalled()
  })

  test('queues the session when the post is retryable', async () => {
    mockAxiosPut.mockRejectedValue(httpError(500))

    await game.updateEpicPlaytime(start, end)

    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([
      {
        session: {
          appName: 'PlayedApp',
          startTime: start.toISOString(),
          endTime: end.toISOString()
        },
        accountId: auth.accountId
      }
    ])
  })

  test('drops the session when the post is rejected', async () => {
    mockAxiosPut.mockRejectedValue(httpError(400))

    await game.updateEpicPlaytime(start, end)

    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([])
  })

  test('queues the session without an account when no token is available', async () => {
    mockGetAuthToken.mockResolvedValue(undefined)

    await game.updateEpicPlaytime(start, end)

    expect(epicPlaytimeSyncQueue.get('queue', [])).toEqual([
      {
        session: {
          appName: 'PlayedApp',
          startTime: start.toISOString(),
          endTime: end.toISOString()
        }
      }
    ])
    expect(mockAxiosPut).not.toHaveBeenCalled()
  })
})
