import AdmZip from 'adm-zip'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'graceful-fs'
import { app } from 'electron'
import { dirname, isAbsolute, join, normalize } from 'path'

import { logError, logInfo, LogPrefix } from 'backend/logger'
import { sendFrontendMessage } from 'backend/ipc'
import type {
  BackupApplyOptions,
  BackupApplyResult,
  BackupApplyStageResult,
  BackupManifest,
  BackupStageId,
  BackupRollbackSnapshot,
  PerGamePathOverride
} from 'common/types/importExport'
import type {
  InstallPlatform,
  Runner,
  WineManagerStatus,
  WineVersionInfo
} from 'common/types'
import { LegendaryUser } from 'backend/storeManagers/legendary/user'
import { NileUser } from 'backend/storeManagers/nile/user'
import { libraryStore as itchioLibraryStore } from 'backend/storeManagers/itchio/electronStores'
import { legendaryInstalled } from 'backend/storeManagers/legendary/constants'
import { nileInstalled } from 'backend/storeManagers/nile/constants'
import { gogInstalledConfigPath } from 'backend/storeManagers/gog/constants'
import { sideloadLibraryPath } from 'backend/storeManagers/sideload/electronStores'
import { libraryManagerMap } from 'backend/storeManagers'
import { addToQueue } from 'backend/downloadmanager/downloadqueue'
import {
  installWineVersion,
  removeWineVersion,
  updateWineVersionInfos,
  wineDownloaderInfoStore
} from 'backend/wine/manager'
import {
  configStore,
  importExportRollbackStore,
  tsStore
} from 'backend/constants/key_value_stores'
import { GlobalConfig } from 'backend/config'
import { GameConfig } from 'backend/game_config'

import { exportBackup } from './export'
import { STORE_FILES } from './files'
import { isBackupManifest } from './validate'
import { BACKUP_FORMAT_VERSION, BACKUP_PATHS, readZipJson } from './constants'
import {
  sourcePaths,
  countPlaytimeGames,
  isPlaytimeData,
  mergePlaytime
} from './paths'

const ROLLBACK_FILENAME = 'heroic-import-rollback.zip'

function rollbackArchivePath(): string {
  return join(app.getPath('userData'), ROLLBACK_FILENAME)
}

const ensureDir = (path: string) => mkdirSync(path, { recursive: true })

interface WriteEntryOptions {
  removeIfMissing?: boolean
  mode?: number
}

function writeEntry(
  zip: AdmZip,
  entryPath: string,
  destFile: string,
  { removeIfMissing = false, mode }: WriteEntryOptions = {}
): boolean {
  const entry = zip.getEntry(entryPath)
  if (!entry) {
    if (removeIfMissing) rmSync(destFile, { force: true })
    return false
  }
  ensureDir(dirname(destFile))
  writeFileSync(destFile, entry.getData(), mode ? { mode } : undefined)
  return true
}

function safeZipRel(rel: string): string | null {
  if (!rel || rel.includes('\0')) return null
  const normalized = normalize(rel)
  if (isAbsolute(normalized)) return null
  if (
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.startsWith('..\\')
  ) {
    return null
  }
  return normalized
}

function writeFolder(zip: AdmZip, zipPrefix: string, destDir: string): number {
  ensureDir(destDir)
  let written = 0
  for (const entry of zip.getEntries()) {
    if (!entry.entryName.startsWith(zipPrefix)) continue
    if (entry.isDirectory) continue
    const rel = safeZipRel(entry.entryName.slice(zipPrefix.length))
    if (!rel) continue
    const dest = join(destDir, rel)
    ensureDir(dirname(dest))
    writeFileSync(dest, entry.getData())
    written++
  }
  return written
}

async function writePreApplySnapshot(
  stages: BackupStageId[]
): Promise<BackupRollbackSnapshot | null> {
  const dest = rollbackArchivePath()
  const exportResult = await exportBackup({
    outputPath: dest,
    stages
  })
  if (!exportResult.success || !exportResult.manifest) {
    logError(
      ['Failed to write pre-apply rollback snapshot:', exportResult.error],
      LogPrefix.ImportExport
    )
    return null
  }
  const snapshot: BackupRollbackSnapshot = {
    createdAt: new Date().toISOString(),
    archivePath: dest,
    stages,
    sourceManifest: exportResult.manifest
  }
  importExportRollbackStore.set('lastSnapshot', snapshot)
  return snapshot
}

