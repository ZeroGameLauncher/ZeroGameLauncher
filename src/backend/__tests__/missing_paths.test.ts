import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, sep } from 'path'
import fs from 'graceful-fs'
import { findMissingPaths } from '../missing_paths'

const folder = mkdtempSync(join(tmpdir(), 'zero-missing-'))
afterAll(() => rmSync(folder, { recursive: true }))

it('names what is gone, and nothing else', async () => {
  mkdirSync(join(folder, 'Games', 'One'), { recursive: true })
  mkdirSync(join(folder, 'Games', 'Two'))
  writeFileSync(join(folder, 'start.bat'), '')
  const there = [
    join(folder, 'Games', 'One'),
    join(folder, 'Games', 'Two') + sep,
    join(folder, 'start.bat')
  ]
  const gone = [
    join(folder, 'Games', 'Three'),
    join(folder, 'Nowhere', 'a'),
    join(folder, 'Nowhere', 'b'),
    join(folder, 'start.bat', 'inside')
  ]
  const missing = await findMissingPaths([...gone, ...there, ...gone])
  expect(missing).toEqual(gone.sort().map((path) => ({ path })))
  await expect(findMissingPaths([])).resolves.toEqual([])
})

it('looks at one thing at a time, and once at a shared folder', async () => {
  const shared = join(folder, 'Many')
  const paths = Array.from({ length: 50 }, (_, i) => join(shared, `Game ${i}`))
  paths.forEach((path) => mkdirSync(path, { recursive: true }))

  let running = 0
  let most = 0
  const calls: string[] = []
  const watch = (name: 'stat' | 'readdir') => {
    const real = fs[name] as (...args: unknown[]) => void
    jest.spyOn(fs, name).mockImplementation(((
      path: string,
      done: (...args: unknown[]) => void
    ) => {
      calls.push(path)
      most = Math.max(most, ++running)
      real(path, (...args: unknown[]) => {
        running--
        done(...args)
      })
    }) as never)
  }
  watch('stat')
  watch('readdir')
  await expect(findMissingPaths(paths)).resolves.toEqual([])
  jest.restoreAllMocks()
  expect(most).toBe(1)
  // The drive and the folder
  expect(calls).toHaveLength(2)
})
