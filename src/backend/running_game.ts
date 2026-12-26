import { execFileSync, spawn } from 'child_process'
import { app, shell } from 'electron'
import { readdirSync, readFileSync, readlinkSync, realpathSync } from 'fs'
import { homedir } from 'os'
import { basename, dirname, isAbsolute, join, parse, sep } from 'path'
import { setTimeout as sleep } from 'timers/promises'
import type { Game } from 'common/types/game_manager'
import { isLinux, isWindows } from 'backend/constants/environment'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'

// A game runs as long as a program from its folder runs. It does not matter
// who started that program: Zero, a store, a launcher or the settings of a game.

/** What belongs to a game, one of these */
export interface GamePrograms {
  /** Every program in it */
  folder?: string
  /** Path or name of the only program */
  program?: string
  /** A Store app, as Windows calls it */
  storeApp?: string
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

function realPath(path: string) {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

/** Undefined for links and documents, unless their program was entered in the settings */
export async function getGamePrograms(
  game: Game
): Promise<GamePrograms | undefined> {
  const { runner, install } = game.getGameInfo()
  const { gameProgram, targetExe } = await game.getSettings()

  const entered = gameProgram?.trim()
  if (entered) {
    const isComplete = !isWindows || /\.exe$/i.test(entered)
    return { program: isComplete ? entered : `${entered}.exe` }
  }
  if (runner !== 'sideload' && install.install_path) {
    return { folder: realPath(install.install_path) }
  }

  let file = targetExe || install.executable
  if (!file) return
  if (isWindows && /^[^\\/:]+![^\\/:]+$/.test(file)) {
    return { storeApp: file.split('!')[0] }
  }
  if (isWindows && /\.lnk$/i.test(file)) {
    try {
      file = shell.readShortcutLink(file).target || file
    } catch (error) {
      logWarning([`Could not read ${file}:`, error], LogPrefix.Backend)
    }
  }
  // Windows opens anything else with a program that is not the game
  if (isWindows && !/\.(exe|com|bat|cmd)$/i.test(file)) return
  if (!isAbsolute(file)) return
  file = realPath(file)
  const folder = file.endsWith('.app') ? file : dirname(file)
  return isShared(folder) ? { program: file } : { folder }
}

// Prints the ids of the programs whenever they change. The path of a program
// can be asked for even if it runs as administrator.
const WINDOWS_SCRIPT = `
Add-Type -TypeDefinition '
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class RunningGame {
  [DllImport("kernel32")] static extern IntPtr OpenProcess(int access, bool inherit, int id);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr process);
  [DllImport("kernel32")] static extern bool GetProcessTimes(IntPtr process, out long start, out long end, out long kernel, out long user);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int size);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr process, ref int size, StringBuilder name);

  static string Get(string name) { return Environment.GetEnvironmentVariable("ZERO_" + name) ?? ""; }
  static bool Same(string a, string b) { return a.Equals(b, StringComparison.OrdinalIgnoreCase); }
  static readonly string folder = Get("FOLDER"), program = Get("PROGRAM"), storeApp = Get("APP");
  static readonly long since = long.Parse(Get("SINCE"));
  static readonly int zero = int.Parse(Get("ID"));

  static bool IsGame(IntPtr process) {
    long start, end, kernel, user;
    if (!GetProcessTimes(process, out start, out end, out kernel, out user) || start < since) return false;
    int size = 1024;
    StringBuilder text = new StringBuilder(size);
    if (storeApp != "") return GetPackageFamilyName(process, ref size, text) == 0 && Same(text.ToString(), storeApp);
    if (!QueryFullProcessImageName(process, 0, text, ref size)) return false;
    string path = text.ToString();
    if (program != "") return Same(program, path) || Same(program, Path.GetFileName(path));
    return path.StartsWith(folder, StringComparison.OrdinalIgnoreCase);
  }

  // Null once Zero has quit
  static List<int> Find() {
    List<int> found = new List<int>();
    bool isZeroOpen = false;
    int session = Process.GetCurrentProcess().SessionId;
    foreach (Process one in Process.GetProcesses()) using (one) {
      if (one.Id == zero) isZeroOpen = true;
      // Services are in another one
      if (one.SessionId != session) continue;
      IntPtr process = OpenProcess(0x1000, false, one.Id);
      if (process == IntPtr.Zero) continue;
      if (IsGame(process)) found.Add(one.Id);
      CloseHandle(process);
    }
    return isZeroOpen ? found : null;
  }

  public static void Watch(bool isStarting) {
    string last = "";
    for (;; Thread.Sleep(1000)) {
      List<int> found = Find();
      if (found == null) return;
      string ids = String.Join(",", found);
      if (ids != last) Console.WriteLine(ids);
      last = ids;
      if (found.Count > 0) isStarting = false;
      else if (!isStarting) return;
    }
  }

  public static void End() {
    foreach (int id in Find() ?? new List<int>()) {
      try { Process.GetProcessById(id).Kill(); } catch {}
    }
  }
}'
`

function runOnWindows(command: string, programs: GamePrograms, since: Date) {
  const { folder, program, storeApp } = programs
  return spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SCRIPT + command],
    {
      env: {
        ...process.env,
        ZERO_FOLDER: folder && join(folder, sep),
        ZERO_PROGRAM: program,
        ZERO_APP: storeApp,
        // Windows counts in 100 ns since 1601
        ZERO_SINCE: `${BigInt(+since + 11644473600000) * BigInt(10000)}`,
        ZERO_ID: `${process.pid}`
      },
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    }
  )
}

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
  if (isWindows) {
    const child = runOnWindows('[RunningGame]::End()', programs, since)
    await new Promise((resolve) => {
      child.on('close', resolve)
      child.on('error', resolve)
    })
    return
  }
  for (const id of findOnUnix(programs, since)) {
    try {
      process.kill(id)
    } catch {
      // It ended by itself
    }
  }
}

