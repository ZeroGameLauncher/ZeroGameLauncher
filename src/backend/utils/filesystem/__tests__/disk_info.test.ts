import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  getDiskInfo,
  isWritable,
  readLastBytes
} from 'backend/utils/filesystem'

jest.mock('backend/logger', () => ({ logError: jest.fn() }))

describe('filesystem', () => {
  const folder = mkdtempSync(join(tmpdir(), 'zero test '))
  const missing = join(folder, 'new', 'game')
  afterAll(() => rmSync(folder, { recursive: true }))

  it('reads the space of the disk a folder is on', async () => {
    const { freeSpace, totalSpace } = await getDiskInfo(folder)
    expect(freeSpace).toBeGreaterThan(0)
    expect(totalSpace).toBeGreaterThanOrEqual(freeSpace)
  })

  it('works for folders which do not exist yet', async () => {
    const existing = await getDiskInfo(folder)
    const { totalSpace } = await getDiskInfo(missing)
    expect(totalSpace).toBe(existing.totalSpace)
  })

  it('leaves nothing behind when testing if a folder is writable', async () => {
    await expect(isWritable(folder)).resolves.toBe(true)
    await expect(isWritable(missing)).resolves.toBe(true)
    expect(existsSync(missing)).toBe(false)
    expect(readdirSync(folder)).toEqual([])
  })

  it('reads the end of a file', async () => {
    const file = join(folder, 'test.log')
    writeFileSync(file, '0123456789')
    expect((await readLastBytes(file, 100)).toString()).toBe('0123456789')
    expect((await readLastBytes(file, 5)).toString()).toBe('56789')
    await expect(readLastBytes(missing, 100)).rejects.toThrow()
  })
})
