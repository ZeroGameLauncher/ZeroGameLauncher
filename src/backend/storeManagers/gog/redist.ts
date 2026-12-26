// Manage redist required by games and push them to download queue
// as Galaxy Common Redistributables

import path from 'path'
import { hostname } from 'os'
import { existsSync } from 'fs'
import { readdir, readFile } from 'fs/promises'
import { logError, logInfo, LogPrefix } from 'backend/logger'
import {
  GOGRedistManifest,
  GOGv1Manifest,
  GOGv2Manifest
} from 'common/types/gog'
import { libraryManagerMap } from '..'
import { GlobalConfig } from 'backend/config'
import {
  addToQueue,
  getQueueInformation
} from 'backend/downloadmanager/downloadqueue'
import { DMQueueElement } from 'common/types'
import type { InstallResult } from 'common/types/game_manager'
import { GOGUser } from './user'
import { isOnline } from 'backend/online_monitor'
import { axiosClient } from 'backend/utils'
import { gogdlConfigPath, gogRedistPath } from './constants'
import { gamesConfigPath } from 'backend/constants/paths'
import { configStore } from 'backend/constants/key_value_stores'
import { isWindows } from 'backend/constants/environment'
import LogWriter from '../../logger/log_writer'

/** Only of this computer, the folder of Zero can move to another one */
function getInstalledRedists() {
  const stored = configStore.get_nodefault('gogRedists')
  return stored?.computer === hostname() ? stored.installed : {}
}

/** Windows keeps what they install, a Wine prefix is new for every game */
export function isRedistNeeded(id: string, version?: string) {
  const installed = getInstalledRedists()[id]
  return !isWindows || !installed || (!!version && version !== installed)
}

export function rememberRedist(id: string, version: string) {
  configStore.set('gogRedists', {
    computer: hostname(),
    installed: { ...getInstalledRedists(), [id]: version }
  })
}

/** Deletes the installers, unless another game in the queue is about to use them */
export async function removeUsedRedists(appName: string) {
  const isWaiting = getQueueInformation().elements.some(
    ({ params }) =>
      params.runner === 'gog' &&
      params.appName !== appName &&
      params.appName !== 'gog-redist'
  )
  if (!isWaiting) await updateRedist(await getRequiredRedistList())
}

export async function checkForRedistUpdates() {
  if (!GOGUser.isLoggedIn() || !isOnline()) return

  let reason: string | undefined
  try {
    reason = await getRedistUpdateReason()
  } catch (e) {
    logError(['Failed to read gog redist manifest', e], LogPrefix.Gog)
  }
  if (!reason) return
  logInfo(['Updating redist, reason:', reason], LogPrefix.Gog)

  const isQueued = getQueueInformation().elements.some(
    (element) => element.params.appName === 'gog-redist'
  )
  if (!isQueued) await addToQueue(createRedistDMQueueElement())
}

async function getRedistUpdateReason(): Promise<string | undefined> {
  const manifestPath = path.join(gogRedistPath, '.gogdl-redist-manifest')
  if (!existsSync(manifestPath)) return 'not installed yet'

  const manifest: GOGRedistManifest = JSON.parse(
    await readFile(manifestPath, 'utf8')
  )
  // Leave out redist that are installed into the game directory
  const required = (await getRequiredRedistList()).filter((redist) =>
    manifest.depots
      .find(({ dependencyId }) => dependencyId === redist)
      ?.executable.path.startsWith('__redist')
  )
  const installed = manifest.HGLInstalled || []
  if (required.sort().join() !== installed.sort().join()) {
    return 'different redist required'
  }

  const { data } = await axiosClient.get(
    'https://content-system.gog.com/dependencies/repository?generation=2'
  )
  return manifest.build_id === data.build_id ? undefined : 'new buildId'
}

export function createRedistDMQueueElement(): DMQueueElement {
  const gameInfo = libraryManagerMap['gog'].getGame('gog-redist').getGameInfo()
  return {
    params: {
      appName: 'gog-redist',
      runner: 'gog',
      path: gogRedistPath,
      platformToInstall: 'windows',
      gameInfo
    },
    addToQueueTime: Date.now(),
    startTime: 0,
    endTime: 0,
    type: 'update'
  }
}

export async function getRequiredRedistList(): Promise<string[]> {
  // The others are only there while a game is installed
  if (isWindows) return ['ISI']

  // Scan manifests in gogdl directory to obtain list of redist that will be
  // required
  const manifestsDir = path.join(gogdlConfigPath, 'manifests')
  if (!existsSync(manifestsDir)) {
    return ['ISI']
  }

  const redist = new Set(['ISI'])
  for (const manifest of await readdir(manifestsDir)) {
    try {
      const manifestData: GOGv1Manifest | GOGv2Manifest = JSON.parse(
        await readFile(path.join(manifestsDir, manifest), 'utf8')
      )
      getManifestDependencies(manifestData).forEach((dep) => redist.add(dep))
    } catch (e) {
      logError(['REDIST: Unable to parse manifest', manifest, e], LogPrefix.Gog)
    }
  }
  return [...redist]
}

/** The redistributables a game manifest asks for */
export function getManifestDependencies(
  manifest: GOGv1Manifest | GOGv2Manifest
): string[] {
  if (manifest.version === 1) {
    return manifest.product.depots.flatMap((depot) =>
      'redist' in depot ? [depot.redist] : []
    )
  }
  return manifest.dependencies ?? []
}

export async function updateRedist(
  redistToSync: string[]
): Promise<InstallResult> {
  const { maxWorkers } = GlobalConfig.get().getSettings()
  const workers = maxWorkers ? ['--max-workers', `${maxWorkers}`] : []
  const logPath = path.join(gamesConfigPath, 'gog-redist.log')

  const commandParts = [
    'redist',
    '--ids',
    redistToSync.join(','),
    '--path',
    gogRedistPath,
    ...workers
  ]

  logInfo('Updating GOG redistributables', LogPrefix.Gog)

  const redistLogWriter = new LogWriter(logPath, false, false)
  const res = await libraryManagerMap['gog'].runRunnerCommand(commandParts, {
    abortId: 'gog-redist',
    logMessagePrefix: 'GOG REDIST:',
    logWriters: [redistLogWriter],
    onOutput: (output) =>
      libraryManagerMap['gog']
        .getGame('gog-redist')
        .onInstallOrUpdateOutput('updating', output)
  })

  if (res.abort) return { status: 'abort' }
  if (res.error) {
    logError(['Failed to update redist', res.error], LogPrefix.Gog)
    return { status: 'error' }
  }

  return { status: 'done' }
}
