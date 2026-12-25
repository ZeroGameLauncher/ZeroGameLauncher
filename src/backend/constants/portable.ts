import { app, dialog } from 'electron'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'graceful-fs'
import { basename, dirname, join, parse } from 'path'

// This module has to run before anything reads a path or opens a store, so
// every module doing that imports it.

const isWindows = process.platform === 'win32'
const isMac = process.platform === 'darwin'

/** The folder people see. The program itself is in `zero_files` inside it */
export const rootOf = (programFolder: string) =>
  basename(programFolder) === 'zero_files'
    ? dirname(programFolder)
    : programFolder

/** The same for `Zero.app/Contents/MacOS`. Programs keep no data next to them
 * in the Applications folder, so there it is the usual one of the user. */
export function macRootOf(programFolder: string, userFolder: string) {
  const folder = join(programFolder, '..', '..', '..')
  return basename(folder) === 'Applications' ? join(userFolder, 'Zero') : folder
}

function findRoot() {
  const programFolder = dirname(app.getPath('exe'))
  return isMac
    ? macRootOf(programFolder, app.getPath('appData'))
    : rootOf(programFolder)
}

/** Folder containing the starter, or null in development and tests */
export const portableRoot = app?.isPackaged ? findRoot() : null

/** The program for shortcuts to start, which an update keeps in its place */
export const zeroExe = () =>
  portableRoot && !isMac
    ? join(portableRoot, isWindows ? 'Zero.exe' : 'Zero')
    : app.getPath('exe')

/** Folder holding everything Zero itself writes */
export const portableData = portableRoot ? join(portableRoot, 'data') : null

const skippedFolders = new Set([
  'images-cache',
  'tools',
  'Cache',
  'Code Cache',
  'GPUCache',
  'IndexedDB',
  'Local Storage',
  'Network',
  'Partitions',
  'Service Worker',
  'Session Storage'
])

/**
 * Replaces a folder at the start of every path inside JSON text
 * @param from Folder to replace, `E:` for a whole drive
 */
export function replacePathPrefix(text: string, from: string, to: string) {
  const slashes = (path: string) => path.replaceAll('\\', '/')
  const forms: ((path: string) => string)[] = [
    (path) => `${path.replaceAll('\\', '\\\\')}\\\\`,
    (path) => `${slashes(path)}/`,
    // Pictures are stored as addresses
    (path) =>
      `file:///${encodeURI(slashes(path).replace(/^\//, '')).replaceAll('#', '%23')}/`
  ]
  // The Python helpers write non-ASCII characters as \uXXXX
  const asciiOnly = (path: string) =>
    path.replace(
      /[^\x20-\x7e]/g,
      (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')
    )

  // Most forms are the same for both ways, and `to` can be inside of `from`
  const replacements = new Map<string, string>()
  for (const form of forms) {
    const [old, moved] = [from, to].map((path) =>
      form(path.replace(/[\\/]+$/, ''))
    )
    replacements.set(asciiOnly(old), asciiOnly(moved)).set(old, moved)
  }
  for (const [old, moved] of replacements) {
    text = text.replaceAll(`"${old}`, () => `"${moved}`)
  }
  return text
}

function* jsonFiles(folder: string): Generator<string> {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      if (!skippedFolders.has(entry.name)) yield* jsonFiles(path)
    } else if (entry.name.endsWith('.json')) {
      yield path
    }
  }
}

/**
 * Stored paths are absolute. When the folder got moved or the drive letter
 * changed since the last start, they are rewritten to the new location.
 */
function followMovedRoot(root: string, data: string) {
  const marker = join(data, 'location.txt')
  const lastRoot = existsSync(marker) ? readFileSync(marker, 'utf-8') : root

  if (lastRoot !== root) {
    const lastDrive = parse(lastRoot).root
    const drive = parse(root).root
    const driveIsGone = lastDrive !== drive && !existsSync(lastDrive)

    for (const file of jsonFiles(data)) {
      const text = readFileSync(file, 'utf-8')
      let updated = replacePathPrefix(text, lastRoot, root)
      if (driveIsGone) updated = replacePathPrefix(updated, lastDrive, drive)
      if (updated !== text) writeFileSync(file, updated)
    }
  }
  writeFileSync(marker, root)
}

if (portableRoot && portableData) {
  try {
    // macOS runs downloaded programs from a random folder that is read-only
    if (portableRoot.includes('/AppTranslocation/')) {
      throw new Error(
        'macOS blocks downloaded programs. Open Terminal and enter this, with the folder of Zero at the end:\n\nxattr -dr com.apple.quarantine '
      )
    }
    const userData = join(portableData, 'heroic')
    mkdirSync(userData, { recursive: true })
    followMovedRoot(portableRoot, portableData)
    app.setPath('userData', userData)
    app.setPath('sessionData', userData)
    app.setPath('crashDumps', join(portableData, 'crashes'))
  } catch (error) {
    dialog.showErrorBox(
      'Zero',
      `Zero cannot use its data folder:\n${portableData}\n\n${String(error)}`
    )
    process.exit(1)
  }
}
