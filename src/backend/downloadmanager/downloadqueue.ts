import { libraryManagerMap } from 'backend/storeManagers'
import { TypeCheckedStoreBackend } from './../electron_store'
import { logError, logInfo, LogPrefix, logWarning } from 'backend/logger'
import { removeFolder, sendGameStatusUpdate } from '../utils'
import {
  DMQueueElement,
  DMStatus,
  DownloadManagerState,
  Status,
  canUpdateAndRepair
} from 'common/types'
import type { LibraryManager } from 'common/types/game_manager'
import { installQueueElement, updateQueueElement } from './utils'
import { sendFrontendMessage } from '../ipc'
import { callAbortController } from 'backend/utils/aborthandler'
import { notify } from '../dialog'
import i18next from 'i18next'
import {
  createRedistDMQueueElement,
  isRedistNeeded
} from 'backend/storeManagers/gog/redist'
import {
  forgetSteamInstall,
  pruneSteamBacklog
} from 'backend/storeManagers/steam/backlog'
import { existsSync } from 'fs'
import { gogRedistPath } from 'backend/storeManagers/gog/constants'
import { onConnectivityChange } from 'backend/online_monitor'

const downloadManager = new TypeCheckedStoreBackend('downloadManager', {
  cwd: 'settings',
  name: 'download-manager'
})

/*
#### Private ####
*/

let queueState: DownloadManagerState = 'idle'
let currentElement: DMQueueElement | null = null
let autoPaused = false
// Running loop stops overlapping runs.
let queueLoop: Promise<void> | null = null
// Updates started already; auto-update skips them.
const triedUpdates = new Set<string>()
const updateKey = (appName: string, runner: string) => `${runner}:${appName}`
const keyOf = ({ params }: DMQueueElement) =>
  updateKey(params.appName, params.runner)

const getQueue = () => downloadManager.get('queue', [])

const sendQueue = (elements: DMQueueElement[]) =>
  sendFrontendMessage('changedDMQueueInformation', elements, queueState)

function setQueue(elements: DMQueueElement[]) {
  downloadManager.set('queue', elements)
  sendQueue(elements)
}

const sendStatus = (
  { params }: DMQueueElement,
  status: Status,
  context?: string
) =>
  sendGameStatusUpdate({
    appName: params.appName,
    runner: params.runner,
    folder: params.path,
    status,
    ...(context && { context })
  })

interface ExternalDownload {
  // Settles with the download's outcome.
  finish: (status: DMStatus) => void
  done: Promise<DMStatus>
  // Settles once the queue recorded it.
  recorded: () => void
  whenRecorded: Promise<void>
  // Queue loop awaits `done`.
  claimed: boolean
  // User cancelled; skip the history.
  cancelled: boolean
}
// Downloads a backend runs itself; the queue only shows them.
const externalDownloads = new Map<string, ExternalDownload>()

onConnectivityChange((status) => {
  if (status === 'offline' && isRunning()) {
    logInfo('System offline, auto-pausing downloads', LogPrefix.DownloadManager)
    pauseCurrentDownload()
    autoPaused = true
  } else if (status === 'online' && autoPaused) {
    logInfo('System online, auto-resuming downloads', LogPrefix.DownloadManager)
    autoPaused = false
    void resumeCurrentDownload()
  }
})

const getFirstQueueElement = () => getQueue().at(0) ?? null

export function isPaused(): boolean {
  return queueState === 'paused'
}

function isIdle(): boolean {
  return queueState === 'idle' || !currentElement
}

export function isRunning(): boolean {
  return queueState === 'running'
}

function addToFinished(element: DMQueueElement, status: DMStatus) {
  const elements = downloadManager.get('finished', [])

  const elementIndex = elements.findIndex(
    (el) => el.params.appName === element.params.appName
  )

  if (elementIndex >= 0) elements[elementIndex] = { ...element, status }
  else elements.push({ ...element, status })

  downloadManager.set('finished', elements)
  logInfo(
    [element.params.appName, 'added to download manager finished.'],
    LogPrefix.DownloadManager
  )
}

/*
#### Public ####
*/

