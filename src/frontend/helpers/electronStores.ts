import { Get } from 'type-fest'

import {
  ValidStoreName,
  StoreOptions,
  StoreStructure,
  TypeCheckedStore,
  UnknownGuard
} from 'common/types/electron_store'
import { GameInfo } from 'common/types'

class TypeCheckedStoreFrontend<
  Name extends ValidStoreName
> implements TypeCheckedStore<Name> {
  private storeName: ValidStoreName

  constructor(name: Name, options: StoreOptions<StoreStructure[Name]>) {
    this.storeName = name
    // @ts-expect-error This looks like a bug in electron-store's type definitions
    window.api.storeNew(name, options)
  }

  public has(key: string) {
    return window.api.storeHas(this.storeName, key)
  }

  public get<KeyType extends string>(
    key: KeyType,
    defaultValue: NonNullable<UnknownGuard<Get<StoreStructure[Name], KeyType>>>
  ) {
    return window.api.storeGet(
      this.storeName,
      key,
      defaultValue
    ) as NonNullable<UnknownGuard<Get<StoreStructure[Name], KeyType>>>
  }

  public get_nodefault<KeyType extends string>(key: KeyType) {
    return window.api.storeGet(this.storeName, key) as UnknownGuard<
      Get<StoreStructure[Name], KeyType> | undefined
    >
  }

  public set<KeyType extends string>(
    key: KeyType,
    value: UnknownGuard<Get<StoreStructure[Name], KeyType>>
  ) {
    window.api.storeSet(this.storeName, key, value)
  }

  public delete<KeyType extends string>(key: KeyType) {
    window.api.storeDelete(this.storeName, key)
  }

  public clear() {
    throw new Error('Not implemented for TypeCheckedStoreFrontend')
  }
}

/** The games of a store, as written by the backend */
class LibraryStore<KeyType extends string> {
  constructor(private readonly storeName: string) {
    window.api.storeNew(storeName, {
      cwd: 'store_cache',
      name: storeName,
      clearInvalidConfig: true
    })
  }

  public get(key: KeyType, fallback: GameInfo[]) {
    return window.api.storeGet(this.storeName, key, fallback) as GameInfo[]
  }
}

export const configStore = new TypeCheckedStoreFrontend('configStore', {
  cwd: 'settings'
})

export const libraryStore = new LibraryStore<'library'>('legendary_library')

export const wineDownloaderInfoStore = new TypeCheckedStoreFrontend(
  'wineDownloaderInfoStore',
  {
    cwd: 'settings',
    name: 'wine-downloader-info'
  }
)

export const gogLibraryStore = new LibraryStore<'games'>('gog_library')
export const gogInstalledGamesStore = new TypeCheckedStoreFrontend(
  'gogInstalledGamesStore',
  {
    cwd: 'stores/gog_store',
    name: 'installed'
  }
)
export const gogConfigStore = new TypeCheckedStoreFrontend('gogConfigStore', {
  cwd: 'stores/gog_store'
})

export const zoomLibraryStore = new LibraryStore<'games'>('zoom_library')
export const zoomInstalledGamesStore = new TypeCheckedStoreFrontend(
  'zoomInstalledGamesStore',
  {
    cwd: 'stores/zoom_store',
    name: 'installed'
  }
)
export const zoomConfigStore = new TypeCheckedStoreFrontend('zoomConfigStore', {
  cwd: 'stores/zoom_store'
})
export const humbleBundleLibraryStore = new LibraryStore<'games'>(
  'humble_bundle_library'
)
export const humbleBundleConfigStore = new TypeCheckedStoreFrontend(
  'humbleConfigStore',
  {
    cwd: 'stores/humble_bundle_store'
  }
)

export const eaLibraryStore = new LibraryStore<'games'>('ea_library')
export const ubisoftLibraryStore = new LibraryStore<'games'>('ubisoft_library')

export const steamLibraryStore = new LibraryStore<'games'>('steam_library')
export const steamInstalledGamesStore = new TypeCheckedStoreFrontend(
  'steamInstalledGamesStore',
  {
    cwd: 'stores/steam_store',
    name: 'installed'
  }
)
export const steamConfigStore = new TypeCheckedStoreFrontend(
  'steamConfigStore',
  {
    cwd: 'stores/steam_store'
  }
)

export const nileLibraryStore = new LibraryStore<'library'>('nile_library')
export const nileConfigStore = new TypeCheckedStoreFrontend('nileConfigStore', {
  cwd: 'stores/nile_store'
})

export const itchioLibraryStore = new LibraryStore<'library'>('itchio_library')
export const itchioConfigStore = new TypeCheckedStoreFrontend(
  'itchioConfigStore',
  {
    cwd: 'stores/itchio_store'
  }
)

export const timestampStore = new TypeCheckedStoreFrontend('timestampStore', {
  cwd: 'settings',
  name: 'timestamp'
})

export const sideloadLibrary = new TypeCheckedStoreFrontend('sideloadedStore', {
  cwd: 'stores/sideload_apps',
  name: 'library'
})

export const downloadManagerStore = new TypeCheckedStoreFrontend(
  'downloadManager',
  {
    cwd: 'settings',
    name: 'download-manager'
  }
)

export const gameOverridesStore = new TypeCheckedStoreFrontend(
  'gameOverridesStore',
  {
    cwd: 'settings',
    name: 'game-overrides'
  }
)
