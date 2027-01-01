import { readFileSync, rmSync } from 'graceful-fs'
import { logError, logInfo, LogPrefix, logWarning } from 'backend/logger'
import { GOGLoginData } from 'common/types'
import { configStore } from './electronStores'
import { isOnline } from '../../online_monitor'
import { GOGCredentials, StoredCredentials, UserData } from 'common/types/gog'
import { libraryManagerMap } from '../index'
import { axiosClient, clearCache, clearStoreSession } from 'backend/utils'
import { redactJson } from 'backend/utils/text'
import { gogdlAuthConfig } from './constants'

const GALAXY_CLIENT_ID = '46899977096215655'

const authLogSanitizer = redactJson(
  'access_token',
  'session_id',
  'refresh_token',
  'user_id'
)

export class GOGUser {
  static async login(
    code: string
    // TODO: Write types for this
  ): Promise<{
    status: 'done' | 'error'
    data?: UserData
  }> {
    logInfo('Logging using GOG credentials', LogPrefix.Gog)

    // Gets token from GOG basaed on authorization code
    const { stdout } = await libraryManagerMap['gog'].runRunnerCommand(
      ['auth', '--code', code],
      {
        abortId: 'gogdl-auth',
        logSanitizer: authLogSanitizer
      }
    )

    try {
      const data: GOGLoginData = JSON.parse(stdout.trim())
      if (data?.error) {
        return { status: 'error' }
      }
    } catch (err) {
      logError(
        ['GOG login failed to parse the output of gogdl:', err],
        LogPrefix.Gog
      )
      return { status: 'error' }
    }
    logInfo('Login Successful', LogPrefix.Gog)
    this.credentials = undefined
    configStore.set('isLoggedIn', true)
    const userDetails = await this.getUserDetails()
    return { status: 'done', data: userDetails }
  }

  public static async getUserDetails(): Promise<UserData | undefined> {
    if (!isOnline()) {
      logError('Unable to login information, Zero offline', LogPrefix.Gog)
      return
    }
    logInfo('Checking if login is valid', LogPrefix.Gog)
    if (!this.isLoggedIn()) {
      logWarning('User is not logged in', LogPrefix.Gog)
      return
    }
    const user = await this.getCredentials()
    if (!user) {
      logError("No credentials, can't get login information", LogPrefix.Gog)
      return
    }
    const response = await axiosClient
      .get(`https://users.gog.com/users/${user.user_id}`, {
        headers: {
          Authorization: `Bearer ${user.access_token}`
        }
      })
      .catch((error) => {
        logError(['Error getting login information', error], LogPrefix.Gog)
      })

    if (!response) {
      return
    }

    const data: UserData = { ...response.data, user_id: user.user_id }

    configStore.set('userData', data)
    logInfo('Saved username to config file', LogPrefix.Gog)

    return data
  }
  // Each request for the token starts gogdl, so requests which come shortly
  // after each other share one answer
  private static credentials?: Promise<GOGCredentials | undefined>
  private static credentialsTime = 0

  /**
   * Loads user credentials from config
   * if needed refreshes token and returns new credentials
   * @returns user credentials
   */
  public static async getCredentials(): Promise<GOGCredentials | undefined> {
    if (!this.isLoggedIn()) return
    if (!isOnline()) {
      logWarning('Unable to get credentials - app is offline', {
        prefix: LogPrefix.Gog
      })
      return
    }
    if (!this.credentials || Date.now() - this.credentialsTime > 60_000) {
      const request = this.requestCredentials()
      this.credentials = request
      this.credentialsTime = Date.now()
      const forgetFailure = (credentials?: GOGCredentials) => {
        if (!credentials?.access_token && this.credentials === request) {
          this.credentials = undefined
        }
      }
      request.then(forgetFailure, () => forgetFailure())
    }
    return this.credentials
  }

  /** What gogdl wrote, for Comet. Works offline too, with an old token */
  public static async getStoredCredentials(): Promise<StoredCredentials> {
    const read = () =>
      (
        JSON.parse(readFileSync(gogdlAuthConfig, 'utf-8')) as Record<
          string,
          StoredCredentials
        >
      )[GALAXY_CLIENT_ID]
    const { loginTime, expires_in } = read()
    if (Date.now() / 1000 >= loginTime + expires_in) await this.getCredentials()
    return read()
  }

  private static async requestCredentials() {
    const { stdout } = await libraryManagerMap['gog'].runRunnerCommand(
      ['auth'],
      {
        abortId: 'gogdl-get-credentials',
        logSanitizer: authLogSanitizer
      }
    )
    try {
      return JSON.parse(stdout) as GOGCredentials | undefined
    } catch (error) {
      logError(['Error getting GOG credentials:', error])
      return undefined
    }
  }

  public static logout() {
    this.credentials = undefined
    clearCache('gog')
    configStore.clear()
    rmSync(gogdlAuthConfig, { force: true })
    void clearStoreSession('gog')
    logInfo('Logging user out', LogPrefix.Gog)
  }

  public static isLoggedIn() {
    return configStore.get_nodefault('isLoggedIn') || false
  }
}