/**
 * Show a download a backend runs itself (e.g. a game version fetched while
 * starting the game) as a queue element, with the progress it reports through
 * `sendProgressUpdate`. Returns the function to call with the outcome; it
 * resolves once the element moved to the finished downloads.
 *
 * Returns undefined, tracking nothing, while the game already has a queued
 * download (its own or a tracked one): that one keeps its place.
 *
 * A paused element stays queued and resumes as a normal install.
 */
export function trackExternalDownload(
  element: DMQueueElement
): ((status: DMStatus) => Promise<void>) | undefined {
  const { appName, runner } = element.params
  const key = updateKey(appName, runner)

  const elements = getQueue()
  if (externalDownloads.has(key) || elements.some((el) => keyOf(el) === key)) {
    logWarning(
      [appName, 'already has a queued download, not tracking another'],
      LogPrefix.DownloadManager
    )
    return undefined
  }

  const outcome = Promise.withResolvers<DMStatus>()
  const record = Promise.withResolvers<void>()
  const entry: ExternalDownload = {
    finish: outcome.resolve,
    done: outcome.promise,
    recorded: record.resolve,
    whenRecorded: record.promise,
    claimed: false,
    cancelled: false
  }
  externalDownloads.set(key, entry)

  elements.push(element)
  setQueue(elements)
  if (isIdle() && !isPaused()) {
    void initQueue()
  }

  let settled = false
  return async (status: DMStatus) => {
    if (settled) return
    settled = true
    if (externalDownloads.get(key) === entry) externalDownloads.delete(key)

    if (entry.claimed) {
      // The queue loop records it.
      entry.finish(status)
      await entry.whenRecorded
      return
    }
    // Cancelled before reaching the front.
    if (entry.cancelled) return
    // Never reached the front of the queue.
    addToFinished({ ...element, endTime: Date.now() }, status)
    removeFromQueue(appName)
  }
}

export function initQueue(): Promise<void> {
  queueLoop ??= runQueue().finally(() => {
    queueLoop = null
  })
  return queueLoop
}

async function runQueue() {
  // Drop Steam backlog entries we cancelled.
  const queuedSteam = new Set(
    getQueue()
      .filter((e) => e.params.runner === 'steam')
      .map((e) => e.params.appName)
  )
  await pruneSteamBacklog(queuedSteam)

  let element = getFirstQueueElement()

  while (element) {
    const queuedElements = getQueue()
    element.startTime = Date.now()
    // Resumes now; no longer paused.
    delete element.pausedAt
    queuedElements[0] = element
    currentElement = element
    queueState = 'running'
    setQueue(queuedElements)
    if (element.type === 'update') triedUpdates.add(keyOf(element))

    const external = externalDownloads.get(keyOf(element))
    if (external) external.claimed = true
    const status = external
      ? await external.done
      : (element.type === 'install'
          ? await installQueueElement(element.params)
          : await updateQueueElement(element.params)
        ).status
    element.endTime = Date.now()

    processNotification(element, status)

    if (!isPaused()) {
      addToFinished(element, status)
      removeFromQueue(element.params.appName)
      external?.recorded()
      // A finished element must not be cancellable anymore.
      currentElement = null
      element = getFirstQueueElement()
    } else {
      external?.recorded()
      element = null
    }
  }

  if (queueState !== 'paused') {
    queueState = 'idle'
  }
}

/**
 * The updates which did not start yet. Stores may list one again right after it
 * ended, it only counts as new once they stopped listing it.
 */
export function newUpdates(runner: string, listed: string[]): string[] {
  const keys = new Set(listed.map((appName) => updateKey(appName, runner)))
  for (const key of triedUpdates) {
    if (key.startsWith(`${runner}:`) && !keys.has(key)) triedUpdates.delete(key)
  }
  return listed.filter(
    (appName) => !triedUpdates.has(updateKey(appName, runner))
  )
}

/**
 * Queue a download. `userStarted` lets it
 * jump ahead of a paused download.
 */
