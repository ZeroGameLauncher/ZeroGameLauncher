import type Store from 'electron-store'
import type { Get } from 'type-fest'
import type { StoreStructure } from './types/electron_store'

export type StoreName = keyof StoreStructure

// This is `T`, *except* for when `T` is `unknown`; it then is `never`
// Credits for this goes to michael#7468 on the TS Community Discord server
type UnknownGuard<T> = unknown extends T
  ? [T] extends [null]
    ? T
    : never
  : T

export type StoreValue<
  Name extends StoreName,
  KeyType extends string
> = UnknownGuard<Get<StoreStructure[Name], KeyType>>

const CLEARED: Store.Options<Record<string, unknown>> = {
  clearInvalidConfig: true
}

/** Where the files are in `data`, and how to open them */
const FILES: Record<
  StoreName,
  [
    folder: string,
    name?: string,
    options?: Store.Options<Record<string, unknown>>
  ]
> = {
  configStore: ['settings'],
  timestampStore: ['settings', 'timestamp'],
  downloadManager: ['settings', 'download-manager'],
  gameOverridesStore: ['settings', 'game-overrides', CLEARED],
  importExportRollbackStore: ['settings', 'import-export-rollback'],
  migrationsStore: ['settings', 'migrations'],
  uploadedLogs: [
    'settings',
    'uploadedLogs',
    { accessPropertiesByDotNotation: false }
  ],
  wineDownloaderInfoStore: ['settings', 'wine-downloader-info'],
  gogConfigStore: ['stores/gog_store'],
  gogInstalledGamesStore: ['stores/gog_store', 'installed'],
  gogSyncStore: ['stores/gog_store', 'saveTimestamps', CLEARED],
  gogPrivateBranches: ['stores/gog_store', 'privateBranches', CLEARED],
  humbleConfigStore: ['stores/humble_bundle_store'],
  humbleBundleInstalledStore: ['stores/humble_bundle_installed'],
  itchioConfigStore: ['stores/itchio_store'],
  nileConfigStore: ['stores/nile_store'],
  sideloadedStore: ['stores/sideload_apps', 'library', CLEARED],
  steamConfigStore: ['stores/steam_store'],
  steamInstalledGamesStore: ['stores/steam_store', 'installed'],
  zoomConfigStore: ['stores/zoom_store'],
  zoomInstalledGamesStore: ['stores/zoom_store', 'installed']
}

export const storeOptions = (storeName: StoreName) => {
  const [cwd, name = 'config', options] = FILES[storeName]
  return { cwd, name, ...options }
}

interface Access {
  has: (key: string) => boolean
  get: (key: string, defaultValue?: unknown) => unknown
  set: (key: string, value?: unknown) => void
}

/** Knows the type of every value in the file */
export class TypedStore<Name extends StoreName, S extends Access = Access> {
  constructor(protected readonly store: S) {}

  has(key: string) {
    return this.store.has(key)
  }

  get<KeyType extends string>(
    key: KeyType,
    defaultValue: NonNullable<StoreValue<Name, KeyType>>
  ) {
    return this.store.get(key, defaultValue) as NonNullable<
      StoreValue<Name, KeyType>
    >
  }

  get_nodefault<KeyType extends string>(key: KeyType) {
    return this.store.get(key) as StoreValue<Name, KeyType> | undefined
  }

  set<KeyType extends string>(key: KeyType, value: StoreValue<Name, KeyType>) {
    this.store.set(key, value)
  }
}
