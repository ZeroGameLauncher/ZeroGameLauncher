import { app, dialog } from 'electron'
import { cpSync } from 'fs'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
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

/** Folder holding what Zero can download or build again */
export const portableTools = portableRoot ? join(portableRoot, 'tools') : null

/** Lists of games, deals and scores. Relative to the user data otherwise */
export const storeCachePath = portableTools
  ? join(portableTools, 'store_cache')
  : 'store_cache'

/** What the store pages keep, such as logins */
export const browserData = portableData ? join(portableData, 'browser') : null

/** Programs outside of Zero can still look for its files where they were */
export let isMoved = false

const skippedFolders = new Set([
  'browser',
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

type Move = [from: string, to: string]

export function updatePaths(folder: string, moves: Move[]) {
  if (!existsSync(folder)) return
  for (const file of jsonFiles(folder)) {
    const text = readFileSync(file, 'utf-8')
    const updated = moves.reduce(
      (changed, [from, to]) => replacePathPrefix(changed, from, to),
      text
    )
    if (updated !== text) writeFileSync(file, updated)
  }
}

/**
 * Stored paths are absolute. When the folder got moved or the drive letter
 * changed since the last start, they are rewritten to the new location.
 */
function followMovedRoot(root: string, data: string) {
  const marker = join(data, 'settings', 'location.txt')
  // Where it was in the first builds of 0.5.0
  const oldMarker = join(data, 'location.txt')
  const lastMarker = [oldMarker, marker].find((file) => existsSync(file))
  const lastRoot = lastMarker ? readFileSync(lastMarker, 'utf-8') : root

  if (lastRoot !== root) {
    isMoved = true
    const lastDrive = parse(lastRoot).root
    const drive = parse(root).root
    const moves: Move[] = [[lastRoot, root]]
    if (lastDrive !== drive && !existsSync(lastDrive)) {
      moves.push([lastDrive, drive])
    }
    updatePaths(data, moves)
    updatePaths(join(root, 'tools', 'store_cache'), moves)
  }
  mkdirSync(dirname(marker), { recursive: true })
  writeFileSync(marker, root)
  rmSync(oldMarker, { force: true })
}

const STORE_FOLDERS = [
  'aurelia',
  'gog_store',
  'gogdlConfig',
  'humble_bundle_installed',
  'humble_bundle_store',
  'itchio_config',
  'itchio_store',
  'legendaryConfig',
  'nile_config',
  'nile_store',
  'sideload_apps',
  'sideload_presets',
  'steam_store',
  'zoom_store'
]
/** Nobody needs these, or the browser writes them again */
export const DROPPED =
  /^(\.updaterId|.*Cache|blob_storage|Crashpad|declarative_performance_observer.*|DIPS.*|Extension State|IndexedDB|lockfile|logs|Network|Service Worker|Session Storage|Shared Dictionary|shared_proto_db|SharedStorage|Singleton.*|VideoDecodeStats|WebStorage)$/
/** Can be downloaded again, and would make the copy large */
const NOT_COPIED = /^(images-cache|manifests|metadata|store_cache|tools)$/
/** Stay in the data folder when an import replaces the rest */
const NOT_REPLACED = /^heroic/

const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)

/**
 * Heroic and Zero until 0.5.0 have everything in one folder, `data/heroic`. It
 * is sorted into the places of today, whenever there is one.
 */
export function sortHeroicFolder(root: string) {
  const data = join(root, 'data')
  const tools = join(root, 'tools')
  const old = join(data, 'heroic')
  if (!existsSync(old)) return false

  const backup = join(root, `data.backup-${stamp}`)
  // Exists while this runs, so the next start can finish it after a power cut
  const unfinished = join(data, 'heroic.unfinished')
  const done: Move[] = []

  /** Keeps what is at the new place already */
  const move = (from: string, to: string) => {
    if (!existsSync(from)) return
    if (!existsSync(to)) {
      mkdirSync(dirname(to), { recursive: true })
      renameSync(from, to)
      done.push([from, to])
    } else if (statSync(from).isDirectory() && statSync(to).isDirectory()) {
      for (const name of readdirSync(from))
        move(join(from, name), join(to, name))
    }
  }

  const moves: Move[] = [
    ['tools', tools],
    ...[
      'free_giveaways',
      'gog_playtime_sync_queue',
      'legendary_playtime_machine_id',
      'legendary_playtime_sync_queue'
    ].map(
      (name): Move => [
        join('store_cache', `${name}.json`),
        join(data, 'settings', `${name}.json`)
      ]
    ),
    ['store_cache', join(tools, 'store_cache')],
    // The first one opens the stored SteamGridDB key
    ...['Local State', 'Local Storage', 'Preferences'].map(
      (name): Move => [name, join(tools, 'electron', name)]
    ),
    ['Partitions', join(data, 'browser', 'Partitions')],
    ['store', join(data, 'settings')],
    ['GamesConfig', join(data, 'settings', 'GamesConfig')],
    ['fixes', join(data, 'settings', 'fixes')],
    ['known_fixes.json', join(tools, 'known_fixes.json')],
    ['areweanticheatyet.json', join(tools, 'areweanticheatyet.json')],
    ...STORE_FOLDERS.map((name): Move => [name, join(data, 'stores', name)])
  ].map(([from, to]) => [join(old, from), to])
  // These were next to it
  for (const name of ['crashes', 'logs']) {
    moves.push([join(data, name), join(tools, name)])
  }

  try {
    if (!existsSync(unfinished)) {
      if (existsSync(join(data, 'settings', 'config.json'))) {
        // An import on top of data that is sorted already
        for (const name of readdirSync(data)) {
          if (!NOT_REPLACED.test(name))
            move(join(data, name), join(backup, name))
        }
        for (const name of ['electron', 'store_cache']) {
          rmSync(join(tools, name), { recursive: true, force: true })
        }
      } else if (existsSync(join(old, 'store'))) {
        cpSync(old, join(backup, 'heroic'), {
          recursive: true,
          filter: (path) =>
            path === old ||
            !(
              (dirname(path) === old ? DROPPED : /Cache$/).test(
                basename(path)
              ) || NOT_COPIED.test(basename(path))
            )
        })
      }
      writeFileSync(unfinished, '')
    }
    for (const [from, to] of moves) move(from, to)
    const placed = new Set(moves.map(([from]) => basename(from)))
    for (const name of readdirSync(old)) {
      if (DROPPED.test(name) || placed.has(name)) continue
      move(join(old, name), join(data, name))
    }
  } catch (error) {
    for (const [from, to] of done.reverse()) {
      mkdirSync(dirname(from), { recursive: true })
      renameSync(to, from)
    }
    rmSync(unfinished, { force: true })
    throw error
  }
  // The next start does this again when it fails
  const paths: Move[] = [...moves, [old, data]]
  updatePaths(data, paths)
  updatePaths(join(tools, 'store_cache'), paths)
  rmSync(old, { recursive: true, force: true })
  rmSync(unfinished, { force: true })
  return true
}

/** After a restart, Windows can need a moment to let go of the files */
function sortWhenFree(root: string) {
  for (let tries = isWindows ? 20 : 0; ; tries--) {
    try {
      return sortHeroicFolder(root)
    } catch (error) {
      const { code = '' } = error as NodeJS.ErrnoException
      if (!tries || !['EACCES', 'EBUSY', 'EPERM'].includes(code)) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
    }
  }
}

/**
 * Electron's key for the stored SteamGridDB key is with its caches, so there is
 * a copy for the day somebody deletes them.
 */
function keepKey(caches: string, data: string) {
  const key = join(caches, 'Local State')
  const copy = join(data, 'settings', 'electron_key.json')
  const [from, to] = existsSync(key) ? [key, copy] : [copy, key]
  if (!existsSync(from)) return
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
}

if (portableRoot && portableData && portableTools) {
  try {
    // macOS runs downloaded programs from a random folder that is read-only
    if (portableRoot.includes('/AppTranslocation/')) {
      throw new Error(
        'macOS blocks downloaded programs. Open Terminal and enter this, with the folder of Zero at the end:\n\nxattr -dr com.apple.quarantine '
      )
    }
    mkdirSync(portableData, { recursive: true })
    followMovedRoot(portableRoot, portableData)
    if (sortWhenFree(portableRoot)) {
      isMoved = true
      // An import moves the last one into the backup
      followMovedRoot(portableRoot, portableData)
    }
    app.setPath('userData', portableData)
    // For its caches. The store pages are in `browserData`
    const caches = join(portableTools, 'electron')
    keepKey(caches, portableData)
    app.setPath('sessionData', caches)
    app.setPath('crashDumps', join(portableTools, 'crashes'))
  } catch (error) {
    dialog.showErrorBox(
      'Zero',
      `Zero cannot use its data folder:\n${portableData}\n\n${String(error)}`
    )
    process.exit(1)
  }
}
