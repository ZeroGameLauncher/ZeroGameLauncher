import type { GameInfo } from 'common/types'
import { TypedStore, type StoreName } from 'common/typed_store'

class TypeCheckedStoreFrontend<
  Name extends StoreName
> extends TypedStore<Name> {
  constructor(name: Name) {
    super({
      has: (key) => window.api.storeHas(name, key),
      get: (key, fallback) => window.api.storeGet(name, key, fallback),
      set: (key, value) => window.api.storeSet(name, key, value)
    })
  }
}

/** The games of a store, as written by the backend */
class LibraryStore<KeyType extends string> {
  constructor(private readonly storeName: string) {}

  public get(key: KeyType, fallback: GameInfo[]) {
    return window.api.storeGet(this.storeName, key, fallback) as GameInfo[]
  }
}

export const configStore = new TypeCheckedStoreFrontend('configStore')

export const libraryStore = new LibraryStore<'library'>('legendary_library')

export const wineDownloaderInfoStore = new TypeCheckedStoreFrontend(
  'wineDownloaderInfoStore'
)

export const gogLibraryStore = new LibraryStore<'games'>('gog_library')
export const gogInstalledGamesStore = new TypeCheckedStoreFrontend(
  'gogInstalledGamesStore'
)
export const gogConfigStore = new TypeCheckedStoreFrontend('gogConfigStore')

export const zoomLibraryStore = new LibraryStore<'games'>('zoom_library')
export const zoomInstalledGamesStore = new TypeCheckedStoreFrontend(
  'zoomInstalledGamesStore'
)
export const zoomConfigStore = new TypeCheckedStoreFrontend('zoomConfigStore')
export const humbleBundleLibraryStore = new LibraryStore<'games'>(
  'humble_bundle_library'
)
export const humbleBundleConfigStore = new TypeCheckedStoreFrontend(
  'humbleConfigStore'
)

export const eaLibraryStore = new LibraryStore<'games'>('ea_library')
export const ubisoftLibraryStore = new LibraryStore<'games'>('ubisoft_library')

export const steamLibraryStore = new LibraryStore<'games'>('steam_library')
export const steamInstalledGamesStore = new TypeCheckedStoreFrontend(
  'steamInstalledGamesStore'
)
export const steamConfigStore = new TypeCheckedStoreFrontend('steamConfigStore')

export const nileLibraryStore = new LibraryStore<'library'>('nile_library')
export const nileConfigStore = new TypeCheckedStoreFrontend('nileConfigStore')

export const itchioLibraryStore = new LibraryStore<'library'>('itchio_library')
export const itchioConfigStore = new TypeCheckedStoreFrontend(
  'itchioConfigStore'
)

export const timestampStore = new TypeCheckedStoreFrontend('timestampStore')

export const sideloadLibrary = new TypeCheckedStoreFrontend('sideloadedStore')

export const downloadManagerStore = new TypeCheckedStoreFrontend(
  'downloadManager'
)

export const gameOverridesStore = new TypeCheckedStoreFrontend(
  'gameOverridesStore'
)
