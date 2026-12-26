import { withTimeout } from 'backend/utils/with_timeout'
import { createHash } from 'crypto'
import { dirname, join } from 'path'
import { tmpdir, userInfo } from 'os'
import { spawn, spawnSync } from 'child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'graceful-fs'
import { callRunner } from 'backend/launcher'
import { isCLINoGui, isMac, isWindows } from 'backend/constants/environment'
import {
  getAureliaBin,
  getSteamLibraries,
  formatTime,
  sendProgressUpdate
} from 'backend/utils'
import { storesPath, userHome } from 'backend/constants/paths'
import { configStore } from './electronStores'
import { logError, logInfo, logWarning, LogPrefix } from 'backend/logger'
import type {
  CallRunnerOptions,
  ExecResult,
  InstallPlatform,
  Status
} from 'common/types'
import type {
  AureliaCapabilitiesResponse,
  AureliaCloudSyncConfigResponse,
  AureliaConfigShowResponse,
  AureliaDaemonIdleTimeoutResponse,
  AureliaDownloadLimitResponse,
  AureliaFeaturesResponse,
  AureliaInfoResponse,
  AureliaLibrariesResponse,
  AureliaProgressEvent,
  AureliaSteamRuntimeStatus
} from './aurelia_types'
import { windowsDaemonInfoPath } from './helpers'
import type {
  SteamInstallLibrary,
  SteamWindowsRuntimeStatus
} from 'common/types/steam'

export class AureliaError extends Error {
  readonly aborted: boolean
  /** Aurelia's error `type`, e.g. `disk_full`. */
  readonly kind?: string
  /** Aurelia's suggestion for the user. */
  readonly hint?: string
  constructor(message: string, aborted = false, kind?: string, hint?: string) {
    super(message)
    this.name = 'AureliaError'
    this.aborted = aborted
    this.kind = kind
    this.hint = hint
  }
}

/** Keeps Aurelia's session, config and cache under Zero's own config folder */
const aureliaConfigDir = join(storesPath, 'aurelia')

/** Sockets can't have long paths, which a portable folder may well have */
function socketFolder(): string {
  if (Buffer.byteLength(aureliaConfigDir) < 85) return aureliaConfigDir
  const id = createHash('md5').update(aureliaConfigDir).digest('hex')
  return join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), `zero-${id.slice(0, 8)}`)
}

/**
 * Isolated daemon endpoint for Zero's aurelia commands.
 */
