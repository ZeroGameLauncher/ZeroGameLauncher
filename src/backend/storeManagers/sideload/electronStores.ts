import { TypeCheckedStoreBackend } from '../../electron_store'
import { join } from 'path'
import { storesPath } from 'backend/constants/paths'

export const libraryStore = new TypeCheckedStoreBackend('sideloadedStore', {
  cwd: 'stores/sideload_apps',
  name: 'library',
  clearInvalidConfig: true
})

const sideloadStorePath = join(storesPath, 'sideload_apps')
export const sideloadLibraryPath = join(sideloadStorePath, 'library.json')
