import { TypeCheckedStoreBackend } from '../../electron_store'
import CacheStore from '../../cache'
import { ExtraInfo, GameInfo } from 'common/types'
import { SteamInstallInfo } from 'common/types/steam'

export const installedGamesStore = new TypeCheckedStoreBackend(
  'steamInstalledGamesStore',
  {
    cwd: 'stores/steam_store',
    name: 'installed'
  }
)

export const configStore = new TypeCheckedStoreBackend('steamConfigStore', {
  cwd: 'stores/steam_store'
})

export const libraryStore = new CacheStore<GameInfo[], 'games'>(
  'steam_library',
  null
)

// Caches the Steam storefront "appdetails" response.
export const extraInfoStore = new CacheStore<ExtraInfo>('steam_extra_info_v5')

export const installInfoStore = new CacheStore<SteamInstallInfo>(
  'steam_install_info'
)