interface Options {
  programs: GamePrograms
  /** Only programs started after this belong to this session */
  since: Date
  /** Ends the game */
  stop: AbortSignal
  /** For games which Zero does not start itself: called once it runs */
  onStart?: () => void
  /** Ends looking for a game that has not started yet */
  giveUp?: AbortSignal
}

/**
 * Waits as long as the game runs, and before that for its start if there is an
 * `onStart`.
 * @returns Whether it was running
 */
export async function waitForGame(options: Options): Promise<boolean> {
  const { programs, since, stop, onStart, giveUp } = options
  let isFound = false
  const onChange = (ids: string) => {
    logInfo(`Programs of the game: ${ids || 'none'}`, LogPrefix.Backend)
    if (isFound || !ids) return
    isFound = true
    onStart?.()
  }
  const isCancelled = () => stop.aborted || (!isFound && !!giveUp?.aborted)

  if (isWindows) {
    const child = runOnWindows(
      `[RunningGame]::Watch($${!!onStart})`,
      programs,
      since
    )
    const cancel = () => {
      if (isCancelled()) child.kill()
    }
    stop.addEventListener('abort', cancel)
    giveUp?.addEventListener('abort', cancel)
    child.stdout.setEncoding('utf-8')
    child.stdout.on('data', (output: string) =>
      output
        .trimEnd()
        .split(/\r?\n/)
        .forEach((line) => onChange(line))
    )
    await new Promise<void>((resolve) => {
      child.on('close', () => resolve())
      child.on('error', (error) => {
        logWarning(['Could not look for the game:', error], LogPrefix.Backend)
        resolve()
      })
      cancel()
    })
    stop.removeEventListener('abort', cancel)
    giveUp?.removeEventListener('abort', cancel)
  } else {
    let last = ''
    while (!isCancelled()) {
      const ids = findOnUnix(programs, since).join()
      if (ids !== last) onChange(ids)
      last = ids
      if (!ids && (isFound || !onStart)) break
      await sleep(1000)
    }
  }

  if (stop.aborted) await endGame(programs, since)
  return isFound
}
