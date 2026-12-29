import { GlobalConfig } from 'backend/config'
import { defaultWinePrefix, sharedWinePrefix } from 'backend/constants/paths'
import { notify } from 'backend/dialog'
import { removeGameSettings } from 'backend/game_config'
import { getLogFilePath, logError, logInfo, LogPrefix } from 'backend/logger'
import { libraryManagerMap } from 'backend/storeManagers'
import { sendGameStatusUpdate } from 'backend/utils'
import { removeAll } from 'backend/utils/filesystem'
import { Runner } from 'common/types'
import { Event } from 'electron'
import { readdir } from 'fs/promises'
import { existsSync } from 'graceful-fs'
import i18next from 'i18next'
import { dirname } from 'path'

export const removePrefix = async (appName: string, runner: Runner) => {
  const { winePrefix } = await libraryManagerMap[runner]
    .getGame(appName)
    .getSettings()
  logInfo(`Removing prefix ${winePrefix}`, LogPrefix.Backend)

  if (!existsSync(winePrefix)) {
    logInfo(`Prefix folder ${winePrefix} doesn't exist, ignoring removal`)
    return
  }

  // folder exists, do some sanity checks before deleting it
  // Other games use these
  const { defaultInstallPath, winePrefix: globalPrefix } =
    GlobalConfig.get().getSettings()
  const sharedFolders = [
    defaultInstallPath,
    globalPrefix,
    sharedWinePrefix,
    defaultWinePrefix
  ]
  if (sharedFolders.includes(winePrefix)) {
    logInfo(`Can't delete folder ${winePrefix}, it is shared between games`)
    return
  }

  const content = await readdir(winePrefix)
  const isPrefix = content.includes('drive_c') || content.includes('pfx')
  if (content.length && !isPrefix) {
    logInfo(
      `Can't delete folder ${winePrefix}, folder does not contain a drive_c/pfx folder. If this is the correct prefix folder, delete it manually.`
    )
    return
  }

  // if we got here, we are safe to delete this folder
  await removeAll(winePrefix)
}

const removeSettingsAndLogs = async (appName: string, runner: Runner) => {
  logInfo(`Removing settings and logs of ${appName}`, LogPrefix.Backend)
  removeGameSettings(appName)
  await removeAll(dirname(getLogFilePath({ appName, runner })))
}

export const uninstallGameCallback = async (
  event: Event,
  appName: string,
  runner: Runner,
  shouldRemovePrefix: boolean,
  shouldRemoveSetting: boolean
) => {
  sendGameStatusUpdate({ appName, runner, status: 'uninstalling' })

  const game = libraryManagerMap[runner].getGame(appName)
  const { title } = game.getGameInfo()

  try {
    const { error } = await game.uninstall({ shouldRemovePrefix })
    if (error) throw new Error(error)
    if (shouldRemovePrefix) await removePrefix(appName, runner)
    if (shouldRemoveSetting) await removeSettingsAndLogs(appName, runner)

    notify({ title, body: i18next.t('notify.uninstalled') })
    logInfo('Finished uninstalling', LogPrefix.Backend)
  } catch (error) {
    notify({ title, body: i18next.t('notify.error.uninstall') })
    logError(error, LogPrefix.Backend)
  }

  sendGameStatusUpdate({ appName, runner, status: 'done' })
}
