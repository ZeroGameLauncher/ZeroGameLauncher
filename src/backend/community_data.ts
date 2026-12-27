import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { existsSync, readFileSync } from 'graceful-fs'
import type {
  AntiCheatInfo,
  KnownFixesFile,
  ReleasesInfo,
  Runner
} from 'common/types'
import { storeMap } from 'common/utils'
import { backendEvents } from 'backend/backend_events'
import { isMac, isWindows } from 'backend/constants/environment'
import { toolsPath } from 'backend/constants/paths'
import { logDebug, logInfo, LogPrefix, logWarning } from 'backend/logger'
import { runOnceWhenOnline } from 'backend/online_monitor'
import { axiosClient } from 'backend/utils'

const RAW_GITHUB = 'https://raw.githubusercontent.com'
const fixesPath = join(toolsPath, 'known_fixes.json')
const anticheatDataPath = join(toolsPath, 'areweanticheatyet.json')

/** Learns the latest versions of wine/proton/gptk and of the files below */
export const fetchLatestReleases = () => {
  runOnceWhenOnline(async () => {
    try {
      const { data } = await axiosClient.get<ReleasesInfo>(
        `${RAW_GITHUB}/ZeroGameLauncher/ZeroGameLauncher/data/release-data.json`
      )
      backendEvents.emit('releasesInfoReady', data)
    } catch (error) {
      logWarning(
        `Failed download of information about latest releases: ${error}`,
        LogPrefix.Backend
      )
    }
  })
}

async function downloadIfChanged(
  name: string,
  url: string,
  path: string,
  latestHash?: string
) {
  if (latestHash && existsSync(path)) {
    const hash = createHash('md5').update(await readFile(path))
    if (hash.digest('hex') === latestHash) {
      logDebug(`${name} data did not change. Skipping.`, LogPrefix.Backend)
      return
    }
  }

  runOnceWhenOnline(async () => {
    try {
      const { data } = await axiosClient.get<ArrayBuffer>(
        `${RAW_GITHUB}/${url}`,
        { responseType: 'arraybuffer' }
      )
      await writeFile(path, Buffer.from(data))
      logInfo(`${name} data downloaded`, LogPrefix.Backend)
    } catch (error) {
      logWarning(`Failed download of ${name} data: ${error}`, LogPrefix.Backend)
    }
  })
}

backendEvents.on('releasesInfoReady', ({ knownFixesSha, anticheatFiles }) => {
  void downloadIfChanged(
    'Known Fixes',
    'Heroic-Games-Launcher/known-fixes/main/known_fixes.json',
    fixesPath,
    knownFixesSha
  )
  if (isWindows) return
  void downloadIfChanged(
    'AreWeAntiCheatYet',
    isMac
      ? 'ZeroGameLauncher/ZeroGameLauncher/data/mac-anticheat.json'
      : 'AreWeAntiCheatYet/AreWeAntiCheatYet/HEAD/games.json',
    anticheatDataPath,
    isMac ? anticheatFiles.shaMac : anticheatFiles.shaLinux
  )
})

export function getKnownFixesFor(appName: string, runner: Runner) {
  if (runner === 'sideload') return null
  if (!existsSync(fixesPath)) return null

  try {
    const fixesContent = JSON.parse(
      readFileSync(fixesPath, 'utf-8')
    ) as KnownFixesFile

    return fixesContent[storeMap[runner]]?.[appName] ?? null
  } catch (error) {
    // if we fail to download the json file, it can be malformed causing
    // JSON.parse to throw an exception
    logWarning(['Known fixes could not be loaded, ignoring.', error])
    return null
  }
}

export async function gameAnticheatInfo(
  appNamespace: string | undefined
): Promise<AntiCheatInfo | null> {
  if (appNamespace === undefined) return null
  if (isWindows) return null

  try {
    const data = await readFile(anticheatDataPath, 'utf-8')
    const jsonData = JSON.parse(data)
    return jsonData.find((info: AntiCheatInfo) => {
      const namespace = info.storeIds.epic?.namespace
      if (namespace) {
        return namespace.toLowerCase().includes(appNamespace.toLowerCase())
      } else {
        return false
      }
    })
  } catch (err) {
    logWarning(
      ['Failed to read AreWeAntiCheatYet file:', err],
      LogPrefix.Backend
    )
    return null
  }
}
