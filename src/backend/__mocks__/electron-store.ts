import type { Options } from 'electron-store'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const OriginalStore = jest.requireActual('electron-store')
const root = mkdtempSync(join(tmpdir(), 'zero-store-'))

export default class Store<
  T extends Record<string, any> = Record<string, unknown>
> extends OriginalStore<T> {
  constructor(options: Options<T> = {}) {
    super({
      ...options,
      cwd: join(root, options.cwd ?? '')
    })
  }
}
