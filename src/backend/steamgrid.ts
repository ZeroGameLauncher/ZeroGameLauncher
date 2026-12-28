import { SGDBGame, SGDBGrid } from 'common/types'
import { safeStorage } from 'electron'
import { logWarning, LogPrefix } from 'backend/logger'
import { axiosClient } from 'backend/utils'

const SGDB_API_URL = 'https://www.steamgriddb.com/api/v2'

interface SGDBResponse<T> {
  success: boolean
  data: T
  errors?: string[]
}

async function request<T>(
  apiKey: string,
  path: string,
  params?: Record<string, string | undefined>
): Promise<T> {
  const { data } = await axiosClient.get<SGDBResponse<T>>(
    `${SGDB_API_URL}/${path}`,
    {
      params,
      timeout: 15_000,
      headers: { Authorization: `Bearer ${apiKey}` }
    }
  )
  if (!data.success) {
    throw new Error(data.errors?.join(', ') || `Failed to get ${path}`)
  }
  return data.data
}

export async function searchGame(
  apiKey: string,
  query: string
): Promise<SGDBGame[]> {
  const games = await request<SGDBGame[]>(
    apiKey,
    `search/autocomplete/${encodeURIComponent(query)}`
  )
  return games.map(({ id, name }) => ({ id, name }))
}

export async function getArtwork(
  type: 'grids' | 'heroes',
  apiKey: string,
  {
    gameId,
    dimensions,
    styles
  }: { gameId: number; dimensions?: string[]; styles?: string[] }
): Promise<SGDBGrid[]> {
  const images = await request<SGDBGrid[]>(apiKey, `${type}/game/${gameId}`, {
    dimensions: dimensions?.join(',') || undefined,
    styles: styles?.join(',') || undefined
  })
  return images.map(({ id, url, thumb }) => ({ id, url, thumb }))
}

/** A cover for a game which came without one */
export async function findCover(title: string): Promise<string | undefined> {
  try {
    const { data } = await axiosClient.get<unknown>(
      `https://steamgrid.usebottles.com/api/search/${encodeURIComponent(title)}`,
      { timeout: 5000 }
    )
    const image = typeof data === 'string' ? data.trim() : ''
    return image.startsWith('http') ? image : undefined
  } catch (error) {
    logWarning(
      [`Could not find a cover for "${title}":`, error],
      LogPrefix.Backend
    )
    return undefined
  }
}

const CIPHERTEXT_PREFIX = 'sgdb:v1:'

function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export function isEncryptedValue(stored: string): boolean {
  return stored.startsWith(CIPHERTEXT_PREFIX)
}

export function encryptApiKey(plain: string): string {
  if (!plain) return ''
  if (!encryptionAvailable()) {
    logWarning(
      'safeStorage unavailable, storing SteamGridDB API key in plaintext',
      LogPrefix.Backend
    )
    return plain
  }
  const ciphertext = safeStorage.encryptString(plain).toString('base64')
  return `${CIPHERTEXT_PREFIX}${ciphertext}`
}

export function decryptApiKey(stored: string): string {
  if (!stored) return ''
  if (!isEncryptedValue(stored)) {
    // Legacy plaintext from before encryption was introduced.
    return stored
  }
  if (!encryptionAvailable()) return ''
  try {
    const buf = Buffer.from(stored.slice(CIPHERTEXT_PREFIX.length), 'base64')
    return safeStorage.decryptString(buf)
  } catch (error) {
    logWarning(
      ['Failed to decrypt SteamGridDB API key:', error],
      LogPrefix.Backend
    )
    return ''
  }
}