function applyGlobalSettings(
  zip: AdmZip,
  options: BackupApplyOptions,
  warnings: string[]
): BackupApplyStageResult {
  if (!options.overwriteGlobalSettings) {
    return {
      stage: 'globalSettings',
      ok: true,
      message: 'Skipped: overwrite disabled by user'
    }
  }
  const wroteConfig = writeEntry(
    zip,
    BACKUP_PATHS.globalSettings.config,
    sourcePaths.globalConfig()
  )
  if (wroteConfig) {
    try {
      GlobalConfig.get().reloadFromFile()
    } catch (err) {
      warnings.push(`Could not reload global settings cache: ${String(err)}`)
    }
  }
  const fixesCount = writeFolder(
    zip,
    BACKUP_PATHS.globalSettings.fixesDir,
    sourcePaths.fixesDir()
  )

  const themesDir = currentCustomThemesPath()
  let themesCount = 0
  if (themesDir) {
    themesCount = writeFolder(
      zip,
      BACKUP_PATHS.globalSettings.themesDir,
      themesDir
    )
  } else {
    const entries = zip
      .getEntries()
      .filter((e) =>
        e.entryName.startsWith(BACKUP_PATHS.globalSettings.themesDir)
      )
    if (entries.length > 0) {
      warnings.push(
        'Backup includes themes but no customThemesPath is configured; themes were skipped.'
      )
    }
  }
  return {
    stage: 'globalSettings',
    ok: true,
    message: `config=${wroteConfig ? 'written' : 'missing'}, fixes=${fixesCount}, themes=${themesCount}`
  }
}

function currentCustomThemesPath(): string | undefined {
  try {
    const { customThemesPath } = GlobalConfig.get().getSettings()
    return customThemesPath || undefined
  } catch {
    return undefined
  }
}

function patchPerGameSettings(
  raw: Record<string, unknown>,
  appName: string,
  override: PerGamePathOverride | undefined
): Record<string, unknown> {
  if (!override) return raw
  const existing = raw[appName]
  if (!existing || typeof existing !== 'object') return raw
  const patched = { ...(existing as Record<string, unknown>) }
  if (override.useDefaultPrefix) {
    delete patched['winePrefix']
  } else if (override.prefixPath) {
    patched['winePrefix'] = override.prefixPath
  }
  return { ...raw, [appName]: patched }
}

function applyPerGameSettings(
  zip: AdmZip,
  options: BackupApplyOptions,
  restore = false
): BackupApplyStageResult {
  const overrides = overridesOf(options)

  ensureDir(sourcePaths.gamesConfigDir())

  if (restore) {
    for (const file of readdirSync(sourcePaths.gamesConfigDir())) {
      if (!file.endsWith('.json')) continue
      if (!zip.getEntry(`${BACKUP_PATHS.perGameSettings.dir}${file}`)) {
        rmSync(join(sourcePaths.gamesConfigDir(), file), { force: true })
      }
    }
  }

  let written = 0
  for (const entry of zip.getEntries()) {
    if (!entry.entryName.startsWith(BACKUP_PATHS.perGameSettings.dir)) continue
    if (entry.isDirectory) continue
    const rel = entry.entryName.slice(BACKUP_PATHS.perGameSettings.dir.length)
    if (!rel.endsWith('.json')) continue
    if (rel.includes('/') || rel.includes('\\')) continue
    const appName = rel.slice(0, -'.json'.length)
    if (
      options.includedAppNames.length > 0 &&
      !options.includedAppNames.includes(appName)
    ) {
      continue
    }
    const raw = readZipJson<Record<string, unknown>>(zip, entry.entryName)
    if (!raw) continue
    const override = overrides.get(appName)
    const patched = patchPerGameSettings(raw, appName, override)

    const dest = join(sourcePaths.gamesConfigDir(), rel)
    if (patched === raw) {
      writeFileSync(dest, entry.getData())
    } else {
      writeFileSync(dest, JSON.stringify(patched, null, 2))
    }
    written++
  }
  GameConfig.forgetAll()
  return {
    stage: 'perGameSettings',
    ok: true,
    message: `${written} file(s)`
  }
}

