import { existsSync, readFileSync } from 'graceful-fs'

import { UserInfo } from 'common/types'
import { clearCache, clearStoreSession } from '../../utils'
import { logError, logWarning, LogPrefix } from 'backend/logger'
import { userInfo as user } from 'os'
import { libraryManagerMap } from '..'
import { configStore } from 'backend/constants/key_value_stores'
import { redactJson } from 'backend/utils/text'
import { legendaryUserInfo } from './constants'

export class LegendaryUser {
  public static async login(
    authorizationCode: string
  ): Promise<{ status: 'done' | 'failed'; data: UserInfo | undefined }> {
    let failure: string | undefined
    try {
      const res = await libraryManagerMap['legendary'].runRunnerCommand(
        ['auth', '--code', authorizationCode],
        { abortId: 'legendary-login', logMessagePrefix: 'Logging in' }
      )
      if (res.stderr.includes('ERROR: Logging in ')) failure = res.stderr
      else if (res.error || res.abort) failure = res.error ?? 'abort by user'
    } catch (error) {
      failure = `${error}`
    }

    if (failure) {
      logError(
        ['Failed to login with Legendary:', failure],
        LogPrefix.Legendary
      )
      return { status: 'failed', data: undefined }
    }
    return { status: 'done', data: this.getUserInfo() }
  }

  public static async logout() {
    const res = await libraryManagerMap['legendary'].runRunnerCommand(
      ['auth', '--delete'],
      {
        abortId: 'legendary-logout',
        logMessagePrefix: 'Logging out'
      }
    )

    if (res.error || res.abort) {
      logError(
        ['Failed to logout:', res.error ?? 'abort by user'],
        LogPrefix.Legendary
      )
      return
    }

    await clearStoreSession('epic')
    configStore.delete('userInfo')
    clearCache('legendary')
  }

  public static isLoggedIn() {
    return existsSync(legendaryUserInfo)
  }

  public static async getAuthToken(
    forceRefresh = false
  ): Promise<{ accessToken: string; accountId: string } | undefined> {
    const readToken = () => {
      try {
        const data = JSON.parse(readFileSync(legendaryUserInfo, 'utf-8')) as {
          access_token?: string
          account_id?: string
          expires_at?: string
        }

        if (!data.access_token || !data.account_id) {
          return
        }

        return {
          accessToken: data.access_token,
          accountId: data.account_id,
          expiresAt: data.expires_at
        }
      } catch (error) {
        logWarning(
          ['Unable to read Legendary token:', error],
          LogPrefix.Legendary
        )
        return
      }
    }

    let token = readToken()
    if (!token) {
      return
    }

    const expiresAt = token.expiresAt ? new Date(token.expiresAt).getTime() : 0
    const expiresSoon = !expiresAt || expiresAt - Date.now() < 60 * 1000

    if (forceRefresh || expiresSoon) {
      try {
        const res = await libraryManagerMap['legendary'].runRunnerCommand(
          ['get-token', '--bearer', '--json'],
          {
            abortId: 'legendary-get-token',
            logMessagePrefix: 'Refreshing login token',
            logSanitizer: redactJson('access_token', 'account_id')
          }
        )

        if (res.error || res.abort) {
          logWarning(
            [
              'Failed to refresh Legendary token:',
              res.error ?? 'abort by user'
            ],
            LogPrefix.Legendary
          )
        }
      } catch (error) {
        logWarning(
          ['Failed to refresh Legendary token:', error],
          LogPrefix.Legendary
        )
      }

      token = readToken()
      if (!token) {
        return
      }
    }

    return { accessToken: token.accessToken, accountId: token.accountId }
  }

  public static getUserInfo(): UserInfo | undefined {
    if (!LegendaryUser.isLoggedIn()) {
      configStore.delete('userInfo')
      return
    }
    try {
      const userInfoContent = readFileSync(legendaryUserInfo).toString()
      const userInfoObject = JSON.parse(userInfoContent)
      const info: UserInfo = {
        account_id: userInfoObject.account_id,
        displayName: userInfoObject.displayName,
        user: user().username
      }
      configStore.set('userInfo', info)
      return info
    } catch (error) {
      logError(
        [`User info file corrupted, check ${legendaryUserInfo}. Error:`, error],
        LogPrefix.Legendary
      )
      return
    }
  }
}
