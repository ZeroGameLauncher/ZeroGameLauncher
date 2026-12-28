import { wait } from 'backend/utils/with_timeout'
import { app } from 'electron'
import {
  isAxiosError,
  type AxiosRequestConfig,
  type AxiosResponse
} from 'axios'
import { logDebug, logError, logWarning, LogPrefix } from 'backend/logger'
import { axiosClient } from 'backend/utils'
import { httpStatus, summarizeError } from 'backend/utils/text'
import { REPO_URL } from 'common/utils'

const REQUESTS_PER_WINDOW = 30
const WINDOW_MS = 60_000
const DEFAULT_RETRY_AFTER_MS = WINDOW_MS

export class PCGamingWikiRateLimitedError extends Error {
  constructor(readonly retryAt: number) {
    super(`PCGamingWiki asked to wait until ${new Date(retryAt).toISOString()}`)
    this.name = 'PCGamingWikiRateLimitedError'
  }
}

export class RequestLimiter {
  private readonly sentAt: number[] = []
  private blockedUntil = 0
  private queue: Promise<void> = Promise.resolve()

  async acquire(): Promise<void> {
    const turn = this.queue.then(async () => this.takeSlot())
    this.queue = turn.catch(() => undefined)
    return turn
  }

  blockUntil(timestamp: number) {
    this.blockedUntil = Math.max(this.blockedUntil, timestamp)
  }

  private async takeSlot(): Promise<void> {
    for (;;) {
      const now = Date.now()
      if (this.blockedUntil > now) {
        throw new PCGamingWikiRateLimitedError(this.blockedUntil)
      }

      while (this.sentAt.length && now - this.sentAt[0] >= WINDOW_MS) {
        this.sentAt.shift()
      }

      if (this.sentAt.length < REQUESTS_PER_WINDOW) {
        this.sentAt.push(now)
        return
      }

      await wait(WINDOW_MS - (now - this.sentAt[0]))
    }
  }
}

export function parseRetryAfter(
  header: unknown,
  now = Date.now()
): number | null {
  if (typeof header !== 'string' || header.trim() === '') return null

  if (/^\s*-?\d+(\.\d+)?\s*$/.test(header)) {
    const seconds = Number(header)
    return seconds >= 0 ? now + seconds * 1000 : null
  }

  const date = Date.parse(header)
  return Number.isNaN(date) ? null : Math.max(date, now)
}

const userAgent = `ZeroGameLauncher/${app.getVersion()} (${REPO_URL}) Electron/${process.versions.electron}`

const limiter = new RequestLimiter()
// AppleGamingWiki is a separate MediaWiki install with its own limits, but the
// same etiquette applies: identify the app and stay well below their cap.
const appleGamingWikiLimiter = new RequestLimiter()

async function throttledGet<T>(
  requestLimiter: RequestLimiter,
  url: string,
  config?: AxiosRequestConfig
): Promise<AxiosResponse<T>> {
  await requestLimiter.acquire()

  try {
    return await axiosClient.get<T>(url, {
      ...config,
      headers: { 'User-Agent': userAgent, ...config?.headers }
    })
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 429) {
      const now = Date.now()
      requestLimiter.blockUntil(
        parseRetryAfter(error.response.headers['retry-after'], now) ??
          now + DEFAULT_RETRY_AFTER_MS
      )
    }
    throw error
  }
}

export async function pcgwGet<T>(
  url: string,
  config?: AxiosRequestConfig
): Promise<AxiosResponse<T>> {
  return throttledGet<T>(limiter, url, config)
}

export async function agwGet<T>(
  url: string,
  config?: AxiosRequestConfig
): Promise<AxiosResponse<T>> {
  return throttledGet<T>(appleGamingWikiLimiter, url, config)
}

/**
 * Being blocked or rate limited by a wiki is an expected condition on some
 * networks and happens for every game, so a full stack trace per lookup only
 * floods the log. Warns once per session and keeps the details at debug.
 */
export function wikiFailureLogger(wiki: string, skipped: string) {
  let blockedWarningLogged = false

  return (title: string, error: unknown) => {
    const status = httpStatus(error)
    if (status !== 403 && status !== 429) {
      logError(
        [
          `Was not able to get ${wiki} data for ${title}: ${summarizeError(error)}`,
          error
        ],
        LogPrefix.ExtraGameInfo
      )
    } else if (blockedWarningLogged) {
      logDebug(
        `${wiki} still refusing ${title} (HTTP ${status})`,
        LogPrefix.ExtraGameInfo
      )
    } else {
      blockedWarningLogged = true
      logWarning(
        `${wiki} is refusing requests (HTTP ${status}); its ${skipped} will be skipped`,
        LogPrefix.ExtraGameInfo
      )
    }
  }
}