async function applyCredentials(
  zip: AdmZip,
  options: BackupApplyOptions,
  warnings: string[],
  restore = false
): Promise<BackupApplyStageResult> {
  const includeRunner = (r: Runner): boolean =>
    options.includedCredentials[r] !== false

  const credentialOpts: WriteEntryOptions = {
    removeIfMissing: restore,
    mode: 0o600
  }

  let wrote = 0
  for (const [runner, { credentials }] of Object.entries(STORE_FILES)) {
    if (!includeRunner(runner as Runner)) continue
    for (const [source, destInZip] of credentials) {
      if (writeEntry(zip, destInZip, source, credentialOpts)) wrote++
    }
  }

  // Mirror runtime in-memory state so live code sees the restored login
  // without needing a full Zero restart.
  try {
    if (includeRunner('legendary')) LegendaryUser.getUserInfo()
  } catch (err) {
    warnings.push(`Could not mirror Legendary credentials: ${String(err)}`)
  }
  try {
    if (includeRunner('nile')) await NileUser.getUserData()
  } catch (err) {
    warnings.push(`Could not mirror Nile credentials: ${String(err)}`)
  }

  return {
    stage: 'credentials',
    ok: true,
    message: `${wrote} credential file(s)`
  }
}

interface QueuedGameDownload {
  appName: string
  runner: Runner
  platform: InstallPlatform
}

type Entry = Record<string, unknown>
type Overrides = Map<string, PerGamePathOverride>

const overridesOf = ({ perGameOverrides }: BackupApplyOptions): Overrides =>
  new Map(perGameOverrides.map((override) => [override.appName, override]))

const asString = (value: unknown) => (typeof value === 'string' ? value : '')

/** Leaves out the games to download again, or changes them, and queues them */
function takeQueued<T extends Entry>(
  entries: [appName: string, entry: T][],
  overrides: Overrides,
  queue: (appName: string, entry: T) => void,
  whenRemoved?: (entry: T) => T
): [string, T][] {
  return entries.flatMap(([appName, entry]): [string, T][] => {
    if (!overrides.get(appName)?.installAfterImport) return [[appName, entry]]
    queue(appName, entry)
    return whenRemoved ? [[appName, whenRemoved(entry)]] : []
  })
}

const listOf = (entries: unknown, key: string): [string, Entry][] =>
  Array.isArray(entries)
    ? entries.map((entry: Entry) => [asString(entry[key]), entry])
    : []

function removeItchioInstall(entry: Entry): Entry {
  const rest = { ...entry }
  delete rest['install']
  delete rest['caveId']
  delete rest['folder_name']
  return { ...rest, is_installed: false }
}

function applyLibraryCache(
  zip: AdmZip,
  options: BackupApplyOptions,
  queuedDownloads: QueuedGameDownload[],
  restore = false
): BackupApplyStageResult {
  const overrides = overridesOf(options)

  /** Writes a file of the backup after `patch` changed its content */
  const writePatched = <T>(
    entryPath: string,
    destination: string,
    patch: (raw: T) => unknown
  ) => {
    const raw = readZipJson<T>(zip, entryPath)
    if (raw) {
      ensureDir(dirname(destination))
      writeFileSync(destination, JSON.stringify(patch(raw), null, 2))
    } else if (restore) {
      rmSync(destination, { force: true })
    }
  }
  const queue =
    (
      runner: Runner,
      fallback: InstallPlatform,
      info = (entry: Entry) => entry
    ) =>
    (appName: string, entry: Entry) => {
      const platform = info(entry)['platform']
      queuedDownloads.push({
        appName,
        runner,
        platform:
          typeof platform === 'string'
            ? (platform as InstallPlatform)
            : fallback
      })
    }

  writePatched<Record<string, Entry>>(
    BACKUP_PATHS.libraryCache.legendaryInstalled,
    legendaryInstalled,
    (raw) =>
      Object.fromEntries(
        takeQueued(
          Object.entries(raw),
          overrides,
          queue('legendary', 'Windows')
        )
      )
  )
  writePatched<{ installed?: Entry[] }>(
    BACKUP_PATHS.libraryCache.gogInstalled,
    gogInstalledConfigPath,
    (raw) => ({
      ...raw,
      installed: takeQueued(
        listOf(raw.installed, 'appName'),
        overrides,
        queue('gog', 'windows')
      ).map(([, entry]) => entry)
    })
  )
  writePatched<Entry[]>(
    BACKUP_PATHS.libraryCache.nileInstalled,
    nileInstalled,
    (raw) =>
      takeQueued(
        listOf(raw, 'id'),
        overrides,
        queue('nile', 'Windows', () => ({}))
      ).map(([, entry]) => entry)
  )
  // Also the list of owned games, so none may be dropped
  writePatched<{ library?: Entry[] }>(
    BACKUP_PATHS.libraryCache.itchioLibrary,
    itchioLibraryStore.path,
    (raw) => ({
      ...raw,
      library: takeQueued(
        listOf(raw.library, 'app_name'),
        overrides,
        queue(
          'itchio',
          'Windows',
          ({ install }) => (install as Entry | undefined) ?? {}
        ),
        removeItchioInstall
      ).map(([, entry]) => entry)
    })
  )

  for (const { libraryCache } of Object.values(STORE_FILES)) {
    for (const [source, destInZip] of libraryCache) {
      if (destInZip.endsWith('/')) writeFolder(zip, destInZip, source)
      else writeEntry(zip, destInZip, source, { removeIfMissing: restore })
    }
  }

  return { stage: 'libraryCache', ok: true }
}

