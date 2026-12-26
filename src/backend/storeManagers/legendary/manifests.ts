import { readFile, readdir, rm } from 'fs/promises'
import { join } from 'path'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'
import { getQueueInformation } from 'backend/downloadmanager/downloadqueue'
import type { InstalledJsonMetadata } from 'common/types/legendary'
import { legendaryConfigPath, legendaryInstalled } from './constants'

/**
 * Deletes the file lists of versions that are not installed anymore. Legendary
 * needs those of installed games for updates and repairs.
 * @param appName The game that was updated or uninstalled
 */
export async function removeOldManifests(appName: string) {
  // Those of games that are downloading are not listed as installed yet
  const isDownloading = getQueueInformation().elements.some(
    ({ params }) => params.runner === 'legendary' && params.appName !== appName
  )
  if (isDownloading) return

  try {
    const installed: Record<string, InstalledJsonMetadata> = JSON.parse(
      await readFile(legendaryInstalled, 'utf-8')
    )
    // The names Legendary gives them, older ones are without the platform
    const used = new Set(
      Object.values(installed).flatMap(({ app_name, platform, version }) =>
        [`${app_name}_${platform}_${version}`, `${app_name}_${version}`].map(
          (name) => `${name.replace(/[<>:"/\\|?*]/g, '')}.manifest`
        )
      )
    )
    const folder = join(legendaryConfigPath, 'manifests')
    const unused = (await readdir(folder)).filter(
      (file) => file.endsWith('.manifest') && !used.has(file)
    )
    await Promise.all(unused.map(async (file) => rm(join(folder, file))))
    logInfo(['Removed', unused.length, 'old manifests'], LogPrefix.Legendary)
  } catch (error) {
    logWarning(['Could not remove old manifests:', error], LogPrefix.Legendary)
  }
}
