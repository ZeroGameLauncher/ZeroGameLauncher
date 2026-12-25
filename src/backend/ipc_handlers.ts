import i18next, { t } from 'i18next'
import {
  decryptApiKey,
  encryptApiKey,
  getArtwork,
  isEncryptedValue,
  searchGame
} from './steamgrid'
import { dirname } from 'path'
import { backendEvents } from 'backend/backend_events'
import { addHandler, addListener, sendFrontendMessage } from 'backend/ipc'
import { gameAnticheatInfo, getKnownFixesFor } from './community_data'
import {
  isMac,
  isWindows,
  isIntelMac,
  isLinuxArm
} from 'backend/constants/environment'
import { LogPrefix, logError, logInfo } from 'backend/logger'
import { removeRecentGame } from './recent_games'
import { getWikiGameInfo } from './wiki_game_info/wiki_game_info'
import { getGame, sendGameStatusUpdate, showItemInFolder } from 'backend/utils'
import { existsSync } from 'graceful-fs'
import {
  addNonSteamGame,
  isAddedToSteam,
  removeNonSteamGame
} from './shortcuts/nonesteamgame/nonesteamgame'
import {
  addShortcuts,
  removeShortcuts,
  shortcutFiles
} from './shortcuts/shortcuts'
import { notify } from 'backend/dialog'
import { GlobalConfig } from 'backend/config'
import { libraryManagerMap } from 'backend/storeManagers'
import { Winetricks, runWineCommandOnGame } from './tools'
import {
  addToQueue,
  cancelCurrentDownload,
  cancelQueuedDownload,
  getQueueInformation,
  moveQueueItem,
  pauseCurrentDownload,
  removeFromQueue,
  resumeCurrentDownload
} from './downloadmanager/downloadqueue'
import type { DMQueueElement, WineManagerStatus } from 'common/types'
import { clipboard } from 'electron'
import { callAbortController } from './utils/aborthandler'
import {
  getGogdlVersion,
  getLegendaryVersion,
  getNileVersion,
  getAureliaVersion
} from './utils/helperBinaries'
import { hasExecutable } from './utils/path'
import { formatSystemInfo, getSystemInfo } from './utils/systeminfo'
import { loadProtonShortcutsEntries } from './utils/proton_shortcuts'
import { getLogFilePath } from './logger/formatter'
import { uploadLogFile, getUploadedLogFiles } from './logger/uploader'
import { readLastBytes } from 'backend/utils/filesystem'
import { decodeUTF8 } from 'backend/utils/text'
import {
  installWineVersion,
  removeWineVersion,
  updateWineListsIfOutdated,
  updateWineVersionInfos
} from './wine/manager'
import { download, isInstalled } from './wine/runtimes'
import {
  getStatus,
  getLatestVersion,
  updateInfo,
  install,
  remove,
  enable,
  disable,
  isEnabled
} from './storeManagers/legendary/eos_overlay'

// we use the game's `namespace` value here, it's the value that can be easily fetch by AreWeAnticheatYet
addHandler('getAnticheatInfo', async (e, appNamespace) =>
  gameAnticheatInfo(appNamespace)
)

addHandler('getKnownFixes', (e, appName, runner) =>
  getKnownFixesFor(appName, runner)
)

backendEvents.on('releasesInfoReady', (releasesInfo) => {
  if (!isWindows) void updateWineListsIfOutdated(releasesInfo)
})

addHandler('removeRecent', (_event, appName) => removeRecentGame(appName))

addHandler('getWikiGameInfo', async (e, appName, runner) =>
  getWikiGameInfo(getGame(appName, runner))
)

const notifyShortcuts = (body: string) =>
  notify({ body, title: i18next.t('box.shortcuts.title') })

addListener('addShortcut', async (event, appName, runner, fromMenu) => {
  await addShortcuts(getGame(appName, runner), fromMenu)
  notifyShortcuts(
    isMac
      ? i18next.t('box.shortcuts.message-mac')
      : i18next.t('box.shortcuts.message')
  )
})

addListener('removeShortcut', async (event, appName, runner) => {
  await removeShortcuts(getGame(appName, runner))
  notifyShortcuts(
    isMac
      ? i18next.t('box.shortcuts.message-remove-mac')
      : i18next.t('box.shortcuts.message-remove')
  )
})

