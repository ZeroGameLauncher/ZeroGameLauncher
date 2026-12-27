import SideloadLibraryManager from 'backend/storeManagers/sideload/library'
import GOGLibraryManager from 'backend/storeManagers/gog/library'
import LegendaryLibraryManager from 'backend/storeManagers/legendary/library'
import NileLibraryManager from 'backend/storeManagers/nile/library'
import ZoomLibraryManager from 'backend/storeManagers/zoom/library'
import ItchioLibraryManager from 'backend/storeManagers/itchio/library'
import SteamLibraryManager from 'backend/storeManagers/steam/library'
import HumbleBundleLibraryManager from 'backend/storeManagers/humble_bundle/library'
import ExternalLibraryManager from 'backend/storeManagers/external/library'

import { logError, logInfo, RunnerToLogPrefixMap } from 'backend/logger'
import { addToQueue, newUpdates } from 'backend/downloadmanager/downloadqueue'

import type { Runner } from 'common/types'
import type { LibraryManager } from 'common/types/game_manager'

export const libraryManagerMap = {
  sideload: new SideloadLibraryManager(),
  gog: new GOGLibraryManager(),
  legendary: new LegendaryLibraryManager(),
  nile: new NileLibraryManager(),
  zoom: new ZoomLibraryManager(),
  itchio: new ItchioLibraryManager(),
  steam: new SteamLibraryManager(),
  'humble-bundle': new HumbleBundleLibraryManager(),
  ea: new ExternalLibraryManager('ea'),
  ubisoft: new ExternalLibraryManager('ubisoft')
} satisfies Record<Runner, LibraryManager>

/**
 * Puts the updates of a store into the download queue
 * @returns The games which are left for the user to update
 */
export async function autoUpdate(runner: Runner, gamesToUpdate: string[]) {
  const logPrefix = RunnerToLogPrefixMap[runner]
  const left: string[] = []
  const untried = newUpdates(runner, gamesToUpdate)
  for (const appName of gamesToUpdate) {
    const game = libraryManagerMap[runner].getGame(appName)
    const gameInfo = game.getGameInfo()
    // Trying one again would never end
    if (
      !untried.includes(appName) ||
      (await game.getSettings()).ignoreGameUpdates ||
      !(await game.isGameAvailable())
    ) {
      logInfo(`Skipping auto-update for ${gameInfo.title}`, logPrefix)
      left.push(appName)
      continue
    }

    logInfo(`Auto-Updating ${gameInfo.title}`, logPrefix)
    void addToQueue({
      params: {
        appName,
        gameInfo,
        runner,
        path: gameInfo.install.install_path!,
        platformToInstall: gameInfo.install.platform!
      },
      type: 'update',
      addToQueueTime: Date.now(),
      endTime: 0,
      startTime: 0
    })
  }
  return left
}

export async function initStoreManagers() {
  await Promise.all(
    Object.entries(libraryManagerMap).map(async ([runner, manager]) =>
      manager
        .init()
        .catch((error) =>
          logError(
            ['Could not start the store:', error],
            RunnerToLogPrefixMap[runner as Runner]
          )
        )
    )
  )
}
