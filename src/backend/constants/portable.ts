import { app, dialog } from 'electron'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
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

/** Folder holding everything of the user */
export const portableData = portableRoot ? join(portableRoot, 'data') : null

/** Folder holding the programs Zero downloads */
export let portableTools = portableRoot ? join(portableRoot, 'tools') : null

/** Programs outside of Zero can still look for its files where they were */
export let isMoved = false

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

function updatePaths(folder: string, from: string, to: string) {
  for (const file of jsonFiles(folder)) {
    const text = readFileSync(file, 'utf-8')
    const updated = replacePathPrefix(text, from, to)
    if (updated !== text) writeFileSync(file, updated)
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
    isMoved = true
    const lastDrive = parse(lastRoot).root
    const drive = parse(root).root
    const driveIsGone = lastDrive !== drive && !existsSync(lastDrive)

    updatePaths(data, lastRoot, root)
    if (driveIsGone) updatePaths(data, lastDrive, drive)
  }
  writeFileSync(marker, root)
}

/** Until 0.5.0 the tools were in the data folder */
export function moveTools(data: string, tools: string) {
  const old = join(data, 'heroic', 'tools')
  if (!existsSync(old)) return tools
  try {
    renameSync(old, tools)
  } catch {
    // A game uses them, or there are some at the new place
    return old
  }
  isMoved = true
  updatePaths(data, old, tools)
  return tools
}

if (portableRoot && portableData && portableTools) {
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
    portableTools = moveTools(portableData, portableTools)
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