addHandler('shortcutsExists', (event, appName, runner) =>
  shortcutFiles(getGame(appName, runner).getGameInfo().title).some(
    (file) => !!file && existsSync(file)
  )
)

addHandler('addToSteam', async (event, appName, runner) =>
  addNonSteamGame(getGame(appName, runner))
)
addHandler('removeFromSteam', async (event, appName, runner) =>
  removeNonSteamGame(getGame(appName, runner))
)
addHandler('isAddedToSteam', async (event, appName, runner) =>
  isAddedToSteam(getGame(appName, runner))
)

function getDecryptedApiKey(): string {
  const stored = GlobalConfig.get().getSettings().steamGridDbApiKey
  if (!stored) return ''

  // Migrate legacy plaintext values on first read.
  if (!isEncryptedValue(stored)) {
    const reEncrypted = encryptApiKey(stored)
    if (isEncryptedValue(reEncrypted)) {
      GlobalConfig.get().setSetting('steamGridDbApiKey', reEncrypted)
    }
    return stored
  }

  return decryptApiKey(stored)
}

// Windows can only decrypt it on the computer it was entered on
addHandler('steamgriddb.hasApiKey', () => !!getDecryptedApiKey())

addHandler('steamgriddb.setApiKey', (event, key) => {
  const trimmed = key.trim()
  const stored = trimmed ? encryptApiKey(trimmed) : ''
  GlobalConfig.get().setSetting('steamGridDbApiKey', stored)
})

/** Asks SteamGridDB with the user's key. Finds nothing without one. */
async function askSteamGridDB<T>(
  request: (apiKey: string) => Promise<T[]>
): Promise<T[]> {
  const apiKey = getDecryptedApiKey()
  if (!apiKey) return []
  try {
    return await request(apiKey)
  } catch (error) {
    logError(['SteamGridDB request failed:', error], LogPrefix.Backend)
    throw error
  }
}

addHandler('steamgriddb.searchGame', async (event, query) =>
  askSteamGridDB((apiKey) => searchGame(apiKey, query))
)

addHandler('steamgriddb.getGrids', async (event, args) =>
  askSteamGridDB((apiKey) => getArtwork('grids', apiKey, args))
)

addHandler('steamgriddb.getHeroes', async (event, args) =>
  askSteamGridDB((apiKey) => getArtwork('heroes', apiKey, args))
)

// Calls WineCFG or Winetricks. If is WineCFG, use the same binary as wine to launch it to dont update the prefix
addHandler('callTool', async (event, { tool, exe, appName, runner }) => {
  switch (tool) {
    case 'winetricks':
      await Winetricks.run(runner, appName)
      break
    case 'winecfg':
      await runWineCommandOnGame(runner, appName, { commandParts: ['winecfg'] })
      break
    case 'runExe':
      if (exe) {
        await runWineCommandOnGame(runner, appName, {
          commandParts: [exe],
          startFolder: dirname(exe)
        })
      }
      break
  }
  if (runner === 'gog') {
    // Check if game was modified by offline installer / wine uninstaller
    await libraryManagerMap['gog'].checkForOfflineInstallerChanges(appName)
    const maybeNewGameInfo = libraryManagerMap['gog'].getGameInfo(appName)
    if (maybeNewGameInfo)
      sendFrontendMessage('pushGameToLibrary', maybeNewGameInfo)
  }

  sendGameStatusUpdate({ appName, runner, status: 'done' })
})

addListener('winetricksInstall', async (event, runner, appName, component) =>
  Winetricks.install(runner, appName, component)
)

addHandler('winetricksAvailable', async (event, runner, appName) => {
  try {
    return await Winetricks.listAvailable(runner, appName)
  } catch {
    return []
  }
})

addHandler('winetricksInstalled', async (event, runner, appName) =>
  Winetricks.listInstalled(getGame(appName, runner))
)

const queueElement = (
  type: DMQueueElement['type'],
  params: DMQueueElement['params']
): DMQueueElement => ({
  params,
  type,
  addToQueueTime: Date.now(),
  endTime: 0,
  startTime: 0
})

addHandler('install', async (_e, args) => {
  await addToQueue(queueElement('install', args), { userStarted: true })

  if (args.runner === 'legendary' && Array.isArray(args.installDlcs)) {
    for (const appName of args.installDlcs) {
      await addToQueue(queueElement('install', { ...args, appName }))
    }
  }
})

