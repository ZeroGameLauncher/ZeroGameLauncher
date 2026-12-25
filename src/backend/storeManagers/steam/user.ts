import type { ChildProcess } from 'child_process'
import { logError, logInfo, LogPrefix, logWarning } from 'backend/logger'
import { clearCache } from 'backend/utils'
import { sendFrontendMessage } from 'backend/ipc'
import { callAbortController } from 'backend/utils/aborthandler'
import { SteamAccount, SteamLoginData } from 'common/types/steam'
import {
  runAurelia,
  runAureliaCommand,
  parseAureliaJson,
  makeAureliaQrHandler,
  makeAureliaLoginHandler,
  AureliaError,
  hasAureliaSession
} from './aurelia'
import type { AureliaAccount } from './aurelia_types'
import { configStore } from './electronStores'
import { describeError } from './utils'
import { notifyRecentGamesChanged } from 'backend/recent_games'

const QR_LOGIN_ABORT_ID = 'steam-qr-login'
const LOGIN_ABORT_ID = 'steam-login'

function isCancellationError(message: string): boolean {
  return /\b(cancelled|canceled|FileNotFound|Expired)\b/i.test(message)
}

/** How long a QR `cancel` may take. */
const QR_CANCEL_GRACE_MS = 3_000

/** Frontend error code for a QR outcome. */
function qrErrorCode(error: AureliaError): string | undefined {
  switch (error.kind) {
    case 'cancelled':
    case 'input_closed':
      return 'cancelled'
    case 'login_denied':
      return 'denied'
    case 'login_expired':
    case 'timeout':
      return 'expired'
    case 'offline':
    case 'network_timeout':
      return 'offline'
    default:
      return undefined
  }
}

type LoginResult = { status: 'done' | 'error'; error?: string }

function loginFailed(name: string, error: unknown): LoginResult {
  const known = error instanceof AureliaError ? error : undefined
  const message = known ? known.message : String(error)
  if (known?.aborted || isCancellationError(message)) {
    logInfo(`${name} cancelled`, LogPrefix.Steam)
    return { status: 'error', error: 'cancelled' }
  }
  logError([`${name} failed`, message], LogPrefix.Steam)
  return { status: 'error', error: message }
}

function loginEnded(name: string, loggedIn: boolean | undefined): LoginResult {
  if (!loggedIn) {
    logError(`${name} did not succeed`, LogPrefix.Steam)
    return { status: 'error', error: 'Login was not successful' }
  }
  logInfo(`${name} successful`, LogPrefix.Steam)
  configStore.set('isLoggedIn', true)
  return { status: 'done' }
}

function forgetAccount() {
  configStore.delete('isLoggedIn')
  configStore.delete('username')
}

export class SteamUser {
  /**
   * login process
   */
  private static loginProcess: ChildProcess | null = null

  /** Running QR login, for `cancel`. */
  private static qrProcess: ChildProcess | null = null

  /**
   * Signs in with a username and password {@link submitGuardCode}
   */
  static async login(credentials: SteamLoginData): Promise<LoginResult> {
    logInfo('Logging in to Steam through Aurelia', LogPrefix.Steam)

    const { username, password } = credentials
    if (!username || !password) {
      return {
        status: 'error',
        error: 'A username and password are required'
      }
    }

    const onLoginEvent = makeAureliaLoginHandler((event) => {
      if (event.event === 'awaiting_confirmation') {
        sendFrontendMessage('steamLoginStatus', {
          state: 'awaiting_confirmation',
          message: event.message
        })
      } else if (event.event === 'guard_required') {
        sendFrontendMessage('steamGuardRequired', event.type ?? 'device')
      }
    })

    this.loginProcess = null
    try {
      const res = await runAureliaCommand(
        ['login', '-u', username, '-p', password, '--json'],
        {
          abortId: LOGIN_ABORT_ID,
          onOutput: (data, child) => {
            this.loginProcess = child
            onLoginEvent(data)
          }
        }
      )
      const { logged_in } = parseAureliaJson<{ logged_in?: boolean }>(res)
      return loginEnded('Steam login', logged_in)
    } catch (error) {
      return loginFailed('Steam login', error)
    } finally {
      this.loginProcess = null
    }
  }

