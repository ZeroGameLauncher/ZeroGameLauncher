import { existsSync, mkdtempSync, readFileSync, rmSync } from 'graceful-fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { getFolderSize, unzipFile } from '../downloader_utils'

jest.mock('backend/logger')

const archive = (type: string) => join(__dirname, `test_data/test.tar.${type}`)
const onProgress = jest.fn()
const unixTest = process.platform === 'win32' ? test.skip : test

describe('Utilities - Unzip', () => {
  let folder = ''
  beforeEach(() => (folder = mkdtempSync(join(tmpdir(), 'zero-'))))
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  test.each([
    ['invalid.tar.xz', __dirname, 'Zip file invalid.tar.xz does not exist!'],
    [__dirname, __dirname, `Archive path ${__dirname} is not a file!`],
    [archive('xz'), 'invalid', 'Install path invalid does not exist!']
  ])('fails for %s into %s', async (filePath, unzipDir, message) => {
    await expect(
      unzipFile({ filePath, unzipDir, onProgress })
    ).rejects.toStrictEqual(new Error(message))
  })

  test.each(['xz', 'gz'])('unzips tar.%s, also a second time', async (type) => {
    for (let i = 0; i < 2; i++) {
      await unzipFile({
        filePath: archive(type),
        unzipDir: folder,
        onProgress
      })
    }

    expect(existsSync(join(folder, 'tool-1.0'))).toBe(false)
    expect(readFileSync(join(folder, 'readme.txt'), 'utf-8')).toBe('Hello')
    expect(onProgress).toBeCalledWith({ status: 'unzipping' })
    expect(onProgress).toBeCalledWith({ status: 'idle' })
  })
})

unixTest('getFolderSize is NaN for a missing folder', () => {
  expect(getFolderSize(__dirname)).toBeGreaterThan(0)
  expect(getFolderSize('./not_existing')).toBeNaN()
})
