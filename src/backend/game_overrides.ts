import { TypeCheckedStoreBackend } from './electron_store'
import { GameInfo, GameMetadataOverride } from 'common/types'
import { logInfo, logError, LogPrefix } from 'backend/logger'
import { userDataPath } from 'backend/constants/paths'
import { join } from 'node:path'

/** Changes of the user, shown instead of the title and images of the store */
export const gameOverridesStore = new TypeCheckedStoreBackend(
  'gameOverridesStore',
  {
    cwd: join(userDataPath, 'settings'),
    name: 'game-overrides',
    clearInvalidConfig: true
  }
)

const logPrefix: LogPrefix = 'GameOverrides'

/**
 * Get all stored overrides
 */
export function getAllGameOverrides(): Record<string, GameMetadataOverride> {
  try {
    return gameOverridesStore.get('overrides', {})
  } catch {
    logError('Failed to get all overrides', logPrefix)
    return {}
  }
}

/**
 * Save custom overrides for a game
 */
export function setGameOverrides(
  appName: string,
  override: GameMetadataOverride
) {
  try {
    const currentOverrides = getAllGameOverrides()

    if (override.title || override.art_cover || override.art_square) {
      currentOverrides[appName] = override
    } else {
      delete currentOverrides[appName]
    }

    gameOverridesStore.set('overrides', currentOverrides)
    logInfo(`Saved overrides for ${appName}`, logPrefix)
  } catch {
    logError(`Failed to save overrides for ${appName}`, logPrefix)
  }
}

/**
 * Attach stored overrides to a GameInfo object as the `overrides` property.
 * Original fields (title, art_cover, art_square) are left untouched so callers
 * can choose between the canonical value and the user-edited one.
 */
export function attachOverrides(gameInfo: GameInfo): GameInfo {
  const overrides = gameOverridesStore.peek('overrides', {})[gameInfo.app_name]
  return overrides ? { ...gameInfo, overrides } : gameInfo
}