  /**
   * Feeds a Steam Guard code to the login
   */
  static submitGuardCode(code: string): void {
    const child = this.loginProcess
    if (!child?.stdin?.writable) {
      logWarning(
        'No pending Steam login to receive the Steam Guard code',
        LogPrefix.Steam
      )
      return
    }
    child.stdin.write(`${code.trim()}\n`)
  }

  static async loginQr(): Promise<LoginResult> {
    logInfo('Logging in to Steam through Aurelia (QR code)', LogPrefix.Steam)

    const onQr = makeAureliaQrHandler(
      (url) => sendFrontendMessage('steamQrChallenge', url),
      () => sendFrontendMessage('steamQrScanned')
    )
    this.qrProcess = null
    try {
      const res = await runAureliaCommand(['login', '--qr', '--json'], {
        abortId: QR_LOGIN_ABORT_ID,
        onOutput: (data, child) => {
          this.qrProcess = child
          onQr(data)
        }
      })
      // Last line: `result` (v0.1.41+) or `logged_in`.
      const result = parseAureliaJson<{
        logged_in?: boolean
        event?: string
        ok?: boolean
      }>(res)
      return loginEnded(
        'Steam QR login',
        result.event === 'result' ? result.ok === true : result.logged_in
      )
    } catch (error) {
      // Typed outcome from v0.1.41 on.
      const code =
        error instanceof AureliaError && !error.aborted
          ? qrErrorCode(error)
          : undefined
      if (code) {
        logInfo(`Steam QR login ended: ${code}`, LogPrefix.Steam)
        return { status: 'error', error: code }
      }
      return loginFailed('Steam QR login', error)
    } finally {
      this.qrProcess = null
    }
  }

  static cancelQrLogin(): void {
    const child = this.qrProcess
    if (!child?.stdin?.writable) {
      callAbortController(QR_LOGIN_ABORT_ID)
      return
    }
    // Lets Aurelia drop Steam's auth session.
    child.stdin.write('cancel\n')
    setTimeout(() => {
      // Older Aurelia ignores `cancel`.
      if (this.qrProcess === child) callAbortController(QR_LOGIN_ABORT_ID)
    }, QR_CANCEL_GRACE_MS)
  }

  private static async getAccount(): Promise<AureliaAccount | undefined> {
    // No session: don't start Aurelia
    if (!hasAureliaSession()) return undefined
    try {
      return await runAurelia<AureliaAccount>(['account'])
    } catch {
      // `account` needs a live client session
      try {
        const health = await runAurelia<{
          logged_in?: boolean
          account?: string | null
          steam_id?: string | number | null
        }>(['login', '--health'])
        if (health.account) {
          return {
            steam_id: health.steam_id ?? '',
            account_name: health.account
          }
        }
      } catch {
        // Aurelia can't be asked, which says nothing about the session
        const username = configStore.get_nodefault('username')
        if (username) return { steam_id: '', account_name: username }
      }
      return undefined
    }
  }

  public static async getUserDetails(): Promise<
    { username: string } | undefined
  > {
    const [account] = await this.getAccounts()
    if (!account) {
      logWarning('User is not logged in', LogPrefix.Steam)
      return
    }
    return { username: account.username }
  }

  public static async getAccounts(): Promise<SteamAccount[]> {
    const account = await this.getAccount()
    if (!account) {
      forgetAccount()
      return []
    }
    // Prefer the public persona
    const username = account.persona_name || account.account_name
    // Heals sessions predating the flag
    configStore.set('isLoggedIn', true)
    configStore.set('username', username)
    return [{ steamId: String(account.steam_id), username }]
  }

  public static async logout(): Promise<void> {
    try {
      await runAurelia(['logout'])
    } catch (error) {
      logWarning(['Steam logout failed', describeError(error)], LogPrefix.Steam)
    }
    clearCache('steam')
    forgetAccount()
    notifyRecentGamesChanged()
    logInfo('Logging user out from Steam', LogPrefix.Steam)
  }

  public static async isLoggedIn(): Promise<boolean> {
    return (await this.getAccount()) !== undefined
  }
}
