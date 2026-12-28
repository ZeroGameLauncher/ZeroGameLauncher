import './constants/portable'
import CachedStore from 'common/cached_store'
import {
  storeOptions,
  TypedStore,
  type StoreName,
  type StoreValue
} from 'common/typed_store'
import type { StoreStructure } from 'common/types/electron_store'

export class TypeCheckedStoreBackend<Name extends StoreName> extends TypedStore<
  Name,
  CachedStore
> {
  constructor(name: Name) {
    super(new CachedStore(storeOptions(name)))
  }

  /** Like `get`, but without a copy. The result must not be changed. */
  peek<KeyType extends string>(
    key: KeyType,
    defaultValue: NonNullable<StoreValue<Name, KeyType>>
  ) {
    return this.store.peek(key, defaultValue) as Readonly<
      NonNullable<StoreValue<Name, KeyType>>
    >
  }

  delete(key: string) {
    this.store.delete(key)
  }

  clear() {
    this.store.clear()
  }

  get raw_store() {
    return this.store.store as StoreStructure[Name]
  }

  replace(data: StoreStructure[Name]) {
    this.store.store = data
  }
}
