import { TypeCheckedStoreBackend } from '../../electron_store'
import CacheStore from '../../cache'
import { GameInfo, GameAchievement } from 'common/types'
import {
  GOGSessionSyncQueueItem,
  GamesDBData,
  GogInstallInfo
} from 'common/types/gog'

export const installedGamesStore = new TypeCheckedStoreBackend(
  'gogInstalledGamesStore',
  {
    cwd: 'stores/gog_store',
    name: 'installed'
  }
)

export const configStore = new TypeCheckedStoreBackend('gogConfigStore', {
  cwd: 'stores/gog_store'
})

export const apiInfoCache = new CacheStore<GamesDBData>('gog_api_info')
export const libraryStore = new CacheStore<GameInfo[], 'games'>(
  'gog_library',
  null
)
export const achievementStore = new CacheStore<{
  locale: string
  achievements: GameAchievement[]
}>('gog_achievements', null)
export const syncStore = new TypeCheckedStoreBackend('gogSyncStore', {
  cwd: 'stores/gog_store',
  name: 'saveTimestamps',
  clearInvalidConfig: true
})

export const installInfoStore = new CacheStore<GogInstallInfo>(
  'gog_install_info'
)

export const privateBranchesStore = new TypeCheckedStoreBackend(
  'gogPrivateBranches',
  {
    cwd: 'stores/gog_store',
    name: 'privateBranches',
    clearInvalidConfig: true
  }
)

export const playtimeSyncQueue = new CacheStore<Array<GOGSessionSyncQueueItem>>(
  'gog_playtime_sync_queue',
  // Sessions wait here until they could be sent, however long that takes
  null,
  { isUserData: true }
)
