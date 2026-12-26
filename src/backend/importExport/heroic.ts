import { spawnSync } from 'child_process'
import { app } from 'electron'
import { cp, lstat, mkdir, readFile, rename, writeFile } from 'fs/promises'
import { closeSync, existsSync, openSync } from 'graceful-fs'
import { basename, dirname, join } from 'path'

import type { HeroicData, HeroicImportError } from 'common/types/importExport'
import { isLinux, isWindows } from 'backend/constants/environment'
import { configStore } from 'backend/constants/key_value_stores'
import { userHome } from 'backend/constants/paths'
import { DROPPED, portableData, updatePaths } from 'backend/constants/portable'
import {
  isRunning as isDownloading,
  pauseCurrentDownload
} from 'backend/downloadmanager/downloadqueue'
import { logError, logInfo, LogPrefix } from 'backend/logger'
import { handleExit } from 'backend/utils'
import { removeAll } from 'backend/utils/filesystem'

const FLATPAK = '.var/app/com.heroicgameslauncher.hgl/config/heroic'

/** Only in portable mode, or it would be the folder Zero uses itself */
function heroicFolders() {
  if (!portableData) return []
  const folders = [join(app.getPath('appData'), 'heroic')]
  if (isLinux) folders.push(join(userHome, FLATPAK))
  return folders.filter((folder) =>
    ['config.json', 'store'].some((name) => existsSync(join(folder, name)))
  )
}

/** Its logins are locked or half written then */
function isHeroicRunning(folder: string) {
  if (!isWindows) {
    return spawnSync('pgrep', ['-xi', 'heroic']).status === 0
  }
  try {
    closeSync(openSync(join(folder, 'lockfile'), 'r'))
    return false
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT'
  }
}

/** The next start of Zero sorts what is in `data/heroic` */
const target = join(portableData ?? '', 'heroic')
/** Complete copies only get that name */
const unfinished = `${target}.import`

let isCopying = false
let wasAsked = false

/** @param isStart Once per start, and not if the user does not want it */
export function findHeroic(isStart: boolean): HeroicData {
  const folders = heroicFolders()
  if (!isStart) return { folders, isImported: false }

  const answer = configStore.get_nodefault('heroicImport')
  if (wasAsked || !portableData || answer === 'never') {
    return { folders: [], isImported: false }
  }
  wasAsked = true
  if (!isCopying) void removeAll(unfinished)
  if (answer === 'done') configStore.set('heroicImport', 'never')
  return { folders, isImported: answer === 'done' }
}

async function copyData(folder: string) {
  await removeAll(unfinished)
  await cp(folder, unfinished, {
    recursive: true,
    verbatimSymlinks: true,
    filter: async (path) => {
      const isCache =
        dirname(path) === folder
          ? DROPPED.test(basename(path))
          : dirname(dirname(path)) === join(folder, 'Partitions') &&
            /Cache$/.test(basename(path))
      if (isCache) return false
      const file = await lstat(path)
      // Windows only lets administrators create links
      return (
        file.isFile() ||
        file.isDirectory() ||
        (file.isSymbolicLink() && !isWindows)
      )
    }
  })

  const config = join(unfinished, 'store', 'config.json')
  const settings: unknown = existsSync(config)
    ? JSON.parse(await readFile(config, 'utf-8'))
    : {}
  await mkdir(dirname(config), { recursive: true })
  await writeFile(
    config,
    JSON.stringify({ ...(settings as object), heroicImport: 'done' })
  )
  updatePaths(unfinished, [[folder, target]])
  await rename(unfinished, target)
}

/** Copies the data of Heroic, which is only read, and restarts Zero */
export async function importHeroic(folder: string): Promise<HeroicImportError> {
  if (isCopying || !heroicFolders().includes(folder)) {
    return { error: folder }
  }
  if (isHeroicRunning(folder)) return 'running'

  isCopying = true
  try {
    logInfo(['Importing the data of', folder], LogPrefix.ImportExport)
    await copyData(folder)
  } catch (error) {
    logError(['Import from Heroic failed:', error], LogPrefix.ImportExport)
    await removeAll(unfinished)
    return { error: String(error) }
  } finally {
    isCopying = false
  }
  // Or it asks whether to quit
  if (isDownloading()) pauseCurrentDownload()
  await handleExit({})
  return { error: '' }
}
