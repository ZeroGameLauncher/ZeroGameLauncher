import { wait } from 'backend/utils/with_timeout'
import { isAxiosError } from 'axios'
import { createHash, verify } from 'crypto'
import { app } from 'electron'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  renameSync
} from 'graceful-fs'
import i18next from 'i18next'
import { dirname, join } from 'path'
import { pipeline } from 'stream/promises'

import type { AppUpdate } from 'common/types'
import { built } from 'common/build'
import { REPO_URL } from 'common/utils'
import { GlobalConfig } from './config'
import { isMac, isWindows } from './constants/environment'
import { portableData, portableRoot, zeroExe } from './constants/portable'
import { showDialogBoxModalAuto } from './dialog'
import { addHandler, addListener, sendFrontendMessage } from './ipc'
import { logError, logInfo, LogPrefix, logWarning } from './logger'
import { axiosClient, downloadFile, handleExit, spawnAsync } from './utils'
import { removeAll } from './utils/filesystem'

/** Only builds signed with the private part of this key are installed */
const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEATSyagoNjE6Znl3aUL9atcA2i5XlsVb7QbamXzfbG3Ps=
-----END PUBLIC KEY-----
`
const DOWNLOADS = `${REPO_URL}/releases/latest/download`
const RELEASE = `${REPO_URL.replace('github.com', 'api.github.com/repos')}/releases/latest`
/** The signed description of a build, and the build itself */
const system =
  (isWindows ? 'Windows' : isMac ? 'macOS' : 'Linux') +
  (process.arch === 'arm64' ? '-ARM64' : '-x64')
const PROGRAM_FILE = `Zero-${system}-Portable.${isWindows ? 'zip' : 'tar.gz'}`
const INFO_FILE = `Zero_update-${system}.json`
const CHECK_MS = 12 * 60 * 60_000
/**
 * Puts the new Zero.app in place of the old one, which is given with the update
 * folder. macOS has no starter that does this, so it runs once Zero has ended.
 */
const MAC_INSTALL = `cd "$1" && rm -rf old && mkdir old && mv "$2" old &&
if mv ready/Zero.app "$2"; then rm -rf ready; else mv old/* "$2"; fi
open "$2"`

interface Build {
  version: string
  /** Older releases do not tell it */
  commit?: string
  /** Several builds can have the same version, the latest one is the newest */
  built: number
  sha256: string
}

interface SignedBuild {
  /** A `Build` as text, exactly as it was signed */
  info: string
  signature: string
}

export function readBuild({ info, signature }: SignedBuild, key = PUBLIC_KEY) {
  const isValid = verify(
    null,
    Buffer.from(info),
    key,
    Buffer.from(signature, 'base64')
  )
  if (!isValid) throw new Error('The signature of the update is wrong')
  return JSON.parse(info) as Build
}

let update: AppUpdate | undefined

function setUpdate(changed: AppUpdate) {
  update = changed
  sendFrontendMessage('appUpdate', changed)
}

/** A slow connection gets more than one chance */
export async function keepTrying<T>(
  action: () => Promise<T>,
  tries = 6,
  pauseMs = 5000
): Promise<T> {
  for (; ; tries--) {
    try {
      return await action()
    } catch (error) {
      const hasAnswer = isAxiosError(error) && error.response
      if (tries <= 1 || hasAnswer) throw error
      logWarning(['Trying again:', error], LogPrefix.Backend)
      await wait(pauseMs)
    }
  }
}

/** The latest build, unless this one is newer or the same */
async function fetchNewerBuild(tries?: number) {
  const { data } = await keepTrying(
    () =>
      axiosClient.get<SignedBuild>(`${DOWNLOADS}/${INFO_FILE}`, {
        timeout: 30_000
      }),
    tries
  )
  const latest = readBuild(data)
  return latest.built > built ? latest : undefined
}

/** What is under the heading `Changes`. publish.yml puts the downloads after it */
export const readChanges = (page: string) =>
  page
    .split(/<h\d[^>]*>\s*Changes\s*<\/h\d>/)[1]
    ?.split('<p>Unpack it anywhere')[0]
    .trim() || undefined

async function fetchChanges() {
  try {
    const { data } = await axiosClient.get<{ body_html?: string }>(RELEASE, {
      headers: { Accept: 'application/vnd.github.html+json' },
      timeout: 10_000
    })
    return readChanges(data.body_html ?? '')
  } catch (error) {
    logWarning(['Could not get the changes:', error], LogPrefix.Backend)
    return undefined
  }
}

