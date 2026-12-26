import { execFileSync, spawn } from 'child_process'
import { app } from 'electron'
import { readdirSync, readFileSync, readlinkSync, realpathSync } from 'fs'
import { homedir } from 'os'
import { basename, dirname, isAbsolute, join, parse, sep } from 'path'
import { setTimeout as sleep } from 'timers/promises'
import type { Game } from 'common/types/game_manager'
import { isStoreApp } from 'common/utils'
import { GlobalConfig } from 'backend/config'
import { isLinux, isWindows } from 'backend/constants/environment'
import { logWarning, LogPrefix } from 'backend/logger'

// A game runs as long as a program from its folder runs. It does not matter
// who started that program: Zero, a store, a launcher or the settings of a game.

/** What belongs to a game, next to all that a script or link starts. One of: */
export interface GamePrograms {
  /** Every program in it */
  folder?: string
  /** Path or name of the only program */
  program?: string
  /** A Store app, as Windows calls it */
  storeApp?: string
  /** On Windows, a launcher can ask Steam for the game and end before it runs */
  steam?: { program: string; id: string }
}

/** Holds more than one game, or programs of the system */
function isShared(folder: string) {
  const lower = (path: string) => (isWindows ? path.toLowerCase() : path)
  const system = isWindows
    ? [process.env.SystemRoot ?? 'C:\\Windows']
    : ['/usr', '/bin', '/sbin', '/snap', '/System']
  const shared = [
    parse(folder).root,
    homedir(),
    process.env.ProgramFiles ?? '',
    process.env['ProgramFiles(x86)'] ?? '',
    app.getPath('desktop'),
    app.getPath('downloads'),
    '/Applications'
  ]
  return (
    shared.some((path) => lower(path) === lower(folder)) ||
    system.some((path) =>
      lower(join(folder, sep)).startsWith(lower(path + sep))
    )
  )
}

/** `game/bin/launch` may start `game/other/play`, so those belong together */
const PROGRAM_FOLDER =
  /^(bin|binaries|launcher|release|win|x)[ _-]?(32|64|86)?$/i

function baseFolder(folder: string): string {
  const parent = dirname(folder)
  return PROGRAM_FOLDER.test(basename(folder)) && !isShared(parent)
    ? baseFolder(parent)
    : folder
}

