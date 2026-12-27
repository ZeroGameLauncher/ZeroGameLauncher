import { chmodSync, existsSync, readdirSync, statSync } from 'graceful-fs'
import { basename, join } from 'path'
import { LogPrefix, logError, logInfo, logWarning } from 'backend/logger'
import { readBytes } from 'backend/utils/filesystem'
import { HumbleInstallPlatform } from 'common/types/humble_bundle'
import { resolveAppBundleExecutable } from '../itchio/executables'

const EXE_BLOCKLIST = [
  /^unins\d*\.exe$/i,
  /^vc_redist[^/]*\.exe$/i,
  /^vcredist[^/]*\.exe$/i,
  /^dxsetup\.exe$/i,
  /^directx[^/]*\.exe$/i,
  /^dxwebsetup\.exe$/i,
  /^dotnetfx[^/]*\.exe$/i,
  /^ndp\d+[^/]*\.exe$/i,
  /^oalinst\.exe$/i,
  /^physx[^/]*\.exe$/i,
  /^ueprereqsetup[^/]*\.exe$/i,
  /^crashreport(er)?\.exe$/i,
  /^crashsender[^/]*\.exe$/i,
  /^7z\.exe$/i,
  /^setup\.exe$/i
]

const DIR_BLOCKLIST = [
  '_commonredist',
  'redist',
  'redistributable',
  'directx',
  'dotnet',
  'vcredist',
  '$_outputs',
  'support'
]

const SYSTEM_DIR_PATTERNS: RegExp[] = [
  /^common files( |$)/i,
  /^internet explorer$/i,
  /^windows( |$)/i,
  /^windowsapps$/i,
  /^windowspowershell$/i,
  /^microsoft( |\.|$)/i,
  /^reference assemblies$/i,
  /^uninstall information$/i,
  /^msbuild$/i
]

export function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function dirNameMatchesTitle(dirName: string, title: string): boolean {
  const a = normalizeForMatch(dirName)
  const b = normalizeForMatch(title)
  if (!a || !b) return false
  if (a === b) return true
  if (b.length >= 3 && a.includes(b)) return true
  if (a.length >= 3 && b.includes(a)) return true
  const tokens = b.split(' ').filter((token) => token.length > 2)
  return tokens.some((token) => a.includes(token))
}

export function isLikelyGameExe(filePath: string): boolean {
  const lowerPath = filePath.toLowerCase().replace(/\\/g, '/')
  if (DIR_BLOCKLIST.some((segment) => lowerPath.includes(`/${segment}/`))) {
    return false
  }
  return !EXE_BLOCKLIST.some((pattern) => pattern.test(basename(filePath)))
}

interface Candidate {
  path: string
  size: number
  depth: number
  executable: boolean
}

/** Every readable file below a folder that passes the filters */
function walkFiles(
  dir: string,
  isWanted: (name: string) => boolean,
  skipDir: (name: string) => boolean,
  maxDepth = 5,
  depth = 0
): Candidate[] {
  if (depth > maxDepth) return []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      return skipDir(entry.name)
        ? []
        : walkFiles(path, isWanted, skipDir, maxDepth, depth + 1)
    }
    if (!entry.isFile() || !isWanted(entry.name)) return []
    try {
      const { size, mode } = statSync(path)
      return [{ path, size, depth, executable: (mode & 0o111) !== 0 }]
    } catch {
      // ignore stale links
      return []
    }
  })
}

const findExes = (dir: string, maxDepth?: number) =>
  walkFiles(
    dir,
    (name) => name.toLowerCase().endsWith('.exe'),
    (name) => DIR_BLOCKLIST.includes(name.toLowerCase()),
    maxDepth
  )

/** The most likely launcher: name like the title, then shallow, then big */
function pickBest(
  candidates: Candidate[],
  title = '',
  bonus: (candidate: Candidate, name: string) => number = () => 0
): string {
  const titleTokens = tokensFromTitle(title)
  const score = (candidate: Candidate) => {
    const name = basename(candidate.path).toLowerCase()
    return (
      titleTokens.filter((token) => name.includes(token)).length * 1000 +
      bonus(candidate, name) -
      candidate.depth * 10 +
      Math.min(candidate.size / 1_000_000, 50)
    )
  }
  const [best] = candidates
    .map((candidate) => ({ path: candidate.path, score: score(candidate) }))
    .sort((a, b) => b.score - a.score)
  logInfo(
    `Picked ${best.path} from ${candidates.length} candidate(s)`,
    LogPrefix.HumbleBundle
  )
  return best.path
}

const dirContainsLikelyGameExe = (dir: string) =>
  findExes(dir, 3).some(({ path }) => isLikelyGameExe(path))

export function pickGameInstallDir(
  before: Set<string>,
  after: Set<string>,
  title?: string
): string | undefined {
  const newDirs = Array.from(after).filter((path) => !before.has(path))
  if (!newDirs.length) return undefined

  const filtered = newDirs.filter(
    (path) =>
      !SYSTEM_DIR_PATTERNS.some((pattern) => pattern.test(basename(path)))
  )
  if (!filtered.length) return undefined

  const withGameExe = filtered.filter(dirContainsLikelyGameExe)
  const candidates = withGameExe.length ? withGameExe : filtered

  if (title) {
    const titleMatched = candidates.find((path) =>
      dirNameMatchesTitle(basename(path), title)
    )
    if (titleMatched) return titleMatched
  }

  return candidates.length === 1 ? candidates[0] : undefined
}

function tokensFromTitle(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2)
}

function findMacAppBundles(root: string, depth = 0): string[] {
  if (depth > 2) return []
  let entries
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name }) =>
      name.toLowerCase().endsWith('.app')
        ? [join(root, name)]
        : findMacAppBundles(join(root, name), depth + 1)
    )
}

