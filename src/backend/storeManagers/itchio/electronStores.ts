import CacheStore from 'backend/cache'
import { TypeCheckedStoreBackend } from 'backend/electron_store'
import { GameInfo } from 'common/types'

export const libraryStore = new CacheStore<GameInfo[], 'library'>(
  'itchio_library',
  null
)

export const configStore = new TypeCheckedStoreBackend('itchioConfigStore', {
  cwd: 'stores/itchio_store'
})
