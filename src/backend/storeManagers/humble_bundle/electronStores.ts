import CacheStore from 'backend/cache'
import { TypeCheckedStoreBackend } from 'backend/electron_store'
import { GameInfo } from 'common/types'
import { HumbleLibraryItem } from 'common/types/humble_bundle'

export const configStore = new TypeCheckedStoreBackend('humbleConfigStore')

export const installedStore = new TypeCheckedStoreBackend(
  'humbleBundleInstalledStore'
)

export const libraryStore = new CacheStore<GameInfo[], 'games'>(
  'humble_bundle_library',
  null
)

export const itemsCache = new CacheStore<HumbleLibraryItem[], 'items'>(
  'humble_bundle_items',
  null
)

export const gridImageCache = new CacheStore<string>('humble_grid_cache')
