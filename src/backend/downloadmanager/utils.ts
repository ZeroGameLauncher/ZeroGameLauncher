import { libraryManagerMap } from 'backend/storeManagers'
import { logError, LogPrefix, logWarning } from 'backend/logger'
import { isEpicServiceOffline, sendGameStatusUpdate } from '../utils'
import { DMStatus, InstallParams } from 'common/types'
import i18next from 'i18next'
import { notify, showDialogBoxModalAuto } from '../dialog'
import { isOnline } from '../online_monitor'
import { endJob, startJob } from '../utils/aborthandler'
import { join } from 'path'
import { rmSync } from 'graceful-fs'
import { gogdlConfigPath } from 'backend/storeManagers/gog/constants'
import { unquotePath } from 'common/utils'

type QueueResult = { status: DMStatus; error?: string }

async function runQueueElement(
  params: InstallParams,
  type: 'install' | 'update'
): Promise<QueueResult> {
  const { appName, path, runner } = params
  const isInstall = type === 'install'
  const game = libraryManagerMap[runner].getGame(appName)
  const { title } = game.getGameInfo()

  if (!isOnline()) {
    logWarning(
      `App offline, skipping ${type} for game '${title}'.`,
      LogPrefix.Backend
    )
    return { status: 'error' }
  }

  if (runner === 'legendary' && (await isEpicServiceOffline())) {
    showDialogBoxModalAuto({
      title: i18next.t('box.warning.title'),
      message: isInstall
        ? i18next.t('box.warning.epic.install')
        : i18next.t('box.warning.epic.update'),
      type: 'ERROR'
    })
    return { status: 'error' }
  }

  sendGameStatusUpdate({
    appName,
    runner,
    status: isInstall ? 'installing' : 'updating',
    ...(isInstall && { folder: path })
  })

  notify({
    title,
    body: isInstall
      ? i18next.t('notify.install.startInstall')
      : i18next.t('notify.update.started')
  })

  const logFailure = (error: string) =>
    logError(
      [
        isInstall ? 'Installation of' : 'Update of',
        appName,
        'failed with:',
        error
      ],
      LogPrefix.DownloadManager
    )

  let aborted = false
  const stop = startJob(appName)
  try {
    // With an old manifest the installation ends as soon as it's started
    if (isInstall && runner === 'gog') {
      rmSync(join(gogdlConfigPath, 'manifests', appName), { force: true })
    }

    const { build, branch, installLanguage, installDlcs } = params
    const result: QueueResult = isInstall
      ? await game.install({
          path: unquotePath(path),
          installDlcs,
          skippedDlcs: params.skippedDlcs,
          sdlList: (params.sdlList ?? []).filter((el) => el !== ''),
          platformToInstall: params.platformToInstall,
          installLanguage,
          build,
          branch,
          zoomFileIds: params.zoomFileIds
        })
      : await game.update({
          build,
          branch,
          language: installLanguage,
          dlcs: installDlcs,
          dependencies: params.dependencies
        })

    aborted =
      result.status === 'abort' || (stop.aborted && result.status !== 'done')
    if (aborted) return { status: 'abort' }
    if (result.status === 'error') logFailure(result.error ?? '')

    return { status: result.status }
  } catch (error) {
    aborted = stop.aborted
    if (aborted) return { status: 'abort' }
    logFailure(`${error}`)
    return { status: 'error' }
  } finally {
    endJob(appName)
    // An abort is not a finish: pause keeps the element in the queue and
    // cancel reports through removeFromQueue.
    if (!aborted) sendGameStatusUpdate({ appName, runner, status: 'done' })
  }
}

export const installQueueElement = async (params: InstallParams) =>
  runQueueElement(params, 'install')
export const updateQueueElement = async (params: InstallParams) =>
  runQueueElement(params, 'update')
