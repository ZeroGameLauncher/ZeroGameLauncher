import axios from 'axios'
import { createHash } from 'crypto'
import {
  chmodSync,
  copyFileSync,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync
} from 'graceful-fs'
import { cp, rm } from 'fs/promises'
import { basename, extname, join } from 'path'
import { pipeline } from 'stream/promises'
import { LogPrefix, logError, logInfo, logWarning } from 'backend/logger'
import { isMac, isWindows } from 'backend/constants/environment'
import { runWineCommand } from 'backend/launcher'
import { spawnAsync, startWindowsProcess } from 'backend/utils'
import { GameSettings } from 'common/types'
import { HumbleInstallPlatform } from 'common/types/humble_bundle'
import { pickGameInstallDir } from './executable'
import {
  detectArchiveKind,
  extractMojoSetupBundle,
  extractZip
} from './archives'

interface DownloadProgress {
  bytesDownloaded: number
  totalBytes: number
  percent: number
  speedBytesPerSecond: number
}

type ProgressCallback = (progress: DownloadProgress) => void

const getDownloadDir = (basePath: string) => join(basePath, '.zero-downloads')

export async function downloadToFile({
  url,
  basePath,
  appName,
  expectedMd5,
  abortSignal,
  onProgress
}: {
  url: string
  basePath: string
  appName: string
  expectedMd5?: string
  abortSignal?: AbortSignal
  onProgress: ProgressCallback
}): Promise<string> {
  const downloadDir = getDownloadDir(basePath)
  mkdirSync(downloadDir, { recursive: true })

  // Humble serves some Linux installers without an extension, so keep the
  // remote name instead of assuming the file is a zip.
  const urlName = basename(new URL(url).pathname)
  const fileName = urlName || `${appName}.bin`
  const tempPath = join(downloadDir, fileName)

  try {
    const response = await axios.get(url, {
      responseType: 'stream',
      signal: abortSignal,
      timeout: 0
    })

    const totalBytes = Number(response.headers['content-length'] ?? 0)
    const md5 = createHash('md5')

    let bytesDownloaded = 0
    let lastTick = Date.now()
    let lastBytes = 0

    response.data.on('data', (chunk: Buffer) => {
      bytesDownloaded += chunk.length
      md5.update(chunk)
      const now = Date.now()
      if (now - lastTick >= 500) {
        const elapsed = (now - lastTick) / 1000
        onProgress({
          bytesDownloaded,
          totalBytes,
          percent: totalBytes ? (bytesDownloaded / totalBytes) * 100 : 0,
          speedBytesPerSecond: (bytesDownloaded - lastBytes) / elapsed
        })
        lastTick = now
        lastBytes = bytesDownloaded
      }
    })
    // Closes the file on errors too, else Windows can't delete it below
    await pipeline(response.data, createWriteStream(tempPath))

    const actual = md5.digest('hex')
    if (expectedMd5 && actual !== expectedMd5.toLowerCase()) {
      throw new Error(
        `Humble download MD5 mismatch (expected ${expectedMd5}, got ${actual})`
      )
    }

    return tempPath
  } catch (error) {
    rmSync(tempPath, { force: true })
    throw error
  }
}

export function cleanDownloadDir(basePath: string) {
  try {
    rmSync(getDownloadDir(basePath), { recursive: true, force: true })
  } catch (error) {
    logWarning(
      ['Could not remove Humble download dir:', error],
      LogPrefix.HumbleBundle
    )
  }
}

export const removeFiles = async (folder: string) =>
  rm(folder, { recursive: true, force: true, maxRetries: 5 })

/**
 * Installs a game anew in its folder. What only the old folder has, like saves,
 * is kept, and the old folder comes back when the installation fails.
 */
