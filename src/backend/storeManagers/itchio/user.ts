import { createHash, randomBytes } from 'crypto'

import { LogPrefix, logError, logInfo, logWarning } from 'backend/logger'
import {
  ITCHIO_OAUTH_REDIRECT_URI,
  ItchioOAuthCodeData,
  ItchioOAuthLoginData,
  ItchioRegisterData,
  ItchioUserData
} from 'common/types/itchio'

import { getClient } from './butlerd'
import { configStore } from './electronStores'

/**
 * butlerd Profile shape (subset). The daemon returns `id`, `user`, and
 * `last_connected`; we only care about `id` (to call UseSavedLogin /
 * Forget later) and `user`.
 */
interface ButlerdProfile {
  id: number
  user: ItchioUserData
}

interface ProfileResult {
  profile: ButlerdProfile
}

interface ProfileListResult {
  profiles: ButlerdProfile[]
}

const OAUTH_CLIENT_ID = '85252daf268d27fbefac93e1ac462bfd'
const OAUTH_SCOPE = 'itch'
const OAUTH_AUTHORIZE_URL = 'https://itch.io/user/oauth'

const OAUTH_FLOW_TTL_MS = 10 * 60 * 1000

interface PendingOAuthFlow {
  codeVerifier: string
  createdAt: number
}

const pendingOAuthFlows = new Map<string, PendingOAuthFlow>()
const MAX_PENDING_OAUTH_FLOWS = 10

interface LoginResult {
  status: 'done' | 'failed'
  user: ItchioUserData | undefined
}

const failed: LoginResult = { status: 'failed', user: undefined }

const reason = (error: unknown) => (error as Error).message

function saveProfile({ id, user }: ButlerdProfile): ItchioUserData {
  configStore.set('profileId', id)
  configStore.set('userData', user)
  return user
}

async function loginWith(
  method: string,
  params: unknown
): Promise<LoginResult> {
  try {
    const client = getClient()
    const { profile } = await client.call<ProfileResult>(method, params)
    const user = saveProfile(profile)
    logInfo(`itch.io login succeeded as ${user.username}`, LogPrefix.Itchio)
    return { status: 'done', user }
  } catch (err) {
    logError(['itch.io login failed:', reason(err)], LogPrefix.Itchio)
    return failed
  }
}

export class ItchioUser {
  static getOAuthUrl(): ItchioOAuthLoginData {
    const codeVerifier = randomBytes(32).toString('base64url')
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url')
    const state = randomBytes(32).toString('base64url')

    // Oldest first
    for (const [key, { createdAt }] of pendingOAuthFlows) {
      if (
        Date.now() - createdAt > OAUTH_FLOW_TTL_MS ||
        pendingOAuthFlows.size >= MAX_PENDING_OAUTH_FLOWS
      ) {
        pendingOAuthFlows.delete(key)
      }
    }
    pendingOAuthFlows.set(state, { codeVerifier, createdAt: Date.now() })

    const params = new URLSearchParams({
      client_id: OAUTH_CLIENT_ID,
      scope: OAUTH_SCOPE,
      redirect_uri: ITCHIO_OAUTH_REDIRECT_URI,
      response_type: 'code',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256'
    })

    return { url: `${OAUTH_AUTHORIZE_URL}?${params.toString()}` }
  }

  static async loginWithOAuthCode({
    state,
    code
  }: ItchioOAuthCodeData): Promise<LoginResult> {
    const pending = pendingOAuthFlows.get(state)
    if (!pending || Date.now() - pending.createdAt > OAUTH_FLOW_TTL_MS) {
      logError(
        'itch.io OAuth login without a pending flow, or it expired',
        LogPrefix.Itchio
      )
      pendingOAuthFlows.delete(state)
      return failed
    }
    if (!code) {
      logError(
        'itch.io OAuth callback rejected (missing code)',
        LogPrefix.Itchio
      )
      return failed
    }

    pendingOAuthFlows.delete(state)
    return loginWith('Profile.LoginWithOAuthCode', {
      code,
      codeVerifier: pending.codeVerifier,
      redirectUri: ITCHIO_OAUTH_REDIRECT_URI,
      clientId: OAUTH_CLIENT_ID
    })
  }

  static async login(data: ItchioRegisterData): Promise<LoginResult> {
    const apiKey = data.apiKey?.trim()
    if (!apiKey) {
      logError('itch.io login called without an API key', LogPrefix.Itchio)
      return failed
    }
    return loginWith('Profile.LoginWithAPIKey', { apiKey })
  }

  static async logout(): Promise<void> {
    const profileId = configStore.get_nodefault('profileId')
    if (profileId !== undefined) {
      try {
        const client = getClient()
        await client.call('Profile.Forget', { profileId })
      } catch (err) {
        logWarning(
          ['Profile.Forget failed (continuing):', reason(err)],
          LogPrefix.Itchio
        )
      }
    }
    configStore.delete('userData')
    configStore.delete('profileId')
    configStore.delete('collections')
    logInfo('itch.io session cleared', LogPrefix.Itchio)
  }

  /**
   * Return cached user data, or if butlerd has a saved profile we haven't
   * connected to yet this session, re-establish it via UseSavedLogin and
   * cache the result. Falls back to the locally stored profile on any
   * butlerd failure so the UI remains responsive offline.
   */
  static async getUserData(): Promise<ItchioUserData | undefined> {
    const cached = configStore.get_nodefault('userData')
    const profileId = configStore.get_nodefault('profileId')

    if (cached && profileId !== undefined) {
      // Best-effort refresh; failures don't invalidate the local cache.
      try {
        const client = getClient()
        const { profile } = await client.call<ProfileResult>(
          'Profile.UseSavedLogin',
          { profileId }
        )
        return saveProfile(profile)
      } catch (err) {
        logWarning(
          [
            'itch.io Profile.UseSavedLogin failed, using cached user:',
            reason(err)
          ],
          LogPrefix.Itchio
        )
        return cached
      }
    }

    if (cached) return cached

    // No cache: ask butlerd if any profile was saved out of band.
    try {
      const client = getClient()
      const { profiles } = await client.call<ProfileListResult>('Profile.List')
      if (profiles.length > 0) return saveProfile(profiles[0])
    } catch (err) {
      logWarning(
        ['itch.io Profile.List failed:', reason(err)],
        LogPrefix.Itchio
      )
    }
    return undefined
  }

  static isLoggedIn(): boolean {
    return Boolean(configStore.get_nodefault('userData'))
  }
}