function applySideloadLibrary(
  zip: AdmZip,
  restore = false
): BackupApplyStageResult {
  const path = BACKUP_PATHS.sideloadLibrary.library
  const raw = readZipJson<{ games?: Entry[] }>(zip, path)
  if (raw) writeEntry(zip, path, sideloadLibraryPath)
  else if (restore) rmSync(sideloadLibraryPath, { force: true })
  return {
    stage: 'sideloadLibrary',
    ok: true,
    message: raw ? `${raw.games?.length ?? 0} game(s)` : 'Not in backup'
  }
}

function applyCategories(zip: AdmZip): BackupApplyStageResult {
  const raw = readZipJson<Record<string, unknown>>(
    zip,
    BACKUP_PATHS.categories.file
  )
  if (!raw) return { stage: 'categories', ok: true, message: 'Not in backup' }

  const categories: Record<string, string[]> = {}
  for (const [name, games] of Object.entries(raw)) {
    if (!Array.isArray(games)) continue
    categories[name] = games.filter((g): g is string => typeof g === 'string')
  }

  configStore.set('games.customCategories', categories)
  return {
    stage: 'categories',
    ok: true,
    message: `${Object.keys(categories).length} category(ies)`
  }
}

function applyPlaytime(zip: AdmZip, restore = false): BackupApplyStageResult {
  const entry = zip.getEntry(BACKUP_PATHS.playtime.file)
  if (!entry) return { stage: 'playtime', ok: true, message: 'Not in backup' }

  const data = readZipJson<unknown>(zip, BACKUP_PATHS.playtime.file)
  if (!isPlaytimeData(data)) throw new Error('Invalid playtime data in backup.')

  // Keep unrelated local games during import, but restore the exact snapshot
  // during rollback (including removing newly imported games).
  const timestamps = restore ? data : mergePlaytime(tsStore.raw_store, data)
  tsStore.replace(timestamps as typeof tsStore.raw_store)
  return {
    stage: 'playtime',
    ok: true,
    message: `${countPlaytimeGames(data)} game(s)`
  }
}

interface WineImportTracker {
  total: number
  pending: Set<string>
}

const wineImportTracker: WineImportTracker = {
  total: 0,
  pending: new Set<string>()
}

export function getWineImportProgressSnapshot() {
  return {
    completed: wineImportTracker.total - wineImportTracker.pending.size,
    total: wineImportTracker.total,
    pending: Array.from(wineImportTracker.pending)
  }
}

function emitWineImportProgress() {
  sendFrontendMessage('wineImportProgress', getWineImportProgressSnapshot())
}

