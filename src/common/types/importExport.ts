import type { Runner } from 'common/types'

export type BackupStageId =
  | 'globalSettings'
  | 'perGameSettings'
  | 'playtime'
  | 'credentials'
  | 'libraryCache'
  | 'wineMetadata'
  | 'sideloadLibrary'
  | 'categories'

type BackupPlatform = 'linux' | 'darwin' | 'win32'

export interface BackupManifest {
  formatVersion: number
  createdAt: string
  heroicVersion: string
  platform: BackupPlatform
  stages: BackupStageId[]
  counts: {
    perGameSettings: number
    installedGames: Partial<Record<Runner, number>>
    credentials: CredentialPresence
    fixesIncluded: boolean
    themesIncluded: boolean
    wineVersions: number
    sideloadGames: number
    categories?: number
    playtimeGames?: number
  }
}

type CredentialPresence = Partial<Record<Runner, boolean>>

export interface BackupExportOptions {
  outputPath: string
  stages: BackupStageId[]
}

export interface BackupExportResult {
  success: boolean
  path?: string
  error?: string
  manifest?: BackupManifest
}

export interface DiscoveredBackup {
  path: string
  fileName: string
  modifiedAt: number
  size: number
}

export interface BackupDiscoveryResult {
  directory: string
  backups: DiscoveredBackup[]
}

export interface CredentialValidation {
  runner: Runner
  present: boolean
  displayName?: string
}

export interface PerGamePathIssue {
  appName: string
  title: string
  runner: Runner
  installPath?: string
  installBroken: boolean
  prefixPath?: string
  prefixBroken: boolean
}

export interface WineVersionIssue {
  version: string
  downloadable: boolean
}

export interface InstalledGameSummary {
  appName: string
  title: string
  runner: Runner
  installPath: string
}

export interface BackupValidationReport {
  ok: boolean
  manifest: BackupManifest
  perGameAppNames: string[]
  gameTitles: Record<string, { title: string; runner: Runner }>
  platformMatches: boolean
  credentials: CredentialValidation[]
  pathIssues: PerGamePathIssue[]
  installedOK: InstalledGameSummary[]
  missingWineVersions: WineVersionIssue[]
  errors: string[]
  warnings: string[]
}

export interface PerGamePathOverride {
  appName: string
  installAfterImport?: boolean
  prefixPath?: string
  useDefaultPrefix?: boolean
}

export interface BackupApplyOptions {
  sourcePath: string
  stages: BackupStageId[]
  overwriteGlobalSettings: boolean
  includedAppNames: string[]
  includedCredentials: Partial<Record<Runner, boolean>>
  perGameOverrides: PerGamePathOverride[]
  includedWineVersions: string[]
}

export interface BackupApplyStageResult {
  stage: BackupStageId
  ok: boolean
  message?: string
}

export interface BackupApplyResult {
  ok: boolean
  stages: BackupApplyStageResult[]
  rollbackPath?: string
  gamesQueuedForDownload: string[]
  wineVersionsQueuedForDownload: string[]
  warnings: string[]
  errors: string[]
}

export interface BackupRollbackSnapshot {
  createdAt: string
  archivePath: string
  stages: BackupStageId[]
  sourceManifest: BackupManifest
  wineVersionsInstalled?: string[]
}

export interface HeroicData {
  folders: string[]
  /** The last start brought the data to Zero */
  isImported: boolean
}

/** Only answers when Zero does not restart */
export type HeroicImportError = 'running' | { error: string }
