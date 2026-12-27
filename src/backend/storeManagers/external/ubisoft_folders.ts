import { execFile } from 'child_process'
import { normalize } from 'path'
import { promisify } from 'util'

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