const aureliaDaemonSocket =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\aurelia-zero-${userInfo().username}`
    : join(socketFolder(), 'daemon.sock')

let daemonReady: Promise<void> | undefined
/** When the current daemon was spawned (ms). */
let daemonSpawnedAt = 0
/** Pid of the daemon we spawned. */
let spawnedDaemonPid: number | undefined
/** Zero's daemon idle default (minutes). */
const DEFAULT_AURELIA_IDLE_MINUTES = 15
/** Max exit wait for stop. */
const DAEMON_STOP_WAIT_MS = 2_000
/** Grace period before a freshly spawned daemon is expected to be up. */
const DAEMON_STARTUP_GRACE_MS = 15_000

/** Aurelia's own daemon marker. */
interface AureliaDaemonInfo {
  version: string
  pid: number
  /** Process the daemon exits with. */
  owner_pid?: number
}

/** Elsewhere it sits beside the socket. */
const aureliaDaemonInfoPath =
  process.platform === 'win32'
    ? windowsDaemonInfoPath(aureliaDaemonSocket)
    : join(dirname(aureliaDaemonSocket), 'daemon.info')

/** Zero's record of the daemon's binary. */
const aureliaDaemonStampPath = join(aureliaConfigDir, 'daemon.zero.json')

function readJsonFile<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as T
  } catch {
    return undefined
  }
}

function getAureliaPath(): string {
  const { dir, bin } = getAureliaBin()
  return dir ? join(dir, bin) : bin
}

/**
 * Identifies the Aurelia binary in use, so its daemon and cached results can be
 * dropped after it changes.
 */
export function aureliaBinaryStamp(): string {
  const path = getAureliaPath()
  try {
    const { size, mtimeMs } = statSync(path)
    return `${path}:${size}:${mtimeMs}`
  } catch {
    // Found on PATH only
    return path
  }
}

// Aurelia ends at once if this asks for something the CPU can't do. Values which
// only turn features off (~) are fine, some games need them.
const cpuFeatures = process.env.OPENSSL_ia32cap
const badCpuFeatures =
  !!cpuFeatures && !/^(~[^:]*)?(:(~.*)?)?$/.test(cpuFeatures)

const aureliaEnv = {
  AURELIA_CONFIG_DIR: aureliaConfigDir,
  AURELIA_DAEMON_SOCKET: aureliaDaemonSocket,
  ...(badCpuFeatures && { OPENSSL_ia32cap: undefined })
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The daemon we know of, while it runs */
function runningDaemon(): AureliaDaemonInfo | undefined {
  const info = readJsonFile<AureliaDaemonInfo>(aureliaDaemonInfoPath)
  return info?.pid && isProcessAlive(info.pid) ? info : undefined
}

/** Run an aurelia subcommand to completion. */
function runAureliaDirect(
  args: string[],
  extraEnv: NodeJS.ProcessEnv = {}
): Promise<void> {
  return new Promise((resolve) => {
    try {
      const child = spawn(getAureliaPath(), args, {
        stdio: 'ignore',
        windowsHide: true,
        env: { ...process.env, ...aureliaEnv, ...extraEnv }
      })
      child.on('error', () => resolve())
      child.on('close', () => resolve())
    } catch {
      resolve()
    }
  })
}

/** Stop a daemon from another build. */
async function stopStaleAureliaDaemon(stamp: string): Promise<void> {
  if (readJsonFile<string>(aureliaDaemonStampPath) === stamp) return

  const info = runningDaemon()
  if (!info) return

  logInfo(
    [
      'Aurelia binary changed since its daemon started. Restarting the daemon',
      `(pid ${info.pid}, v${info.version})`
    ],
    LogPrefix.Steam
  )
  await runAureliaDirect(['daemon', 'stop', String(info.pid)])
  if (isProcessAlive(info.pid)) {
    logWarning(
      `Aurelia daemon ${info.pid} did not stop and commands may run against the previous build`,
      LogPrefix.Steam
    )
  }
}

function ensureAureliaDaemon(): Promise<void> {
  const pastGrace = Date.now() - daemonSpawnedAt > DAEMON_STARTUP_GRACE_MS
  if (daemonReady && pastGrace && !runningDaemon()) {
    logWarning(
      'Aurelia daemon is no longer running; starting a new one',
      LogPrefix.Steam
    )
    daemonReady = undefined
  }
  daemonReady ??= startAureliaDaemon()
  return daemonReady
}

/** Replace stale daemon, then start. */
async function startAureliaDaemon(): Promise<void> {
  // Orphan daemons break Playwright's app teardown.
  if (process.env.CI === 'e2e') return

  const stamp = aureliaBinaryStamp()
  await stopStaleAureliaDaemon(stamp)
  await seedAureliaIdleTimeout()
  daemonSpawnedAt = Date.now()
  try {
    if (!isWindows) {
      mkdirSync(dirname(aureliaDaemonSocket), { recursive: true, mode: 0o700 })
    }
    const ownerArgs = (await exitsWithApp())
      ? ['--owner-pid', String(process.pid)]
      : []
    const child = spawn(getAureliaPath(), ['daemon', ...ownerArgs], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, ...aureliaEnv }
    })
    spawnedDaemonPid = child.pid
    child.on('error', (error) =>
      logError(
        ['Unable to start the Aurelia daemon', String(error)],
        LogPrefix.Steam
      )
    )
    child.unref()
    // Record only after a successful spawn
    try {
      writeFileSync(aureliaDaemonStampPath, JSON.stringify(stamp))
    } catch (error) {
      logWarning(
        ['Could not record the Aurelia daemon binary', String(error)],
        LogPrefix.Steam
      )
    }
  } catch (error) {
    logError(
      ['Unable to start the Aurelia daemon', String(error)],
      LogPrefix.Steam
    )
  }
}

function callAurelia(
  commandParts: string[],
  options: CallRunnerOptions
): Promise<ExecResult> {
  const { dir, bin } = getAureliaBin()
  return callRunner(
    commandParts,
    { name: 'steam', logPrefix: LogPrefix.Steam, bin, dir },
    { ...options, env: { ...aureliaEnv, ...options.env } }
  )
}

/** Local commands only: skips the daemon. */
async function runAureliaLocal<T>(commandParts: string[]): Promise<T> {
  const res = await callAurelia([...commandParts, '--json'], {
    fullOutput: true,
    env: { AURELIA_NO_DAEMON: '1' }
  })
  return parseAureliaJson<T>(res)
}

type AureliaPresence = 'online' | 'offline'

/** Configured Steam chat presence. */
export async function getAureliaPresence(): Promise<AureliaPresence> {
  const result = await runAureliaLocal<{ chat_presence: AureliaPresence }>([
    'config',
    'presence'
  ])
  return result.chat_presence
}

/** Saves presence; daemon reads it lazily. */
export async function setAureliaPresence(
  presence: AureliaPresence
): Promise<void> {
  await runAureliaLocal(['config', 'presence', presence])
}

/** Idle minutes, 0 off; undefined unsupported. */
export async function getAureliaIdleTimeout(): Promise<number | undefined> {
  try {
    const result = await runAureliaLocal<AureliaDaemonIdleTimeoutResponse>([
      'config',
      'daemon-idle-timeout'
    ])
    return result.daemon_idle_timeout_mins ?? 0
  } catch (error) {
    logWarning(
      ['Unable to read the Aurelia daemon idle timeout', error],
      LogPrefix.Steam
    )
    return undefined
  }
}

/** Zero keeps the daemon running. */
export async function setAureliaIdleTimeout(minutes: number): Promise<number> {
  const value = minutes > 0 ? String(Math.round(minutes)) : 'off'
  const result = await runAureliaLocal<AureliaDaemonIdleTimeoutResponse>([
    'config',
    'daemon-idle-timeout',
    value
  ])
  configStore.set('aureliaIdleTimeoutSeeded', true)
  logInfo(['Aurelia daemon idle timeout set to', value], LogPrefix.Steam)
  return result.daemon_idle_timeout_mins ?? 0
}

/** Write Zero's default once. */
async function seedAureliaIdleTimeout(): Promise<void> {
  if (configStore.get('aureliaIdleTimeoutSeeded', false)) return
  // Older Aurelia: retried next start
  const current = await getAureliaIdleTimeout()
  if (current === undefined) return
  try {
    if (current === 0) {
      await setAureliaIdleTimeout(DEFAULT_AURELIA_IDLE_MINUTES)
    }
    configStore.set('aureliaIdleTimeoutSeeded', true)
  } catch (error) {
    logWarning(
      ['Unable to set the Aurelia daemon idle timeout', error],
      LogPrefix.Steam
    )
  }
}

/** Aurelia feature for `daemon --owner-pid`. */
const OWNER_PID_FEATURE = 'daemon.owner_pid'

/** Stored choice; on by default. */
function exitWithAppSetting(): boolean {
  return configStore.get('aureliaExitWithHeroic', true)
}

/** Setting on and Aurelia supports it. */
async function exitsWithApp(): Promise<boolean> {
  if (!exitWithAppSetting()) return false
  return aureliaHasFeature(OWNER_PID_FEATURE)
}

/** Whether the daemon exits with Zero; undefined when unsupported. */
export async function getAureliaExitWithApp(): Promise<boolean | undefined> {
  if (!(await aureliaHasFeature(OWNER_PID_FEATURE))) return undefined
  return exitWithAppSetting()
}

/** Applies from the next daemon start. */
export function setAureliaExitWithApp(enabled: boolean): boolean {
  configStore.set('aureliaExitWithHeroic', enabled)
  logInfo(['Aurelia daemon exits with Zero:', String(enabled)], LogPrefix.Steam)
  return enabled
}

/** Whether Aurelia holds a Steam session. */
export function hasAureliaSession(): boolean {
  return existsSync(join(aureliaConfigDir, 'session.json'))
}

/** What Steam keeps in the registry on Windows, like where it is installed */
export function readSteamValue(name: string, subkey = ''): string | undefined {
  const { stdout } = spawnSync(
    'reg',
    ['query', `HKCU\\Software\\Valve\\Steam${subkey}`, '/v', name],
    { encoding: 'utf-8', windowsHide: true }
  )
  return stdout?.match(/REG_\w+\s+(.+)/)?.[1].trim()
}

/**
 * Aurelia only knows the folder of Steam's own cloud saves on Linux and macOS,
 * on Windows it has to be told. Saves went to a folder no game reads before.
 */
export function steamCloudPathArgs(appId: string): string[] {
  if (!isWindows) return []
  try {
    // Too long for a JSON number, its lower half is the account
    const id = readFileSync(
      join(aureliaConfigDir, 'session.json'),
      'utf-8'
    ).match(/"steam_id":\s*"?(\d+)/)?.[1]
    const steam = readSteamValue('SteamPath')
    if (!id || !steam || !existsSync(steam)) return []
    const folder = join('userdata', `${BigInt.asUintN(32, BigInt(id))}`, appId)

    // What was in step there says nothing about the right folder. Kept, an old
    // save in it would count as the newer one and replace the one in the cloud.
    const wrong = join(
      process.env.HOME || userHome,
      '.local/share/Steam',
      folder
    )
    if (existsSync(wrong)) {
      rmSync(join(aureliaConfigDir, 'cloud_sync', `${appId}.json`), {
        force: true
      })
      renameSync(wrong, `${wrong}.unused-${Date.now()}`)
    }
    return ['--path', join(steam, folder, 'remote')]
  } catch (error) {
    logWarning(['No Steam folder for cloud saves', error], LogPrefix.Steam)
    return []
  }
}

/** Daemon only once logged in. */
function runAureliaIfSession<T>(commandParts: string[]): Promise<T> {
  return hasAureliaSession()
    ? runAurelia<T>(commandParts)
    : runAureliaLocal<T>(commandParts)
}

/** Safely stop an unneeded daemon. */
export async function stopAureliaDaemonOnExit(): Promise<void> {
  const info = runningDaemon()
  if (!info) return
  // Linked daemon exits by itself
  if (info.owner_pid === process.pid) return
  const startedHere = info.pid === spawnedDaemonPid
  const keep =
    hasAureliaSession() &&
    !(await exitsWithApp()) &&
    // Steam waits on --no-gui's children
    !(isCLINoGui && startedHere)
  if (keep) return

  logInfo(
    `Stopping the Aurelia daemon (pid ${info.pid}) on exit`,
    LogPrefix.Steam
  )
  // Pipe drain; continues after exit.
  await withTimeout(
    runAureliaDirect(['daemon', 'drain'], { AURELIA_NO_SPAWN: '1' }),
    DAEMON_STOP_WAIT_MS,
    undefined
  )
}

export async function runAureliaCommand(
  commandParts: string[],
  options: CallRunnerOptions = {}
): Promise<ExecResult> {
  await ensureAureliaDaemon()
  return callAurelia(commandParts, {
    ...options,
    env: { AURELIA_NO_SPAWN: '1', ...options.env }
  })
}

/**
 * Runs an `aurelia` command with `--json` and returns its parsed result.
 */
export async function runAurelia<T = unknown>(
  commandParts: string[],
  options: CallRunnerOptions = {}
): Promise<T> {
  const res = await runAureliaCommand([...commandParts, '--json'], {
    ...options,
    fullOutput: true
  })
  return parseAureliaJson<T>(res)
}

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;]*[A-Za-z]/g

/** Strips ANSI escape sequences (Aurelia's tracing logger colourises output). */
function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '')
}

/**
 * Extracts every top-level JSON value (object/array) found in `text`, in order.
 */
function extractJsonValues(text: string): unknown[] {
  const values: unknown[] = []
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === '{' || ch === '[') {
      if (depth === 0) start = i
      depth++
    } else if (ch === '}' || ch === ']') {
      if (depth > 0) {
        depth--
        if (depth === 0 && start !== -1) {
          try {
            values.push(JSON.parse(text.slice(start, i + 1)))
          } catch {
            // Not valid JSON
          }
          start = -1
        }
      }
    }
  }

  return values
}

/** The last non-empty line of `text`, used to surface plain-text errors. */
const lastNonEmptyLine = (text: string) =>
  text.trim().split('\n').at(-1)!.trim()

export function parseAureliaJson<T>(res: ExecResult): T {
  if (res.abort) {
    throw new AureliaError('aurelia command was aborted', true)
  }

  // fall back to scanning stderr
  const stdout = stripAnsi(res.stdout)
  const stderr = stripAnsi(res.stderr)
  const stdoutValues = extractJsonValues(stdout)
  const values = stdoutValues.length ? stdoutValues : extractJsonValues(stderr)
  const parsed = values.at(-1)

  if (parsed === undefined) {
    const raw =
      res.error || lastNonEmptyLine(stderr) || lastNonEmptyLine(stdout)
    throw new AureliaError(raw || 'aurelia produced no JSON output')
  }
  if (
    parsed !== null &&
    typeof parsed === 'object' &&
    'error' in parsed &&
    parsed.error
  ) {
    // Errors and failed result lines.
    const { type, hint } = parsed as { type?: unknown; hint?: unknown }
    throw new AureliaError(
      String(parsed.error),
      false,
      typeof type === 'string' ? type : undefined,
      typeof hint === 'string' ? hint : undefined
    )
  }
  return parsed as T
}

/** `onOutput` handler which passes on each JSON line Aurelia prints */
function onJsonLines<T extends object>(
  handle: (event: Partial<T>) => void
): (data: string) => void {
  // The start of a line whose end comes with the next data
  let rest = ''
  return (data) => {
    const lines = (rest + stripAnsi(data)).split('\n')
    rest = ''
    for (const [index, line] of lines.entries()) {
      if (!line.trimStart().startsWith('{')) continue
      let event: Partial<T>
      try {
        event = JSON.parse(line)
      } catch {
        if (index === lines.length - 1) rest = line
        continue
      }
      handle(event)
    }
  }
}

/** Progress of install, update, verify and move */
export const makeAureliaProgressHandler = (appName: string, status: Status) =>
  onJsonLines<AureliaProgressEvent>((evt) => {
    if (evt.event !== 'progress') return

    // Match the MiB/s unit the other runners report.
    const downSpeed =
      typeof evt.speed_bps === 'number' ? evt.speed_bps / 1024 ** 2 : undefined

    sendProgressUpdate({
      appName,
      runner: 'steam',
      status,
      progress: {
        bytes: (evt.bytes_downloaded ?? 0) / 1024 ** 2,
        eta:
          typeof evt.eta_seconds === 'number'
            ? formatTime(Math.floor(evt.eta_seconds))
            : '--:--:--',
        percent:
          typeof evt.percent === 'number'
            ? Math.round(evt.percent * 100) / 100
            : undefined,
        downSpeed,
        diskSpeed: downSpeed,
        file: evt.file
      }
    })
  })

/** `platform_install` event of `aurelia play --json`. */
interface AureliaPlatformInstallEvent {
  state: 'started' | 'finished' | 'failed'
  platform: string
}

/**
 * Reports the game version Aurelia installs before a launch, when Steam had
 * swapped it for the other platform's.
 */
export const makeAureliaPlatformInstallHandler = (
  onEvent: (event: AureliaPlatformInstallEvent) => void
) =>
  onJsonLines<AureliaPlatformInstallEvent & { event: string }>(
    ({ event, state, platform }) => {
      if (event !== 'platform_install' || typeof platform !== 'string') return
      if (state && ['started', 'finished', 'failed'].includes(state)) {
        onEvent({ state, platform })
      }
    }
  )

export const makeAureliaQrHandler = (
  onUrl: (url: string) => void,
  onScanned?: () => void
) =>
  onJsonLines<{ event: string; url: string }>(({ event, url }) => {
    if (event === 'qr_challenge' && typeof url === 'string') {
      onUrl(url)
    } else if (event === 'qr_scanned') {
      onScanned?.()
    }
  })

/** One status line of `aurelia login --json` while it runs. */
interface AureliaLoginEvent {
  event?: string
  /** For `guard_required`: `email` | `device` | `device_confirmation`. */
  type?: string
  message?: string
}

export const makeAureliaLoginHandler = (
  onEvent: (event: AureliaLoginEvent) => void
) =>
  onJsonLines<AureliaLoginEvent>((event) => {
    if (typeof event.event === 'string') onEvent(event)
  })

/**
 * Fetches Steam store details for one or more app ids via `aurelia info`.
 */
export async function fetchAureliaInfo(
  appIds: string[],
  options: { extended?: boolean; language?: string } = {}
): Promise<AureliaInfoResponse[]> {
  if (!appIds.length) {
    return []
  }
  const result = await runAurelia<AureliaInfoResponse | AureliaInfoResponse[]>([
    'info',
    ...appIds,
    ...(options.extended ? ['--extended'] : []),
    ...(options.language ? ['-l', options.language] : [])
  ])
  return Array.isArray(result) ? result : [result]
}

/**
 * Does `play` accept `--launch-option`?
 */
export async function aureliaSupportsLaunchOption(): Promise<boolean> {
  try {
    const { flags } = await runAurelia<AureliaCapabilitiesResponse>([
      'capabilities',
      'play'
    ])
    return (flags ?? []).some((flag) => flag.long === '--launch-option')
  } catch (error) {
    logWarning(['Unable to read Aurelia capabilities', error], LogPrefix.Steam)
    return false
  }
}

/**
 * Does `play` enforce `config game --platform`, reinstalling a build Steam
 * swapped away?
 */
export const aureliaPinsPlatform = () =>
  aureliaHasFeature('play.pinned_platform')

/** Outcome of turning Aurelia's sync off. */
type AureliaCloudSyncOff = 'off' | 'game-override' | 'unsupported'

/** Zero owns sync; idempotent per launch. */
export async function disableAureliaCloudSync(
  appId: string
): Promise<AureliaCloudSyncOff> {
  try {
    let state = await runAurelia<AureliaCloudSyncConfigResponse>([
      'config',
      'cloud-sync'
    ])
    if (state.enable_cloud_sync !== false) {
      state = await runAurelia<AureliaCloudSyncConfigResponse>([
        'config',
        'cloud-sync',
        'off'
      ])
      if (state.enable_cloud_sync !== false) {
        throw new Error('config cloud-sync off did not apply')
      }
      logInfo("Turned off Aurelia's own Steam Cloud sync", LogPrefix.Steam)
    }
    return state.game_overrides?.[appId] ? 'game-override' : 'off'
  } catch (error) {
    logWarning(
      [
        "Could not turn off Aurelia's own Steam Cloud sync (Aurelia too old?)",
        error
      ],
      LogPrefix.Steam
    )
    return 'unsupported'
  }
}

export async function getSteamLibraryPath(): Promise<string | undefined> {
  try {
    const config = await runAurelia<AureliaConfigShowResponse>([
      'config',
      'show'
    ])
    return config.steam_library_path || undefined
  } catch (error) {
    logError(
      ['Unable to read Aurelia config for Steam library path', error],
      LogPrefix.Steam
    )
    return undefined
  }
}

/** Global download limit, kbit/s. */
export async function getSteamDownloadLimit(): Promise<number> {
  try {
    const result = await runAurelia<AureliaDownloadLimitResponse>([
      'config',
      'download-limit'
    ])
    return result.download_limit_kbit ?? 0
  } catch (error) {
    logWarning(['Unable to read Steam download limit', error], LogPrefix.Steam)
    return 0
  }
}

/** Zero removes the limit. */
export async function setSteamDownloadLimit(kbit: number): Promise<number> {
  const value = kbit > 0 ? String(Math.round(kbit)) : 'off'
  const result = await runAurelia<AureliaDownloadLimitResponse>([
    'config',
    'download-limit',
    value
  ])
  logInfo(['Steam download limit set to', value], LogPrefix.Steam)
  return result.download_limit_kbit ?? 0
}

/** When Aurelia downloads a game version the user switched to. */
type SteamPlatformSwitchInstall = 'play' | 'switch'

export async function getSteamPlatformSwitchInstall(): Promise<SteamPlatformSwitchInstall> {
  const result = await runAureliaIfSession<{
    platform_switch_install: SteamPlatformSwitchInstall
  }>(['config', 'platform-switch-install'])
  return result.platform_switch_install
}

export async function setSteamPlatformSwitchInstall(
  mode: SteamPlatformSwitchInstall
): Promise<SteamPlatformSwitchInstall> {
  const result = await runAureliaIfSession<{
    platform_switch_install: SteamPlatformSwitchInstall
  }>(['config', 'platform-switch-install', mode])
  logInfo(['Steam platform switch install set to', mode], LogPrefix.Steam)
  return result.platform_switch_install
}

/** The in-Wine Windows Steam runtime status. */
export async function getSteamRuntimeStatus(): Promise<SteamWindowsRuntimeStatus> {
  try {
    const status = await runAureliaIfSession<AureliaSteamRuntimeStatus>([
      'steam-wine',
      'status'
    ])
    return {
      installed: status.steam_exe_present,
      loggedIn: status.logged_in,
      savedLogin: status.saved_login ?? false,
      running: status.running,
      supported: status.supported,
      runnerConfigured: status.steam_wine_runner_configured,
      runnerPath: status.steam_wine_runner ?? undefined,
      winePrefix: status.wine_prefix
    }
  } catch (error) {
    logWarning(
      ['Unable to read the Windows Steam runtime status', error],
      LogPrefix.Steam
    )
    return {
      installed: false,
      loggedIn: false,
      savedLogin: false,
      running: false,
      supported: false,
      runnerConfigured: false
    }
  }
}

/** The Windows Steam client's own library root inside its Wine prefix. */
function windowsSteamLibraryRoot(winePrefix?: string): string | undefined {
  if (!winePrefix) return undefined
  const root = join(winePrefix, 'drive_c', 'Program Files (x86)', 'Steam')
  return existsSync(join(root, 'steamapps')) ? root : undefined
}

/**
 * Lists the Steam library folders a game can be installed into.
 *
 * On macOS a Windows build can install into the Steam client inside the
 * Windows Steam prefix, so that library is listed (and preferred) when it
 * exists. Aurelia is still the source for the host libraries; the filesystem
 * fallback covers a failed or unsupported Aurelia call.
 */
export async function getSteamInstallLibraries(
  platform?: InstallPlatform
): Promise<SteamInstallLibrary[]> {
  const libraries: SteamInstallLibrary[] = []
  const seen = new Set<string>()
  const add = (
    path: string,
    freeBytes: number | null,
    source: SteamInstallLibrary['source']
  ) => {
    const normalized = path.replace(/[/\\]+$/, '')
    if (!normalized || seen.has(normalized)) return
    seen.add(normalized)
    libraries.push({ path: normalized, free_bytes: freeBytes, source })
  }

  if (isMac && platform === 'Windows') {
    const runtime = await getSteamRuntimeStatus()
    const root = windowsSteamLibraryRoot(runtime.winePrefix)
    if (root) add(root, null, 'windows')
  }

  try {
    const result = await runAurelia<AureliaLibrariesResponse>(['libraries'])
    result.libraries?.forEach((library) =>
      add(library.path, library.free_bytes, 'host')
    )
  } catch (error) {
    logWarning(
      ['Unable to list Steam install libraries', error],
      LogPrefix.Steam
    )
  }

  if (!libraries.length) {
    const roots = await getSteamLibraries()
    roots
      .filter((root) => existsSync(join(root, 'steamapps')))
      .forEach((root) => add(root, null, 'host'))
  }

  return libraries
}

/** Features of the Aurelia binary, cached per binary. */
let featureCache: { stamp: string; features: string[] } | undefined

/** Does Aurelia report this capability feature? */
export async function aureliaHasFeature(feature: string): Promise<boolean> {
  const stamp = aureliaBinaryStamp()
  if (featureCache?.stamp !== stamp) {
    try {
      // Local: must not start the daemon
      const { features } = await runAureliaLocal<AureliaFeaturesResponse>([
        'capabilities'
      ])
      featureCache = { stamp, features: features ?? [] }
    } catch (error) {
      logWarning(['Unable to read Aurelia features', error], LogPrefix.Steam)
      return false
    }
  }
  return featureCache.features.includes(feature)
}
