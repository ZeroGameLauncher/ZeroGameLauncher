import { existsSync, mkdtempSync, readFileSync, rmSync } from 'graceful-fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { extractFiles } from 'backend/utils'
import { getFolderSize } from '../downloader_utils'

jest.mock('backend/logger')

const archive = (type: string) => join(__dirname, `test_data/test.tar.${type}`)
const unixTest = process.platform === 'win32' ? test.skip : test

describe('Unpacking', () => {
  let folder = ''
  beforeEach(() => (folder = mkdtempSync(join(tmpdir(), 'zero-'))))
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  test.each([
    ['missing.tar.xz', __dirname],
    [archive('xz'), 'missing']
  ])('tells that %s cannot go into %s', async (path, destination) => {
    const { error } = await extractFiles({ path, destination })
    expect(error).toBeTruthy()
  })

  test.each(['xz', 'gz'])(
    'unpacks tar.%s, also a second time',
    async (type) => {
      for (let i = 0; i < 2; i++) {
        const path = archive(type)
        expect(await extractFiles({ path, destination: folder })).toEqual({})
      }

      expect(existsSync(join(folder, 'tool-1.0'))).toBe(false)
      expect(readFileSync(join(folder, 'readme.txt'), 'utf-8')).toBe('Hello')
    }
  )
})

unixTest('getFolderSize is NaN for a missing folder', () => {
  expect(getFolderSize(__dirname)).toBeGreaterThan(0)
  expect(getFolderSize('./not_existing')).toBeNaN()
})
