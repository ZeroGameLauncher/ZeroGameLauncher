import { readdir, stat } from 'graceful-fs'
import { basename, dirname, parse, resolve } from 'path'
import { promisify } from 'util'
import type { MissingPath } from 'common/types'

const exists = async (path: string) =>
  promisify(stat)(path).then(
    () => true,
    // Anything else, such as missing rights, says that something is there
    ({ code }: NodeJS.ErrnoException) => code !== 'ENOENT' && code !== 'ENOTDIR'
  )

/**
 * Finds out which files and folders are gone. Goes through them one after the
 * other, by drive and folder, so that a hard disk has as little to do as
 * possible. Those next to each other only need one look at their folder.
 */
export async function findMissingPaths(
  paths: string[]
): Promise<MissingPath[]> {
  const missing: MissingPath[] = []
  const drives = new Map<string, boolean>()
  const folders = new Map<string, string[]>()
  for (const path of [...new Set(paths)].sort()) {
    const folder = dirname(resolve(path))
    const entries = folders.get(folder)
    if (entries) entries.push(path)
    else folders.set(folder, [path])
  }

  for (const [folder, entries] of folders) {
    const drive = parse(folder).root
    if (!drives.has(drive)) {
      const isThere = await promisify(stat)(drive).then(
        () => true,
        () => false
      )
      drives.set(drive, isThere)
    }
    if (!drives.get(drive)) {
      missing.push(...entries.map((path) => ({ path, drive })))
      continue
    }
    const names = new Set(
      entries.length > 1
        ? await promisify(readdir)(folder).catch((): string[] => [])
        : []
    )
    for (const path of entries) {
      // The name can also be written in another way
      if (!names.has(basename(resolve(path))) && !(await exists(path))) {
        missing.push({ path })
      }
    }
  }
  return missing
}
