import type { Options } from 'electron-store'
import tmp from 'tmp'
import { join } from 'path'

const OriginalStore = jest.requireActual('electron-store')
const tmpStoreRootDirectory = tmp.dirSync({ unsafeCleanup: true })

export default class Store<
  T extends Record<string, any> = Record<string, unknown>
> extends OriginalStore<T> {
  constructor(options: Options<T> = {}) {
    super({
      ...options,
      cwd: join(tmpStoreRootDirectory.name, options.cwd ?? '')
    })
  }
}