export async function replaceInstall<T>(
  folder: string,
  install: () => Promise<T>
): Promise<T> {
  const old = `${folder}.old`
  const keepOldFiles = async () =>
    cp(old, folder, {
      recursive: true,
      preserveTimestamps: true,
      filter: (from, to) => {
        // Other files inside would break the signature of a macOS app
        if (from.endsWith('.app')) return false
        const source = lstatSync(from)
        const target = lstatSync(to, { throwIfNoEntry: false })
        return target
          ? source.isDirectory() && target.isDirectory()
          : !source.isSymbolicLink()
      }
    })

  // Zero was closed in the middle of the last time
  if (existsSync(old)) {
    await keepOldFiles()
    await removeFiles(old)
  }
  if (!existsSync(folder)) return install()

  renameSync(folder, old)
  let result: T
  try {
    result = await install()
    await keepOldFiles()
  } catch (error) {
    await removeFiles(folder)
    renameSync(old, folder)
    throw error
  }
  await removeFiles(old).catch((error) =>
    logWarning([`Could not remove ${old}:`, error], LogPrefix.HumbleBundle)
  )
  return result
}

interface InstallContext {
  appName: string
  archivePath: string
  installPath: string
  title?: string
  gameSettings?: GameSettings
  platform?: HumbleInstallPlatform
}

export async function runInstaller(ctx: InstallContext): Promise<void> {
  const ext = extname(ctx.archivePath).toLowerCase()
  mkdirSync(ctx.installPath, { recursive: true })

  switch (ext) {
    case '.dmg':
      return mountAndCopyDmg(ctx)
    case '.pkg':
    case '.mpkg':
      return runMacPkgInstaller(ctx)
    case '.msi':
      return runMsiInstaller(ctx)
    case '.exe':
      return runWindowsInstaller(ctx)
    case '.deb':
      return runShell('dpkg-deb', ['-x', ctx.archivePath, ctx.installPath])
    case '.rpm':
      throw new Error(
        'RPM packages are not supported. Choose another Linux download if available.'
      )
    case '.appimage':
      return installStandaloneBinary(ctx)
  }

  // Humble's old Linux builds are often uploaded without a reliable extension,
  // so trust the file contents before the extension.
  const kindOfExtension: Record<
    string,
    ReturnType<typeof detectArchiveKind>
  > = {
    '.zip': 'zip',
    '.tar': 'tar',
    '.gz': 'gzip',
    '.bz2': 'bzip2',
    '.xz': 'xz',
    '.sh': 'script',
    '.bin': 'elf'
  }
  switch (detectArchiveKind(ctx.archivePath) ?? kindOfExtension[ext]) {
    case 'zip':
      return extractZip(ctx.archivePath, ctx.installPath)
    case 'tar':
    case 'gzip':
    case 'bzip2':
    case 'xz':
      return runShell('tar', ['-xf', ctx.archivePath, '-C', ctx.installPath])
    case 'script':
      return runShellInstaller(ctx)
    case 'pe':
      return runWindowsInstaller(ctx)
    case 'elf':
      if (!(await extractMojoSetupBundle(ctx.archivePath, ctx.installPath))) {
        installStandaloneBinary(ctx)
      }
      return
  }

  throw new Error(
    `Unsupported Humble download type: ${ext || '(none)'} (${ctx.archivePath})`
  )
}

function installStandaloneBinary(ctx: InstallContext) {
  const destination = join(ctx.installPath, basename(ctx.archivePath))
  copyFileSync(ctx.archivePath, destination)
  chmodSync(destination, 0o755)
}

async function runShellInstaller(ctx: InstallContext) {
  if (isWindows) {
    throw new Error('Cannot run a .sh installer on Windows')
  }
  chmodSync(ctx.archivePath, 0o755)
  await runShell(
    ctx.archivePath,
    [
      '--noprompt',
      '--i-agree-to-all-licenses',
      '--destination',
      ctx.installPath
    ],
    { cwd: ctx.installPath }
  )
}

/** Copies the entries of a folder, keeping links and permissions */
async function copyEntries(from: string, entries: string[], to: string) {
  if (!entries.length) throw new Error(`Nothing to install in ${from}`)
  await runShell('cp', ['-R', ...entries.map((name) => join(from, name)), to])
}

