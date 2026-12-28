import { AxiosError, AxiosHeaders } from 'axios'
import {
  PCGamingWikiRateLimitedError,
  RequestLimiter,
  parseRetryAfter
} from '../wiki_client'

function tooManyRequests(retryAfter?: string) {
  const headers = new AxiosHeaders()
  if (retryAfter !== undefined) headers.set('retry-after', retryAfter)
  return new AxiosError('Too Many Requests', '429', undefined, undefined, {
    status: 429,
    statusText: 'Too Many Requests',
    headers,
    config: { headers: new AxiosHeaders() },
    data: null
  })
}

describe('RequestLimiter', () => {
  beforeEach(() => jest.useFakeTimers({ now: 0 }))
  afterEach(() => jest.useRealTimers())

  it('waits for the oldest request to leave the window, in order', async () => {
    const limiter = new RequestLimiter()
    await limiter.acquire()
    jest.setSystemTime(10_000)
    for (let i = 1; i < 30; i++) await limiter.acquire()

    const order: number[] = []
    for (const id of [1, 2]) void limiter.acquire().then(() => order.push(id))
    await jest.advanceTimersByTimeAsync(49_999)
    expect(order).toEqual([])
    await jest.advanceTimersByTimeAsync(1)
    expect(order).toEqual([1])
    await jest.advanceTimersByTimeAsync(10_000)
    expect(order).toEqual([1, 2])
  })

  it('fails fast while blocked and recovers afterwards', async () => {
    const limiter = new RequestLimiter()
    limiter.blockUntil(15_000)
    await expect(limiter.acquire()).rejects.toBeInstanceOf(
      PCGamingWikiRateLimitedError
    )

    jest.setSystemTime(15_000)
    await expect(limiter.acquire()).resolves.toBeUndefined()
  })
})

describe('parseRetryAfter', () => {
  const now = Date.parse('2026-11-28T12:00:00Z')

  it('reads a delay in seconds', () => {
    expect(parseRetryAfter('120', now)).toBe(now + 120_000)
  })

  it('reads an HTTP date', () => {
    expect(parseRetryAfter('Sat, 28 Nov 2026 12:05:00 GMT', now)).toBe(
      now + 5 * 60_000
    )
  })

  it('never returns a time in the past', () => {
    expect(parseRetryAfter('Sat, 28 Nov 2026 11:00:00 GMT', now)).toBe(now)
  })

  it('ignores missing or invalid values', () => {
    expect(parseRetryAfter(undefined, now)).toBeNull()
    expect(parseRetryAfter('', now)).toBeNull()
    expect(parseRetryAfter('soon', now)).toBeNull()
    expect(parseRetryAfter('-5', now)).toBeNull()
  })
})

describe('pcgwGet', () => {
  afterEach(() => jest.restoreAllMocks())

  function loadClient() {
    let loaded:
      | {
          pcgwGet: (typeof import('../wiki_client'))['pcgwGet']
          http: (typeof import('backend/utils'))['axiosClient']
        }
      | undefined
    jest.isolateModules(() => {
      loaded = {
        pcgwGet:
          jest.requireActual<typeof import('../wiki_client')>('../wiki_client')
            .pcgwGet,
        http: jest.requireActual<typeof import('backend/utils')>(
          'backend/utils'
        ).axiosClient
      }
    })
    return loaded!
  }

  it('sends the Zero user agent', async () => {
    const { pcgwGet, http } = loadClient()
    const get = jest
      .spyOn(http, 'get')
      .mockResolvedValueOnce({ data: { ok: true } })

    await pcgwGet('https://www.pcgamingwiki.com/w/api.php?action=query')

    const [url, config] = get.mock.calls[0]
    expect(url).toBe('https://www.pcgamingwiki.com/w/api.php?action=query')
    expect(config?.headers?.['User-Agent']).toMatch(
      /^ZeroGameLauncher\/\S+ \(https:\/\/github\.com\/ZeroGameLauncher\/ZeroGameLauncher\) Electron\/\S+$/
    )
  })

  it('stops sending requests after a 429 until Retry-After passes', async () => {
    const { pcgwGet, http } = loadClient()
    const get = jest
      .spyOn(http, 'get')
      .mockRejectedValueOnce(tooManyRequests('60'))

    await expect(pcgwGet('https://www.pcgamingwiki.com/a')).rejects.toThrow(
      'Too Many Requests'
    )
    await expect(pcgwGet('https://www.pcgamingwiki.com/b')).rejects.toThrow(
      'PCGamingWiki asked to wait'
    )
    expect(get).toHaveBeenCalledTimes(1)
  })
})
