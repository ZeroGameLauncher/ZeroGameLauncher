import { logWarning, LogPrefix, logError } from 'backend/logger'
import { createHash } from 'crypto'
import { join } from 'path'
import { pipeline } from 'stream/promises'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync
} from 'graceful-fs'

import { VersionInfo, Type, WineVersionInfo } from 'common/types'
import {
  fetchReleases,
  isCompatibleDownload,
  getFolderSize
} from './downloader_utils'
import {
  axiosClient,
  calculateEta,
  downloadFile,
  extractFiles
} from 'backend/utils'
import type { WineManagerStatus } from 'common/types'
import { backendEvents } from 'backend/backend_events'

const github = (repository: string) =>
  `https://api.github.com/repos/${repository}/releases`

const REPOSITORIES: Record<Type, string> = {
  'GE-Proton': github('GloriousEggroll/proton-ge-custom'),
  'Wine-Crossover': github('Heroic-Games-Launcher/wine-crossover'),
  'Wine-Staging-macOS': github('Gcenx/macOS_Wine_builds'),
  'Game-Porting-Toolkit': github('Gcenx/game-porting-toolkit'),
  'Proton-CachyOS': github('CachyOS/proton-cachyos')
}

/** The newest `count` releases of each repository which can be reached */
export async function getAvailableVersions(
  repositories: Type[],
  count: number
): Promise<VersionInfo[]> {
  const releases: VersionInfo[] = []

  for (const type of repositories) {
    try {
      const url = REPOSITORIES[type]
      releases.push(...(await fetchReleases({ type, url, count })))
    } catch (error) {
      logError(error, LogPrefix.WineDownloader)
    }
  }

  return releases
}

interface installProps {
  versionInfo: WineVersionInfo
  installDir: string
  overwrite?: boolean
  onProgress?: (state: WineManagerStatus) => void
  abortSignal?: AbortSignal
}

/**
 * Installs a given version to the given installation directory.
 *
 * @param versionInfo the version to install
 * @param installDir absolute path to installation directory
 * @param overwrite allow overwriting existing version installation
 * @defaultValue false
 * @param onProgress callback to get installation progress
 * @defaultValue void
 * @returns * resolves with updated {@link VersionInfo} and the full installation
 *            directory
 *          * rejects with an {@link Error}
 */
export async function installVersion({
  versionInfo,
  installDir,
  overwrite = false,
  onProgress = () => {},
  abortSignal
}: installProps): Promise<{ versionInfo: VersionInfo; installDir: string }> {
  if (!versionInfo.download) {
    throw new Error(`No download link provided for ${versionInfo.version}!`)
  }
  if (!isCompatibleDownload(versionInfo.type, versionInfo.download)) {
    throw new Error(
      `Download for ${versionInfo.version} is not compatible with ${process.arch}. Refresh the compatibility-tool list.`
    )
  }

  const archiveName = versionInfo.download.split('/').at(-1)!
  const archive = join(installDir, archiveName)
  const installSubDir =
    versionInfo.installDir || join(installDir, versionInfo.version)
  const backupDir = `${installSubDir}_backup`

  mkdirSync(installDir, { recursive: true })
  const wasInstalled = existsSync(installSubDir)
  if (wasInstalled && !overwrite) {
    logWarning(
      `${versionInfo.version} is already installed. Skip installing!`,
      LogPrefix.WineDownloader
    )
    versionInfo.disksize = getFolderSize(installSubDir)
    return { versionInfo, installDir: installSubDir }
  }
  rmSync(archive, { force: true })

  let isOldMoved = false
  try {
    const checksum = versionInfo.checksum
      ? (
          await axiosClient.get<string>(versionInfo.checksum, {
            responseType: 'text'
          })
        ).data
      : undefined

    await downloadFile({
      url: versionInfo.download,
      dest: installDir,
      progressCallback: (bytes, speed, percentage) =>
        onProgress({
          status: 'downloading',
          percentage,
          eta: calculateEta(bytes, speed, versionInfo.downsize)!,
          avgSpeed: speed
        }),
      abortSignal
    })

    if (!checksum) {
      logWarning(
        `No checksum provided. Download of ${versionInfo.version} could be invalid!`,
        LogPrefix.WineDownloader
      )
    } else if (!checksum.includes(await sha512(archive))) {
      throw new Error('Checksum verification failed')
    }

    if (wasInstalled) {
      rmSync(backupDir, { recursive: true, force: true })
      renameSync(installSubDir, backupDir)
      isOldMoved = true
    }
    mkdirSync(installSubDir)
    onProgress({ status: 'unzipping' })
    const { error } = await extractFiles({
      path: archive,
      destination: installSubDir
    })
    if (error) throw new Error(error)
    abortSignal?.throwIfAborted()
  } catch (error) {
    // A failed or aborted update keeps the version which is already installed
    if (isOldMoved || !wasInstalled) {
      rmSync(installSubDir, { recursive: true, force: true })
    }
    if (isOldMoved) renameSync(backupDir, installSubDir)
    throw new Error(`Installation of ${versionInfo.version} failed: ${error}`)
  } finally {
    rmSync(archive, { force: true })
  }

  rmSync(backupDir, { recursive: true, force: true })
  versionInfo.disksize = getFolderSize(installSubDir)
  backendEvents.emit('wineVersionInstalled', versionInfo, installDir)
  return { versionInfo, installDir: installSubDir }
}

async function sha512(file: string) {
  const hash = createHash('sha512')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}
