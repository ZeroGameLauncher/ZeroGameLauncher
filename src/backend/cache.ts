import { storeCachePath } from './constants/portable'
import Store from 'common/cached_store'

export default class CacheStore<ValueType, KeyType extends string = string> {
  private readonly store: Store
  private current_store: Store | Map<string, ValueType>
  private readonly lifespan: number | null
  private invalidateCheck: (data: ValueType) => boolean

  /**
   * Creates a new cache store
   * @param filename
   * @param max_value_lifespan How long an individual entry in the store will
   *                           be cached (in minutes)
   */
  constructor(
    filename: string,
    max_value_lifespan: number | null = 60 * 6,
    options?: {
      invalidateCheck?: (data: ValueType) => boolean
      /** Cannot be downloaded again */
      isUserData?: boolean
    }
  ) {
    this.store = new Store({
      cwd: options?.isUserData ? 'settings' : storeCachePath,
      name: filename,
      clearInvalidConfig: true
    })
    this.current_store = this.store
    this.lifespan = max_value_lifespan
    this.invalidateCheck = options?.invalidateCheck ?? (() => true)
  }

  public get path(): string {
    return this.store.path
  }

  /**
   * Allows to switch over to use in memory store (useful for many read and writes)
   * IMPORTANT! after operations run commit() to update file on drive
   */
  public use_in_memory() {
    // Mirror store to memory map
    this.current_store = new Map(this.store) as Map<string, ValueType>
  }

  public get(key: KeyType): ValueType | undefined
  public get(key: KeyType, fallback: ValueType): ValueType
  public get(key: KeyType, fallback?: ValueType) {
    if (!this.current_store.has(key)) {
      return fallback
    }

    if (this.lifespan) {
      const lastUpdateTimestamp = this.current_store.get(
        `__timestamp.${key}`
      ) as string | undefined
      if (!lastUpdateTimestamp) {
        return fallback
      }

      const age = Date.now() - new Date(lastUpdateTimestamp).getTime()
      if (
        age > this.lifespan * 60_000 &&
        this.invalidateCheck(this.current_store.get(key) as ValueType)
      ) {
        this.current_store.delete(key)
        this.current_store.delete(`__timestamp.${key}`)
        return fallback
      }
    }

    return this.current_store.get(key) as ValueType
  }

  public set(key: KeyType, value: ValueType) {
    const entry = { [key]: value, [`__timestamp.${key}`]: Date() }
    if (this.current_store instanceof Map) {
      for (const [name, content] of Object.entries(entry))
        this.current_store.set(name, content as ValueType)
    }
    // Writes the whole file, so both at once
    else this.current_store.set(entry)
  }

  public delete(key: KeyType) {
    this.current_store.delete(key)
    this.current_store.delete(`__timestamp.${key}`)
  }

  public clear = () => this.current_store.clear()

  public has(key: string) {
    return this.current_store.has(key)
  }

  public commit() {
    if (this.current_store instanceof Map) {
      this.store.store = Object.fromEntries(this.current_store)
      this.current_store = this.store
    }
  }
}