const isInstalling = () =>
  update?.status === 'downloading' || update?.status === 'ready'

/** Looks for a newer Zero. Returns false when that did not work */
async function check(tries?: number) {
  if (isInstalling()) return true
  try {
    const latest = await fetchNewerBuild(tries)
    const changes = latest && (await fetchChanges())
    // The download may have been started in the meantime
    if (isInstalling()) return true
    if (latest) {
      const { version, commit } = latest
      setUpdate({ status: 'available', version, commit, changes })
    } else setUpdate({ status: 'current' })
    return true
  } catch (error) {
    logWarning(['Could not check for a new Zero:', error], LogPrefix.Backend)
    return false
  }
}

const checkInBackground = () => {
  if (GlobalConfig.get().getSettings().checkForAppUpdates) void check()
}

/** The starter puts the files in `ready` in place, before it starts the program */
async function download(folder: string) {
  const packed = join(folder, PROGRAM_FILE)
  const unpacked = join(folder, 'unpacked')
  let details = { ...update }
  setUpdate({ ...details, status: 'downloading', percent: 0 })
  try {
    const latest = await fetchNewerBuild()
    if (!latest) throw new Error('The new version is gone')
    // It may be newer than the one that was found before
    details = {
      ...details,
      version: latest.version,
      commit: latest.commit
    }
    await removeAll(folder)
    mkdirSync(unpacked, { recursive: true })
    await keepTrying(() =>
      downloadFile({
        url: `${DOWNLOADS}/${PROGRAM_FILE}`,
        dest: packed,
        progressCallback: (bytes, speed, percent) =>
          setUpdate({
            ...details,
            status: 'downloading',
            percent: Math.floor(percent)
          })
      })
    )
    const hash = createHash('sha256')
    await pipeline(createReadStream(packed), hash)
    if (hash.digest('hex') !== latest.sha256) {
      throw new Error('The downloaded file is not the signed one')
    }

    // Other programs named tar cannot read zip files on Windows
    const tar = isWindows
      ? join(process.env.SystemRoot ?? '', 'System32', 'tar.exe')
      : 'tar'
    const { code, stderr } = await spawnAsync(
      tar,
      ['-xf', packed, '-C', unpacked],
      { windowsHide: true }
    )
    if (code) throw new Error(stderr)
    await removeAll(packed)
    renameSync(unpacked, join(folder, 'ready'))
    logInfo(
      `Zero ${latest.version} is ready to be installed`,
      LogPrefix.Backend
    )
    setUpdate({ ...details, status: 'ready' })
  } catch (error) {
    logError(['Could not download the new Zero:', error], LogPrefix.Backend)
    setUpdate({ ...details, status: 'available' })
    showDialogBoxModalAuto({
      title: i18next.t('app-update.failed'),
      message: i18next.t('app-update.failed-message'),
      type: 'ERROR'
    })
  }
}

addHandler('getAppUpdate', () => update)
// Someone waits for the answer, so not many tries
addHandler('checkForAppUpdate', async () => check(1))

export function initUpdater() {
  if (!portableRoot || !portableData || !built) return
  // Next to the program, where the starter looks for it
  const folder = join(portableRoot, 'zero_update')

  addListener('installAppUpdate', () => {
    if (update?.status === 'available') void download(folder)
    if (update?.status === 'ready') {
      const bundle = join(dirname(app.getPath('exe')), '..', '..')
      void handleExit(
        isMac
          ? {
              execPath: '/bin/sh',
              args: ['-c', MAC_INSTALL, 'sh', folder, bundle]
            }
          : { execPath: zeroExe(), args: ['--update'] }
      )
    }
  })

  // Files that were in use are put in place at another start
  if (existsSync(join(folder, 'ready'))) return setUpdate({ status: 'ready' })
  // The version before this one. Until 0.5.0 it was in the data folder.
  for (const path of [
    folder,
    join(portableData, 'update'),
    join(portableData, 'Zero.exe.old')
  ]) {
    removeAll(path).catch((error) =>
      logWarning([`Could not remove ${path}:`, error], LogPrefix.Backend)
    )
  }
  checkInBackground()
  setInterval(checkInBackground, CHECK_MS)
}
