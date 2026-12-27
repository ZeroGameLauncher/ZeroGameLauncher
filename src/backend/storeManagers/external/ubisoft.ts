import { execFile } from 'child_process'
import { existsSync } from 'graceful-fs'
import { basename, normalize } from 'path'
import { promisify } from 'util'
import type { ExternalGameInfo } from './library'

const INSTALLS = 'HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs'

/** @returns The folders in which Ubisoft Connect installed games, by their id */
export async function getUbisoftFolders() {
  const { stdout } = await promisify(execFile)(
    'cmd.exe',
    // Without `chcp`, letters like ® get lost
    ['/d', '/c', `chcp 65001 >nul & reg query ${INSTALLS} /s /v InstallDir`],
    { windowsHide: true }
  ).catch((error: { code?: unknown }) => {
    // There are none
    if (error.code === 1) return { stdout: '' }
    throw error
  })
  const found = stdout.matchAll(/\\Installs\\(\d+)\s+InstallDir +REG_SZ +(.+)/g)
  return new Map([...found].map(([, id, path]) => [id, normalize(path.trim())]))
}

/** The folders have the names of the games, such as `WATCH_DOGS2` */
const toTitle = (folder: string) =>
  basename(folder)
    .replaceAll('_', ' ')
    .replaceAll('’', "'")
    .replace(/(?<=[a-z]{2})(?=\d+$)/i, ' ')

export async function findUbisoftGames(): Promise<ExternalGameInfo[]> {
  return [...(await getUbisoftFolders())]
    .filter(([, folder]) => existsSync(folder))
    .map(([id, folder]) => ({
      id,
      title: toTitle(folder),
      folder,
      launchUrl: `uplay://launch/${id}/0`
    }))
}