async function applyWineMetadata(
  zip: AdmZip,
  options: BackupApplyOptions,
  warnings: string[],
  wineVersionsQueuedForDownload: string[]
): Promise<BackupApplyStageResult> {
  // Refresh local wine info so we can match versions against what's currently
  // available for download (spec requirement).
  try {
    await updateWineVersionInfos(true)
  } catch (err) {
    warnings.push(`Could not refresh wine versions: ${String(err)}`)
  }

  const backup = readZipJson<{ 'wine-releases'?: WineVersionInfo[] }>(
    zip,
    BACKUP_PATHS.wineMetadata.store
  )
  const backupList = Array.isArray(backup?.['wine-releases'])
    ? backup['wine-releases']
    : []
  if (backupList.length === 0) {
    return { stage: 'wineMetadata', ok: true, message: 'Not in backup' }
  }

  const localList = wineDownloaderInfoStore.get('wine-releases', [])
  const installedLocal = new Set(
    localList.filter((v) => v.isInstalled).map((v) => v.version)
  )
  const knownLocal = new Map(localList.map((v) => [v.version, v]))
  const requested = new Set(options.includedWineVersions)

  if (requested.size === 0) {
    return {
      stage: 'wineMetadata',
      ok: true,
      message: 'No wine versions selected for download'
    }
  }

  const toInstall = backupList
    .filter(
      (v) =>
        v?.isInstalled &&
        !installedLocal.has(v.version) &&
        requested.has(v.version) &&
        !wineImportTracker.pending.has(v.version)
    )
    .map((v) => knownLocal.get(v.version))
    .filter((v): v is WineVersionInfo => !!v)

  if (wineImportTracker.pending.size === 0) wineImportTracker.total = 0

  for (const r of toInstall) {
    wineVersionsQueuedForDownload.push(r.version)
    wineImportTracker.pending.add(r.version)
  }
  wineImportTracker.total += toInstall.length
  emitWineImportProgress()

  // Fire downloads in parallel. Progress ticks reuse the existing
  // progressOfWineManager channel; aggregate completion is broadcast on the
  // wineImportProgress channel so the import wizard's Done step can show
  // "X of Y" and gate its Close + Restart buttons until all installs settle.
  for (const release of toInstall) {
    const onProgress = (state: WineManagerStatus) => {
      sendFrontendMessage('progressOfWineManager', release.version, state)
    }
    void installWineVersion(release, onProgress)
      .catch((err) => {
        logError(
          [`Background wine install failed for ${release.version}:`, err],
          LogPrefix.ImportExport
        )
      })
      .finally(() => {
        sendFrontendMessage('progressOfWineManager', release.version, {
          status: 'idle'
        })
        wineImportTracker.pending.delete(release.version)
        emitWineImportProgress()
      })
  }

  return {
    stage: 'wineMetadata',
    ok: true,
    message: `${toInstall.length} wine version(s) will be installed`
  }
}

const failed = (error: string): BackupApplyResult => ({
  ok: false,
  stages: [],
  gamesQueuedForDownload: [],
  wineVersionsQueuedForDownload: [],
  warnings: [],
  errors: [error]
})

let applyInProgress = false

export async function applyBackup(
  options: BackupApplyOptions,
  restore = false
): Promise<BackupApplyResult> {
  if (applyInProgress) {
    return failed('Another backup import is already in progress.')
  }
  applyInProgress = true
  try {
    return await doApplyBackup(options, restore)
  } finally {
    applyInProgress = false
  }
}