export async function addToQueue(
  element: DMQueueElement,
  { userStarted = false }: { userStarted?: boolean } = {}
) {
  if (!element) {
    logError(
      'Can not add undefined element to queue!',
      LogPrefix.DownloadManager
    )
    return
  }

  // Stores without an update flow never get update items in the queue, no
  // matter who asked: game page, menu, bulk action or auto-update.
  if (element.type === 'update' && !canUpdateAndRepair(element.params.runner)) {
    logWarning(
      `Skipping update for ${element.params.appName}: ${element.params.runner} has no update flow`,
      LogPrefix.DownloadManager
    )
    return
  }

  sendStatus(element, 'queued')

  // Let a pausing run wind down.
  if (isPaused()) await queueLoop

  const sameElement = (el: DMQueueElement) => keyOf(el) === keyOf(element)
  const added: DMQueueElement[] = []
  let redistElement: DMQueueElement | undefined

  if (!getQueue().some(sameElement)) {
    const gameInfo = libraryManagerMap[element.params.runner].getGameInfo(
      element.params.appName
    )
    if (!gameInfo?.isEAManaged && !gameInfo?.isUbisoftManaged) {
      const { appName, runner, platformToInstall, branch, build } =
        element.params
      const manager: LibraryManager = libraryManagerMap[runner]
      // Only tells the size and dependencies, the download works without it
      const installInfo = await manager
        .getInstallInfo(appName, platformToInstall, { branch, build })
        .catch((error: unknown) => {
          logWarning(
            ['No install info for', appName, error],
            LogPrefix.DownloadManager
          )
          return undefined
        })

      const manifest = installInfo?.manifest
      const tagSizes =
        manifest && 'tag_download_size' in manifest
          ? manifest.tag_download_size
          : undefined
      const taggedSize = (element.params.sdlList ?? []).reduce(
        (sum, tag) =>
          sum + (tagSizes?.find((tagged) => tagged.tag === tag)?.size ?? 0),
        0
      )
      element.params.sizeBytes = taggedSize || manifest?.download_size

      if (
        runner === 'gog' &&
        platformToInstall.toLowerCase() === 'windows' &&
        manifest &&
        'dependencies' in manifest
      ) {
        const dependencies = (manifest.dependencies || []).filter((id) =>
          isRedistNeeded(id)
        )
        if (dependencies.length || !existsSync(gogRedistPath)) {
          redistElement = createRedistDMQueueElement()
          redistElement.params.dependencies = dependencies
        }
      }
    } else {
      element.params.sizeBytes = undefined
    }
  }

  // No awaits below: concurrent adds stay ordered.
  const elements = dedupeQueue(getQueue())
  const elementIndex = elements.findIndex(sameElement)
  // Paused head yields to user downloads.
  const displacePaused =
    elementIndex < 0 && userStarted && isPaused() && elements.length > 0

  if (elementIndex >= 0) {
    elements[elementIndex] = element
  } else {
    // The redistributables are shared: queue them only once.
    if (
      redistElement &&
      !elements.some((el) => el.params.appName === 'gog-redist')
    ) {
      added.push(redistElement)
    }
    added.push(element)
    if (displacePaused) {
      elements[0] = { ...elements[0], pausedAt: Date.now() }
      elements.unshift(...added)
    } else {
      elements.push(...added)
    }
  }

  if (displacePaused) {
    // Paused game now waits in queue.
    const paused = elements[added.length]
    sendStatus(paused, 'queued')
    currentElement = null
    queueState = 'idle'
    logInfo(
      [paused.params.appName, 'paused; queued behind', element.params.appName],
      LogPrefix.DownloadManager
    )
  }

  logInfo(
    [element.params.gameInfo.title, ' was added to the download queue.'],
    LogPrefix.DownloadManager
  )
  setQueue(elements)

  if (isIdle()) {
    void initQueue()
  }
}

export function removeFromQueue(appName: string) {
  if (!appName || !downloadManager.has('queue')) return

  const elements = getQueue()
  const index = elements.findIndex(
    (queueElement) => queueElement?.params.appName === appName
  )
  if (index !== -1) {
    elements.splice(index, 1)
    downloadManager.set('queue', elements)
  }

  sendGameStatusUpdate({ appName, status: 'done' })
  logInfo(
    [appName, 'removed from download manager.'],
    LogPrefix.DownloadManager
  )
  sendQueue(elements)
}

export function getQueueInformation() {
  const stored = getQueue()
  const elements = dedupeQueue(stored)
  const finished = downloadManager.get('finished', [])

  if (elements.length !== stored.length) setQueue(elements)

  return { elements, finished, state: queueState }
}

