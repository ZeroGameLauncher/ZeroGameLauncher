import { access, mkdtemp, rmdir, stat, statfs } from 'fs/promises'
import { closeSync, openSync, readSync } from 'graceful-fs'
import { promises as originalFs } from 'original-fs'
import { dirname, join } from 'path'
import type { Path } from 'backend/schemas'
import { logError } from 'backend/logger'
import { isFlatpak } from 'backend/constants/environment'

/**
 * Reads the last `n` bytes of a file as a Buffer.
 * If the file is smaller than `n` bytes, the whole file is read.
 */
export async function readLastBytes(path: string, n: number): Promise<Buffer> {
  const { size } = await stat(path)
  return readBytes(path, Math.max(0, size - n), n)
}

/** Reads a part of a file, less if the file ends before or can't be read */
export function readBytes(path: string, position: number, length: number) {
  let descriptor: number | undefined
  try {
    descriptor = openSync(path, 'r')
    const buffer = Buffer.alloc(length)
    return buffer.subarray(0, readSync(descriptor, buffer, 0, length, position))
  } catch {
    return Buffer.alloc(0)
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}

/**
 * Removes a file, or a folder with everything in it. For Electron's own `rm` an
 * .asar file is a folder, so it stays, and all folders around it as well.
 */
export const removeAll = async (path: string) =>
  originalFs.rm(path, { recursive: true, force: true, maxRetries: 10 })

export interface DiskInfo {
  freeSpace: number
  totalSpace: number
}

/** The folder itself, or the closest parent which exists */
async function findFirstExistingPath(path: string): Promise<string> {
  const exists = await access(path).then(
    () => true,
    () => false
  )
  const parent = dirname(path)
  return exists || parent === path ? path : findFirstExistingPath(parent)
}

/**
 * Gathers information about the disk `path` is on.
 * `path` does not have to exist.
 */
export async function getDiskInfo(path: Path): Promise<DiskInfo> {
  try {
    const { bavail, blocks, bsize } = await statfs(
      await findFirstExistingPath(path)
    )
    return { freeSpace: bavail * bsize, totalSpace: blocks * bsize }
  } catch (error) {
    logError([`Could not read the disk space of ${path}:`, error])
    return { freeSpace: 0, totalSpace: 0 }
  }
}

/**
 * Whether `path` can be written to, or created if it does not exist. Trying it
 * is the only answer that covers groups, read-only disks and portable drives.
 */
export async function isWritable(path: Path): Promise<boolean> {
  try {
    const folder = await findFirstExistingPath(path)
    await rmdir(await mkdtemp(join(folder, '.zero-')))
    return true
  } catch {
    return false
  }
}

export const isAccessibleWithinFlatpakSandbox = (path: Path): boolean =>
  !isFlatpak || !path.startsWith(process.env.XDG_RUNTIME_DIR || '/run/user/')
