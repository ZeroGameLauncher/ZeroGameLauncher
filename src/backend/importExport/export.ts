import { app } from 'electron'
import { statSync } from 'graceful-fs'
import { posix } from 'path'
import AdmZip from 'adm-zip'

import { logError, logInfo, LogPrefix } from 'backend/logger'
import { configStore, tsStore } from 'backend/constants/key_value_stores'
import { sideloadLibraryPath } from 'backend/storeManagers/sideload/electronStores'
import type { Runner } from 'common/types'
import type {
  BackupManifest,
  BackupExportOptions,
  BackupExportResult
} from 'common/types/importExport'

import {
  BACKUP_FORMAT_VERSION,
  BACKUP_PATHS,
  countInFile,
  emptyCounts,
  toBackupPlatform
} from './constants'
import { STORE_FILES } from './files'
import { sourcePaths, countPlaytimeGames } from './paths'

function addFileIfExists(
  zip: AdmZip,
  sourceFile: string,
  destInZip: string
): boolean {
  if (!statSync(sourceFile, { throwIfNoEntry: false })?.isFile()) return false
  const { dir, base } = posix.parse(destInZip)
  zip.addLocalFile(sourceFile, dir, base)
  return true
}

function addFolderIfExists(
  zip: AdmZip,
  sourceDir: string,
  destInZip: string
): number {
  if (!statSync(sourceDir, { throwIfNoEntry: false })?.isDirectory()) return 0
  const before = zip.getEntries().length
  zip.addLocalFolder(sourceDir, destInZip.replace(/\/$/, ''))
  return zip.getEntries().length - before
}

const addJson = (zip: AdmZip, destInZip: string, content: unknown) =>
  zip.addFile(destInZip, Buffer.from(JSON.stringify(content, null, 2), 'utf-8'))

export async function exportBackup(
  options: BackupExportOptions
): Promise<BackupExportResult> {
  const { outputPath, stages } = options
  const zip = new AdmZip()

  const manifest: BackupManifest = {
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    heroicVersion: app.getVersion(),
    platform: toBackupPlatform(),
    stages: [...stages],
    counts: emptyCounts()
  }

  const { counts } = manifest

  try {
    if (stages.includes('globalSettings')) {
      addFileIfExists(
        zip,
        sourcePaths.globalConfig(),
        BACKUP_PATHS.globalSettings.config
      )
      counts.fixesIncluded =
        addFolderIfExists(
          zip,
          sourcePaths.fixesDir(),
          BACKUP_PATHS.globalSettings.fixesDir
        ) > 0
      const themesDir = sourcePaths.customThemesDir()
      if (themesDir) {
        counts.themesIncluded =
          addFolderIfExists(
            zip,
            themesDir,
            BACKUP_PATHS.globalSettings.themesDir
          ) > 0
      }
    }

    if (stages.includes('perGameSettings')) {
      addFolderIfExists(
        zip,
        sourcePaths.gamesConfigDir(),
        BACKUP_PATHS.perGameSettings.dir
      )
      counts.perGameSettings = zip
        .getEntries()
        .filter(({ entryName }) =>
          /^[^/]+\.json$/.test(
            entryName.replace(BACKUP_PATHS.perGameSettings.dir, '')
          )
        ).length
    }

    if (stages.includes('playtime')) {
      const timestamps = tsStore.raw_store
      addJson(zip, BACKUP_PATHS.playtime.file, timestamps)
      counts.playtimeGames = countPlaytimeGames(timestamps)
    }

    const stores = Object.entries(STORE_FILES) as [
      Runner,
      (typeof STORE_FILES)[Runner] & object
    ][]

    if (stages.includes('credentials')) {
      for (const [runner, { credentials }] of stores) {
        const [isLoggedIn] = credentials.map((file) =>
          addFileIfExists(zip, ...file)
        )
        counts.credentials[runner] = isLoggedIn
      }
    }

    if (stages.includes('libraryCache')) {
      for (const [runner, { libraryCache, installed }] of stores) {
        for (const [source, destInZip] of libraryCache) {
          const add = destInZip.endsWith('/')
            ? addFolderIfExists
            : addFileIfExists
          add(zip, source, destInZip)
        }
        if (!installed) continue
        const [source, destInZip, getList] = installed
        if (addFileIfExists(zip, source, destInZip)) {
          counts.installedGames[runner] = countInFile(source, getList)
        }
      }
    }

    if (stages.includes('sideloadLibrary')) {
      const destInZip = BACKUP_PATHS.sideloadLibrary.library
      if (addFileIfExists(zip, sideloadLibraryPath, destInZip)) {
        counts.sideloadGames = countInFile(
          sideloadLibraryPath,
          (data) => data.games
        )
        counts.installedGames.sideload = counts.sideloadGames
      }
    }

    if (stages.includes('categories')) {
      const categories = configStore.get('games.customCategories', {})
      addJson(zip, BACKUP_PATHS.categories.file, categories)
      counts.categories = Object.keys(categories).length
    }

    if (stages.includes('wineMetadata')) {
      if (
        addFileIfExists(
          zip,
          sourcePaths.wineInfo(),
          BACKUP_PATHS.wineMetadata.store
        )
      ) {
        counts.wineVersions = countInFile(sourcePaths.wineInfo(), (data) =>
          data['wine-releases']?.filter(
            (release: { isInstalled?: boolean }) => release?.isInstalled
          )
        )
      }
    }

    addJson(zip, BACKUP_PATHS.manifest, manifest)
    await zip.writeZipPromise(outputPath)

    logInfo(['Exported Zero backup to', outputPath], LogPrefix.ImportExport)
    return { success: true, path: outputPath, manifest }
  } catch (error) {
    logError(['Failed to export Zero backup:', error], LogPrefix.ImportExport)
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