/** Queue entries are unique per game: drop leftovers from older versions. */
function dedupeQueue(elements: DMQueueElement[]) {
  const seen = new Set<string>()

  return elements.filter((el) => {
    const key = keyOf(el)
    if (seen.has(key)) {
      logWarning(
        [
          el.params.appName,
          'was duplicated in the download queue, dropping the extra entry.'
        ],
        LogPrefix.DownloadManager
      )
      return false
    }
    seen.add(key)
    return true
  })
}

/**
 * Move a queued download next to another one. The queue head is the download
 * in progress (or the paused one owning it) and never moves.
 */
export function moveQueueItem(
  appName: string,
  targetAppName: string,
  place: 'before' | 'after'
) {
  const elements = dedupeQueue(getQueue())
  const from = elements.findIndex((el) => el.params.appName === appName)
  const target = elements.findIndex((el) => el.params.appName === targetAppName)

  if (from <= 0 || target < 1 || from === target) return

  const [element] = elements.splice(from, 1)
  // Locate the target again: removing the source may have shifted it.
  const targetIndex = elements.findIndex(
    (el) => el.params.appName === targetAppName
  )
  elements.splice(place === 'after' ? targetIndex + 1 : targetIndex, 0, element)

  setQueue(elements)
  logInfo(
    [appName, 'moved', place, targetAppName, 'in the download queue.'],
    LogPrefix.DownloadManager
  )
}

/** Drop an element and its partial files. */
function cancelElement(element: DMQueueElement, removeDownloaded: boolean) {
  if (Array.isArray(element.params.installDlcs)) {
    for (const dlc of element.params.installDlcs) {
      removeFromQueue(dlc)
    }
  }
  removeFromQueue(element.params.appName)
  // The files of an update are the installed game
  if (element.type === 'update') removeDownloaded = false

  const { appName, runner } = element.params
  const external = externalDownloads.get(keyOf(element))
  if (external) {
    external.cancelled = true
    // Queue loop stops the current one.
    if (!external.claimed) callAbortController(appName)
  }
  if (runner === 'steam') {
    // Aurelia knows the safe folder.
    void forgetSteamInstall(appName, removeDownloaded)
  } else if (removeDownloaded) {
    const { folder_name } = libraryManagerMap[runner]
      .getGame(appName)
      .getGameInfo()
    if (folder_name) {
      removeFolder(element.params.path, folder_name)
    }
  }
}

export function cancelCurrentDownload({ removeDownloaded = false }) {
  if (currentElement) {
    if (isRunning()) {
      stopCurrentDownload()
    }
    cancelElement(currentElement, removeDownloaded)
    currentElement = null
  }
}

/** Cancel a paused game waiting in queue. */
export function cancelQueuedDownload(
  appName: string,
  removeDownloaded = false
) {
  if (currentElement?.params.appName === appName) {
    cancelCurrentDownload({ removeDownloaded })
    return
  }
  const element = getQueue().find((el) => el.params.appName === appName)
  if (element) {
    cancelElement(element, removeDownloaded)
  }
}

export function pauseCurrentDownload() {
  // Set first: runners check isPaused().
  queueState = 'paused'
  if (currentElement) {
    sendStatus(
      currentElement,
      currentElement.type === 'install' ? 'installing' : 'updating',
      'paused'
    )
    stopCurrentDownload()
  }
  autoPaused = false
  sendQueue(getQueue())
}

export async function resumeCurrentDownload() {
  autoPaused = false
  // Let a pausing run wind down.
  await queueLoop
  void initQueue()
}

function stopCurrentDownload() {
  const { appName, runner } = currentElement!.params
  callAbortController(appName)
  libraryManagerMap[runner].getGame(appName).stop(false)
}

// notify the user based on the status of the element and the status of the queue
function processNotification(element: DMQueueElement, status: DMStatus) {
  const { appName, runner } = element.params
  if (runner === 'gog' && appName === 'gog-redist') return

  const action = element.type === 'install' ? 'Installation' : 'Update'
  const { title } = libraryManagerMap[runner].getGame(appName).getGameInfo()

  const outcomes: Partial<Record<DMStatus, string>> = {
    abort: isPaused() ? 'paused' : 'canceled',
    error: 'failed',
    done: 'finished'
  }
  const outcome = outcomes[status]
  if (!outcome) return

  const log = status === 'done' ? logInfo : logWarning
  log([action, 'of', appName, outcome], LogPrefix.DownloadManager)
  notify({ title, body: i18next.t(`notify.${element.type}.${outcome}`) })
}