addHandler('updateGame', async (_e, args) => {
  const { platform, install_path } = args.gameInfo.install
  await addToQueue(
    queueElement('update', {
      ...args,
      path: install_path!,
      platformToInstall: platform!
    }),
    { userStarted: true }
  )
})

addListener('removeFromDMQueue', (e, appName) => removeFromQueue(appName))
addListener('reorderDMQueueItem', (e, appName, targetAppName, place) =>
  moveQueueItem(appName, targetAppName, place)
)
addListener('resumeCurrentDownload', () => void resumeCurrentDownload())
addListener('pauseCurrentDownload', () => pauseCurrentDownload())
addListener('cancelDownload', (e, removeDownloaded) =>
  cancelCurrentDownload({ removeDownloaded })
)
addListener('cancelQueuedDownload', (e, appName, removeDownloaded) =>
  cancelQueuedDownload(appName, removeDownloaded)
)
addHandler('getDMQueueInformation', getQueueInformation)

addListener('abort', (event, id) => callAbortController(id))
addHandler('getLegendaryVersion', getLegendaryVersion)
addHandler('getGogdlVersion', getGogdlVersion)
addHandler('getNileVersion', getNileVersion)
addHandler('getAureliaVersion', getAureliaVersion)
addHandler('getSystemInfo', async (e, cache) => getSystemInfo(cache))
addListener('copySystemInfoToClipboard', async () => {
  const info = await getSystemInfo()
  await clipboard.writeText(await formatSystemInfo(info))
})
addHandler('hasExecutable', async (event, executable) =>
  hasExecutable(executable)
)
addHandler('isIntelMac', () => isIntelMac)
addHandler('isLinuxArm', () => isLinuxArm)

addHandler('getProtonShortcuts', (e, prefix) =>
  loadProtonShortcutsEntries(prefix)
)

addListener('logInfo', (e, message) => logInfo(message, LogPrefix.Frontend))
addListener('logError', (e, message) => logError(message, LogPrefix.Frontend))

addHandler('getLogContent', async (event, appNameOrRunner) => {
  const logPath = getLogFilePath(appNameOrRunner)
  if (!existsSync(logPath)) return ''
  const maxBytes = 1024 * 1024
  return decodeUTF8(await readLastBytes(logPath, maxBytes))
})

addListener('showLogFileInFolder', (e, args) =>
  showItemInFolder(getLogFilePath(args))
)

addHandler('uploadLogFile', async (e, name, args) => uploadLogFile(name, args))
addHandler('getUploadedLogFiles', async () => getUploadedLogFiles())

addHandler('installWineVersion', async (e, release) => {
  const onProgress = (state: WineManagerStatus) => {
    sendFrontendMessage('progressOfWineManager', release.version, state)
  }

  notify({ title: release.version, body: t('notify.install.startInstall') })
  onProgress({
    status: 'downloading',
    percentage: 0,
    avgSpeed: 0,
    eta: '00:00:00'
  })

  const messages = {
    error: t('notify.install.error'),
    abort: t('notify.install.canceled'),
    success: t('notify.install.finished')
  }
  const result = await installWineVersion(release, onProgress)
  notify({ title: release.version, body: messages[result] })
  onProgress({ status: 'idle' })
})

addHandler('refreshWineVersionInfo', async (e, fetch?) => {
  await updateWineVersionInfos(fetch).catch((error) =>
    logError(error, LogPrefix.WineDownloader)
  )
})

addHandler('removeWineVersion', async (e, release) => {
  const result = await removeWineVersion(release)
  if (result) notify({ title: release.version, body: t('notify.uninstalled') })
})

addHandler('downloadRuntime', async (e, runtime_name) => download(runtime_name))

addHandler('isRuntimeInstalled', async (e, runtime_name) =>
  isInstalled(runtime_name)
)

addHandler('getEosOverlayStatus', getStatus)
addHandler('getLatestEosOverlayVersion', getLatestVersion)
addHandler('updateEosOverlayInfo', updateInfo)
addHandler('installEosOverlay', install)
addHandler('removeEosOverlay', remove)
addHandler('enableEosOverlay', async (e, appName) => enable(appName))
addHandler('disableEosOverlay', async (e, appName) => disable(appName))
addHandler('isEosOverlayEnabled', async (e, appName?) => isEnabled(appName))