const pickMacApp = (bundles: string[], title?: string): string | undefined =>
  (bundles.length > 1 &&
    title &&
    bundles.find((bundle) =>
      dirNameMatchesTitle(basename(bundle, '.app'), title)
    )) ||
  bundles.sort((a, b) => a.split('/').length - b.split('/').length)[0]

const MACHO_32 = [0xfeedface, 0xcefaedfe]
const FAT_MAGIC = 0xcafebabe
const FAT_MAGIC_64 = 0xcafebabf
const CPU_X86_64 = 0x01000007
const CPU_ARM64 = 0x0100000c

export function isThirtyTwoBitOnlyMachO(filePath: string): boolean {
  const header = readBytes(filePath, 0, 4096)
  if (header.length < 8) return false

  const magic = header.readUInt32BE(0)
  if (MACHO_32.includes(magic)) return true
  if (magic !== FAT_MAGIC && magic !== FAT_MAGIC_64) return false

  const architectures = header.readUInt32BE(4)
  const entrySize = magic === FAT_MAGIC_64 ? 32 : 20
  for (let index = 0; index < architectures; index++) {
    const offset = 8 + index * entrySize
    if (offset + 4 > header.length) break
    const cpuType = header.readUInt32BE(offset)
    if (cpuType === CPU_X86_64 || cpuType === CPU_ARM64) return false
  }
  return true
}

const LINUX_SKIP_DIR =
  /^(lib(32|64|s)?|redist|_commonredist|directx|dotnet|support|docs|documentation|.*_data)$/i

const LINUX_SKIP_FILES = [
  /\.so/,
  /\.(a|o|mo|po|pak|dat|dll|exe|msi|png|jpe?g|svg|ico|txt|md|json|xml|html|css|js|pdf|wav|ogg|mp3|desktop|[ot]tf)$/,
  /uninstall|unins000|steam_api|steamclient|steamerrorreporter|chrome-sandbox|crashpad_handler|icudtl|nw\.pak|libcef/
]

const ELF_MAGIC = Buffer.from([0x7f, 0x45, 0x4c, 0x46])

/**
 * Native Linux launchers are ELF binaries or scripts with a shebang. Humble
 * zips often lose the executable bit, so the file mode alone is not reliable.
 */
export function isNativeLinuxExecutable(filePath: string): boolean {
  const header = readBytes(filePath, 0, 4)
  return header.equals(ELF_MAGIC) || header.toString('latin1', 0, 2) === '#!'
}

function isLikelyLinuxExecutable({ path, executable }: Candidate): boolean {
  const name = basename(path).toLowerCase()
  return (
    !LINUX_SKIP_FILES.some((pattern) => pattern.test(name)) &&
    (executable || isLinuxLauncherName(name) || isNativeLinuxExecutable(path))
  )
}

const isLinuxLauncherName = (name: string) =>
  name.endsWith('.sh') || name.endsWith('.appimage')

function findLinuxExecutable(
  installPath: string,
  title?: string
): string | undefined {
  const filtered = walkFiles(
    installPath,
    () => true,
    (name) => LINUX_SKIP_DIR.test(name)
  ).filter(isLikelyLinuxExecutable)
  if (!filtered.length) {
    logError(
      `findGameExecutable: no launchable file found under ${installPath}`,
      LogPrefix.HumbleBundle
    )
    return undefined
  }

  // Prefer real ELF/script launchers over data files that happen to have the
  // executable bit set (common in Unity game zips).
  const nativeExecutables = filtered.filter((candidate) =>
    isNativeLinuxExecutable(candidate.path)
  )
  const pool = nativeExecutables.length ? nativeExecutables : filtered

  const selected = pickBest(
    pool,
    title,
    ({ executable }, name) =>
      (isLinuxLauncherName(name) ? 300 : 0) + (executable ? 200 : 0)
  )
  try {
    chmodSync(selected, 0o755)
  } catch {
    // launchGame chmods again if needed
  }
  return selected
}

export function findGameExecutable(
  installPath: string,
  title?: string,
  platform: HumbleInstallPlatform = 'windows'
): string | undefined {
  if (!existsSync(installPath)) {
    logError(
      `findGameExecutable: install path does not exist: ${installPath}`,
      LogPrefix.HumbleBundle
    )
    return undefined
  }

  try {
    if (statSync(installPath).isFile()) {
      return installPath
    }
  } catch {
    // fall through to the directory scan
  }

  if (platform === 'linux') {
    return findLinuxExecutable(installPath, title)
  }

  if (platform === 'osx') {
    const normalized = installPath.replace(/[\\/]+$/, '')
    const picked = normalized.toLowerCase().endsWith('.app')
      ? normalized
      : pickMacApp(findMacAppBundles(installPath), title)

    if (!picked) {
      logError(
        `findGameExecutable: no .app bundle found under ${installPath}`,
        LogPrefix.HumbleBundle
      )
      return undefined
    }
    const main = resolveAppBundleExecutable(picked)
    if (main) return main.path
    const macOsDir = join(picked, 'Contents', 'MacOS')
    try {
      const inner = readdirSync(macOsDir).filter(
        (name) => !name.startsWith('.')
      )
      if (inner.length) {
        return join(macOsDir, inner[0])
      }
    } catch (error) {
      logWarning(
        [`Could not read Contents/MacOS in ${picked}:`, error],
        LogPrefix.HumbleBundle
      )
    }
    return picked
  }

  const candidates = findExes(installPath).filter(({ path }) =>
    isLikelyGameExe(path)
  )
  if (!candidates.length) {
    logError(
      `findGameExecutable: no game executable found under ${installPath}`,
      LogPrefix.HumbleBundle
    )
    return undefined
  }
  return pickBest(candidates, title)
}
