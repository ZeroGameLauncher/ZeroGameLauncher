import { readFileSync, statSync } from 'fs'
import Store from 'electron-store'

type Content = Record<string, unknown>

const KEEP_PARSED_MS = 30_000

/**
 * electron-store reads and parses the whole file on every access. This keeps
 * the parsed content for a moment and only reads it again if the file changed,
 * since the backend and the interface write to the same files.
 */
export default class CachedStore extends Store<Content> {
  private parsed?: Content
  private version?: string
  private sharing?: boolean

  private read(): Content {
    let version = 'missing'
    try {
      // Every write replaces the file, which gives it a new inode
      const { mtimeMs, size, ino } = statSync(this.path)
      version = `${mtimeMs}:${size}:${ino}`
    } catch {
      // Not written yet
    }
    if (this.parsed && version === this.version) return this.parsed

    const parsed = super.store
    if (!this.parsed) {
      setTimeout(() => (this.parsed = undefined), KEEP_PARSED_MS).unref?.()
    }
    this.parsed = parsed
    this.version = version
    return parsed
  }

  /** Lets electron-store use the kept content itself instead of a copy */
  private share<R>(access: () => R): R {
    this.sharing = true
    try {
      return access()
    } finally {
      this.sharing = false
    }
  }

  get store(): Content {
    const content = this.read()
    return this.sharing ? content : structuredClone(content)
  }

  set store(value: Content) {
    this.parsed = undefined
    if (!this.isWritten(value)) super.store = value
  }

  /** A write replaces the whole file and waits for the disk, reading does not */
  private isWritten(value: Content): boolean {
    try {
      const text = JSON.stringify(value, undefined, '\t')
      return text === readFileSync(this.path, 'utf-8')
    } catch {
      return false
    }
  }

  /** Like `get`, but without a copy. The result must not be changed. */
  peek(key: string, defaultValue?: unknown): unknown {
    return this.share(() => super.get(key, defaultValue))
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(key: string, defaultValue?: unknown): any {
    const value = this.peek(key, defaultValue)
    return value === defaultValue ? value : structuredClone(value)
  }

  // Both change the kept content directly. Writing it drops it, so a failed
  // change cannot be read back either.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  set(key: any, value?: unknown): void {
    this.change(() => super.set(key, value))
  }

  delete(key: string): void {
    this.change(() => super.delete(key))
  }

  private change(apply: () => void) {
    try {
      this.share(apply)
    } finally {
      this.parsed = undefined
    }
  }

  has(key: string): boolean {
    return this.share(() => super.has(key))
  }
}
