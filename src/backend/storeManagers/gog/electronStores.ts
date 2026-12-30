import { TypeCheckedStoreBackend } from '../../electron_store'
import CacheStore from '../../cache'
import { GameInfo, GameAchievement } from 'common/types'
import {
  GOGSessionSyncQueueItem,
  KnownGogGames,
  GogInstallInfo
} from 'common/types/gog'

export const installedGamesStore = new TypeCheckedStoreBackend(
  'gogInstalledGamesStore'
)

export const configStore = new TypeCheckedStoreBackend('gogConfigStore')

export const apiInfoCache = new CacheStore<KnownGogGames, 'games'>(
  'gog_api_info',
  null
)
export const libraryStore = new CacheStore<GameInfo[], 'games'>(
  'gog_library',
  null
)
export const achievementStore = new CacheStore<{
  locale: string
  achievements: GameAchievement[]
}>('gog_achievements', null)
export const syncStore = new TypeCheckedStoreBackend('gogSyncStore')

export const installInfoStore = new CacheStore<GogInstallInfo>(
  'gog_install_info'
)

export const privateBranchesStore = new TypeCheckedStoreBackend(
  'gogPrivateBranches'
)

export const playtimeSyncQueue = new CacheStore<Array<GOGSessionSyncQueueItem>>(
  'gog_playtime_sync_queue',
  // Sessions wait here until they could be sent, however long that takes
  null,
  { isUserData: true }
)
