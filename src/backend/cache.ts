import { storeCachePath } from './constants/portable'
import Store from 'common/cached_store'

export default class CacheStore<ValueType, KeyType extends string = string> {
  private readonly store: Store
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
    this.lifespan = max_value_lifespan
    this.invalidateCheck = options?.invalidateCheck ?? (() => true)
  }

  public get path(): string {
    return this.store.path
  }

  public get(key: KeyType): ValueType | undefined
  public get(key: KeyType, fallback: ValueType): ValueType
  public get(key: KeyType, fallback?: ValueType) {
    if (!this.store.has(key)) {
      return fallback
    }

    if (this.lifespan) {
      const lastUpdateTimestamp = this.store.get(`__timestamp.${key}`) as
        | string
        | undefined
      if (!lastUpdateTimestamp) {
        return fallback
      }

      const age = Date.now() - new Date(lastUpdateTimestamp).getTime()
      if (
        age > this.lifespan * 60_000 &&
        this.invalidateCheck(this.store.get(key) as ValueType)
      ) {
        // It stays in the file, which would be written once more otherwise
        return fallback
      }
    }

    return this.store.get(key) as ValueType
  }

  public set(key: KeyType, value: ValueType) {
    // Writes the whole file, so both at once
    this.store.set({
      [key]: value,
      ...(this.lifespan && { [`__timestamp.${key}`]: Date() })
    })
  }

  public delete(key: KeyType) {
    this.store.delete(key)
    if (this.lifespan) this.store.delete(`__timestamp.${key}`)
  }

  public clear = () => this.store.clear()

  public has(key: string) {
    return this.store.has(key)
  }
}