function realPath(path: string) {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

const programsOfStoreApp = (id: string) => ({ storeApp: id.split('!')[0] })

/** Undefined when the user does not want games to be followed */
export async function getGamePrograms(
  game: Game
): Promise<GamePrograms | undefined> {
  if (isWindows && GlobalConfig.get().getSettings().disableGameTracking) return
  const { runner, install, launchUrl, folder_name } = game.getGameInfo()
  const { gameProgram, targetExe } = await game.getSettings()

  const entered = gameProgram?.trim()
  if (entered) {
    if (isStoreApp(entered)) return programsOfStoreApp(entered)
    const isComplete = !isWindows || /\.exe$/i.test(entered)
    return { program: isComplete ? entered : `${entered}.exe` }
  }
  if (runner !== 'sideload' && install.install_path) {
    return { folder: realPath(install.install_path) }
  }

  let file = targetExe || install.executable
  // Links, shortcuts and documents, see sideload/find_game.ts
  if (!file || (isWindows && !/\.(exe|com|bat|cmd)$/i.test(file))) {
    if (!file && launchUrl && isStoreApp(launchUrl)) {
      return programsOfStoreApp(launchUrl)
    }
    // The one of the shortcut or document itself says nothing
    if (folder_name && (!file || folder_name !== dirname(file))) {
      const found = baseFolder(realPath(folder_name))
      if (!isShared(found)) return { folder: found }
    }
    return isWindows ? {} : undefined
  }
  if (!isAbsolute(file)) return
  file = realPath(file)
  const folder = file.endsWith('.app') ? file : baseFolder(dirname(file))
  return isShared(folder) ? { program: file } : { folder }
}

/** Made from meta/game.c, it is next to the program */
export const windowsHelper = join(dirname(process.execPath), 'zero_game.exe')

/**
 * `run` starts a game and waits for it, `script` also for all else it starts.
 * `order` starts something that makes a store or launcher start the game.
 * `start` only starts it, `watch` waits for one that something else starts.
 */
export function helperEnvironment(
  mode: 'run' | 'script' | 'order' | 'start' | 'watch' | 'end',
  { folder, program, storeApp, steam }: GamePrograms,
  since: Date
) {
  return {
    ZERO_GAME_MODE: mode,
    ZERO_GAME_FOLDER: folder && join(folder, sep),
    ZERO_GAME_PROGRAM: program,
    ZERO_GAME_APP: storeApp,
    ZERO_GAME_STEAM: steam && realPath(steam.program),
    ZERO_GAME_STEAM_ID: steam?.id,
    // Windows counts in 100 ns since 1601
    ZERO_GAME_SINCE: `${BigInt(+since + 11644473600000) * BigInt(10000)}`
  }
}

const runHelper = async (
  mode: 'watch' | 'end',
  programs: GamePrograms,
  since: Date,
  stop?: AbortSignal
) =>
  new Promise<void>((resolve) => {
    const child = spawn(windowsHelper, {
      env: { ...process.env, ...helperEnvironment(mode, programs, since) },
      stdio: 'ignore',
      signal: stop
    })
    child.on('close', () => resolve())
    child.on('error', (error) => {
      if (!stop?.aborted) {
        logWarning(['Could not follow the game:', error], LogPrefix.Backend)
      }
      resolve()
    })
  })

/** The ids of the programs on Linux and macOS */
function findOnUnix({ folder, program }: GamePrograms, since: Date): number[] {
  const isGame = (paths: string[]) =>
    paths.some((path) =>
      folder
        ? path.startsWith(join(folder, sep))
        : path === program || basename(path) === program
    )

  if (!isLinux) {
    const list = execFileSync('ps', ['-axwwo', 'pid=,etime=,comm='], {
      encoding: 'utf-8'
    })
    return [...list.matchAll(/^ *(\d+) +(?:(\d+)-)?([\d:]+) +(.*)$/gm)]
      .filter(([, , days = '0', time, path]) => {
        const seconds = time
          .split(':')
          .reduce((sum, part) => sum * 60 + Number(part), Number(days) * 86400)
        // `ps` leaves out the part of a second
        const start = Date.now() - (seconds + 1) * 1000
        return start >= +since - 1000 && isGame([path])
      })
      .map(([, id]) => Number(id))
  }

  const uptime = parseFloat(readFileSync('/proc/uptime', 'utf-8'))
  const isNew = (stat: string) => {
    // The name in front of the other values can have spaces
    const ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19])
    return Date.now() - (uptime - ticks / 100) * 1000 >= +since - 100
  }
  return readdirSync('/proc')
    .filter((id) => {
      if (!/^\d+$/.test(id)) return false
      try {
        if (!isNew(readFileSync(`/proc/${id}/stat`, 'utf-8'))) return false
        const [command] = readFileSync(`/proc/${id}/cmdline`, 'utf-8').split(
          '\0'
        )
        return isGame([
          readlinkSync(`/proc/${id}/exe`),
          // Wine shows itself as the program, and / as Z:
          command.replace(/^z:/i, '').replaceAll('\\', '/')
        ])
      } catch {
        // It ended, or belongs to another user
        return false
      }
    })
    .map(Number)
}

/** Ends every program of the game which started after the given time */
export async function endGame(programs: GamePrograms, since: Date) {
  if (isWindows) return runHelper('end', programs, since)
  for (const id of findOnUnix(programs, since)) {
    try {
      process.kill(id)
    } catch {
      // It ended by itself
    }
  }
}

/** Waits until no program of the game runs, on Linux and macOS */
export async function waitForEnd(
  programs: GamePrograms,
  since: Date,
  stop: AbortSignal
) {
  while (!stop.aborted && findOnUnix(programs, since).length) await sleep(1000)
  if (stop.aborted) await endGame(programs, since)
}

/** On Windows, waits for a game that something else starts until it is over */
export async function waitForGame(
  programs: GamePrograms,
  since: Date,
  stop: AbortSignal
) {
  await runHelper('watch', programs, since, stop)
  if (stop.aborted) await endGame(programs, since)
}