async function doApplyBackup(
  options: BackupApplyOptions,
  restore: boolean
): Promise<BackupApplyResult> {
  const queuedDownloads: QueuedGameDownload[] = []
  const wineVersionsQueuedForDownload: string[] = []
  const warnings: string[] = []
  const errors: string[] = []

  let zip: AdmZip
  try {
    zip = new AdmZip(options.sourcePath)
  } catch (err) {
    return failed(`Could not open archive: ${String(err)}`)
  }

  const manifest = readZipJson<BackupManifest>(zip, BACKUP_PATHS.manifest)
  if (
    !manifest ||
    !isBackupManifest(manifest) ||
    manifest.formatVersion > BACKUP_FORMAT_VERSION
  ) {
    return failed(
      'Archive manifest missing or uses an unsupported format version.'
    )
  }

  const snapshot = restore ? null : await writePreApplySnapshot(options.stages)
  if (!restore && !snapshot) {
    return failed(
      'Could not create a rollback snapshot. Import aborted; nothing was changed.'
    )
  }

  const apply: Record<
    BackupStageId,
    () => BackupApplyStageResult | Promise<BackupApplyStageResult>
  > = {
    globalSettings: () => applyGlobalSettings(zip, options, warnings),
    perGameSettings: () => applyPerGameSettings(zip, options, restore),
    playtime: () => applyPlaytime(zip, restore),
    credentials: () => applyCredentials(zip, options, warnings, restore),
    libraryCache: () =>
      applyLibraryCache(zip, options, queuedDownloads, restore),
    sideloadLibrary: () => applySideloadLibrary(zip, restore),
    categories: () => applyCategories(zip),
    wineMetadata: () =>
      applyWineMetadata(zip, options, warnings, wineVersionsQueuedForDownload)
  }
  const stages: BackupApplyStageResult[] = []

  try {
    for (const stage of Object.keys(apply) as BackupStageId[]) {
      if (options.stages.includes(stage)) stages.push(await apply[stage]())
    }
    if (!restore) await queueGameDownloads(queuedDownloads, warnings)
    logInfo(
      [
        'Applied Zero backup from',
        options.sourcePath,
        `(${stages.length} stage(s), ${queuedDownloads.length} game(s) queued for download)`
      ],
      LogPrefix.ImportExport
    )
  } catch (err) {
    logError(['Apply failed:', err], LogPrefix.ImportExport)
    errors.push(String(err))
  }

  if (snapshot && wineVersionsQueuedForDownload.length > 0) {
    importExportRollbackStore.set('lastSnapshot', {
      ...snapshot,
      wineVersionsInstalled: [...wineVersionsQueuedForDownload]
    })
  }

  return {
    ok: errors.length === 0,
    stages,
    rollbackPath: snapshot?.archivePath,
    gamesQueuedForDownload: queuedDownloads.map((q) => q.appName),
    wineVersionsQueuedForDownload,
    warnings,
    errors
  }
}

async function queueGameDownloads(
  queued: QueuedGameDownload[],
  warnings: string[]
): Promise<void> {
  const { defaultInstallPath } = GlobalConfig.get().getSettings()
  const refreshed = new Set<Runner>()

  for (const { appName, runner, platform } of queued) {
    try {
      let gameInfo = libraryManagerMap[runner].getGameInfo(appName)
      if (!gameInfo && !refreshed.has(runner)) {
        refreshed.add(runner)
        await libraryManagerMap[runner].refresh()
        gameInfo = libraryManagerMap[runner].getGameInfo(appName)
      }
      if (!gameInfo) {
        warnings.push(
          `Could not queue ${appName} for download: not found in the ${runner} library.`
        )
        continue
      }
      await addToQueue({
        type: 'install',
        params: {
          appName,
          runner,
          gameInfo,
          path: defaultInstallPath,
          platformToInstall: platform
        },
        addToQueueTime: Date.now(),
        startTime: 0,
        endTime: 0
      })
    } catch (err) {
      warnings.push(`Could not queue ${appName} for download: ${String(err)}`)
    }
  }
}

export async function rollbackLastImport(): Promise<BackupApplyResult> {
  const snapshot = importExportRollbackStore.get_nodefault('lastSnapshot')
  if (!snapshot || !existsSync(snapshot.archivePath)) {
    return failed('No rollback snapshot available.')
  }

  const result = await applyBackup(
    {
      sourcePath: snapshot.archivePath,
      stages: snapshot.stages,
      overwriteGlobalSettings: true,
      includedAppNames: [],
      includedCredentials: {},
      perGameOverrides: [],
      includedWineVersions: []
    },
    true
  )

  if (result.ok && snapshot.wineVersionsInstalled?.length) {
    const releases = wineDownloaderInfoStore.get('wine-releases', [])
    for (const version of snapshot.wineVersionsInstalled) {
      const release = releases.find(
        (r) => r.version === version && r.isInstalled
      )
      if (!release) continue
      try {
        await removeWineVersion(release)
      } catch (err) {
        result.warnings.push(
          `Could not remove wine version ${version}: ${String(err)}`
        )
      }
    }
  }

  if (result.ok) {
    try {
      rmSync(snapshot.archivePath, { force: true })
    } catch (err) {
      logError(
        ['Could not delete rollback snapshot after use:', err],
        LogPrefix.ImportExport
      )
    }
    importExportRollbackStore.delete('lastSnapshot')
  }

  return result
}
