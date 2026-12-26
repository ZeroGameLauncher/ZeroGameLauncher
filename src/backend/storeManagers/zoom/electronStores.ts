import { join } from 'path'
import { app } from 'electron'
import { TypeCheckedStoreBackend } from 'backend/electron_store'
import CacheStore from 'backend/cache'
import { GameInfo } from 'common/types'

const zoomStorePath = join(app.getPath('userData'), 'stores', 'zoom_store')
export const zoomConfigPath = join(zoomStorePath, 'config.json')
export const apiUrl = 'https://www.zoom-platform.com'
export const tokenPath = join(zoomStorePath, '.zoom.token')

export const installedGamesStore = new TypeCheckedStoreBackend(
  'zoomInstalledGamesStore',
  {
    cwd: 'stores/zoom_store',
    name: 'installed'
  }
)

export const configStore = new TypeCheckedStoreBackend('zoomConfigStore', {
  cwd: 'stores/zoom_store'
})

export const libraryStore = new CacheStore<GameInfo[], 'games'>(
  'zoom_library',
  null
)