const macTempPath = (kind: string, appName: string) =>
  join(
    process.env.TMPDIR ?? '/tmp',
    `zero-humble-${kind}-${Date.now()}-${appName}`
  )

async function mountAndCopyDmg(ctx: InstallContext) {
  if (!isMac) {
    throw new Error('Cannot mount a .dmg on non-macOS hosts')
  }
  const mountPoint = macTempPath('mount', ctx.appName)
  mkdirSync(mountPoint, { recursive: true })

  await runShell('hdiutil', [
    'attach',
    ctx.archivePath,
    '-mountpoint',
    mountPoint,
    '-nobrowse',
    '-noverify',
    '-noautoopen'
  ])

  try {
    const entries = readdirSync(mountPoint).filter(
      (name) => !name.startsWith('.') && name !== 'Applications'
    )
    await copyEntries(mountPoint, entries, ctx.installPath)
  } finally {
    try {
      await runShell('hdiutil', ['detach', mountPoint, '-quiet'])
    } catch (error) {
      logWarning(
        [`Failed to detach ${mountPoint}; trying force:`, error],
        LogPrefix.HumbleBundle
      )
      await runShell('hdiutil', ['detach', mountPoint, '-force']).catch(
        () => {}
      )
    }
    try {
      rmSync(mountPoint, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
}

async function runMacPkgInstaller(ctx: InstallContext) {
  if (!isMac) {
    throw new Error('Cannot run a .pkg installer on non-macOS hosts')
  }
  const expanded = macTempPath('pkg', ctx.appName)
  await runShell('pkgutil', ['--expand-full', ctx.archivePath, expanded])
  try {
    const payloadRoot = findPkgPayloadRoot(expanded)
    if (!payloadRoot) {
      throw new Error(
        `Could not find a Payload directory inside expanded pkg ${ctx.archivePath}`
      )
    }
    await copyEntries(payloadRoot, readdirSync(payloadRoot), ctx.installPath)
  } finally {
    rmSync(expanded, { recursive: true, force: true })
  }
}

function findPkgPayloadRoot(root: string): string | undefined {
  let entries: string[]
  try {
    entries = readdirSync(root)
  } catch {
    return undefined
  }
  for (const entry of entries) {
    const full = join(root, entry)
    let stats
    try {
      stats = statSync(full)
    } catch {
      continue
    }
    if (!stats.isDirectory()) continue
    if (entry === 'Payload') return full
    const nested = findPkgPayloadRoot(full)
    if (nested) return nested
  }
  return undefined
}

async function runMsiInstaller(ctx: InstallContext) {
  if (isWindows) {
    const args = [
      '/i',
      ctx.archivePath,
      '/passive',
      '/norestart',
      `TARGETDIR=${ctx.installPath}`,
      `INSTALLDIR=${ctx.installPath}`,
      `APPDIR=${ctx.installPath}`
    ]
    return runOnWindows('msiexec', args)
  }

  if (!ctx.gameSettings) {
    throw new Error('Wine settings missing for .msi install')
  }

  const result = await runWineCommand({
    gameSettings: ctx.gameSettings,
    commandParts: [
      'msiexec',
      '/i',
      toWineZPath(ctx.archivePath),
      '/passive',
      '/norestart'
    ],
    wait: true,
    protonVerb: 'run'
  })
  if (result.code && result.code !== 0) {
    throw new Error(`Wine msiexec exited with code ${result.code}`)
  }
}

async function runWindowsInstaller(ctx: InstallContext) {
  if (isWindows) {
    return runOnWindows(ctx.archivePath, [
      `/DIR=${ctx.installPath}`,
      '/NOICONS'
    ])
  }

  if (!ctx.gameSettings) {
    throw new Error('Wine settings missing for .exe install')
  }

  const driveCPath = wineDriveCPath(ctx.gameSettings)
  const beforeSnapshot = driveCPath
    ? snapshotInstallDirs(driveCPath)
    : new Set<string>()

  const result = await runWineCommand({
    gameSettings: ctx.gameSettings,
    commandParts: [
      ctx.archivePath,
      '/SILENT',
      `/DIR=${toWineZPath(ctx.installPath)}`,
      '/NOICONS'
    ],
    wait: true,
    protonVerb: 'run'
  })
  if (result.code && result.code !== 0) {
    throw new Error(`Wine installer exited with code ${result.code}`)
  }

  if (installPathHasContent(ctx.installPath)) {
    return
  }

  if (!driveCPath) {
    throw new Error(
      `Installer for ${ctx.appName} did not write to ${ctx.installPath} and Zero ` +
        `cannot inspect this Wine prefix layout (likely a CrossOver bottle).`
    )
  }

  const candidate = pickGameInstallDir(
    beforeSnapshot,
    snapshotInstallDirs(driveCPath),
    ctx.title
  )
  if (!candidate) {
    throw new Error(
      `Installer for ${ctx.appName} ignored /DIR= and Zero could not identify ` +
        `the game folder automatically.`
    )
  }

  logWarning(
    [
      `Installer ignored /DIR= for ${ctx.appName}; game landed at ${candidate},`,
      `moving to ${ctx.installPath}`
    ],
    LogPrefix.HumbleBundle
  )
  await moveDirIntoPlace(candidate, ctx.installPath)
}

/** Shows Windows' question for administrator rights where needed */
async function runOnWindows(exe: string, args: string[]) {
  logInfo(['Running:', exe, args.join(' ')], LogPrefix.HumbleBundle)
  const { code } = await startWindowsProcess(exe, args, {
    ignoreChildren: true
  })
  if (code !== 0) throw new Error(`${exe} exited with code ${code}`)
}

function toWineZPath(posixPath: string): string {
  const trimmed = posixPath.replace(/^\/+/, '')
  return 'Z:\\' + trimmed.replace(/\//g, '\\')
}

function wineDriveCPath(gameSettings: GameSettings): string | undefined {
  const type = gameSettings.wineVersion?.type
  if (type === 'crossover') return undefined
  if (!gameSettings.winePrefix) return undefined
  return type === 'proton'
    ? join(gameSettings.winePrefix, 'pfx', 'drive_c')
    : join(gameSettings.winePrefix, 'drive_c')
}

const PREFIX_INSTALL_ROOTS = ['Program Files', 'Program Files (x86)', 'Games']

function snapshotInstallDirs(driveCPath: string): Set<string> {
  const result = new Set<string>()
  for (const root of PREFIX_INSTALL_ROOTS) {
    const full = join(driveCPath, root)
    if (!existsSync(full)) continue
    let entries: string[]
    try {
      entries = readdirSync(full)
    } catch {
      continue
    }
    for (const entry of entries) {
      const sub = join(full, entry)
      try {
        if (statSync(sub).isDirectory()) result.add(sub)
      } catch {
        // ignore stale symlinks
      }
    }
  }
  return result
}

function installPathHasContent(installPath: string): boolean {
  try {
    return readdirSync(installPath).length > 0
  } catch {
    return false
  }
}

async function moveDirIntoPlace(src: string, dest: string) {
  try {
    rmSync(dest, { recursive: true, force: true })
    renameSync(src, dest)
    return
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
  }
  mkdirSync(dest, { recursive: true })
  await runShell('cp', ['-a', `${src}/.`, dest])
  rmSync(src, { recursive: true, force: true })
}

async function runShell(
  cmd: string,
  args: string[],
  options: { cwd?: string } = {}
): Promise<void> {
  logInfo(['Running:', cmd, args.join(' ')], LogPrefix.HumbleBundle)
  const { code, stderr } = await spawnAsync(cmd, args, {
    cwd: options.cwd,
    stdio: 'pipe'
  })
  if (code !== 0) {
    logError([cmd, 'exited with code', `${code}`], LogPrefix.HumbleBundle)
    throw new Error(
      `${cmd} exited with code ${code}${stderr ? `: ${stderr}` : ''}`
    )
  }
}
