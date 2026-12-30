import { GamesDBInfo, Runner } from 'common/types'
import { logInfo, LogPrefix } from 'backend/logger'
import { libraryManagerMap } from '../storeManagers'
import { storeMap } from 'common/utils'

export async function getInfoFromGamesDB(
  title: string,
  appName: string,
  runner: Runner
): Promise<GamesDBInfo | null> {
  logInfo(`Getting GamesDB data for ${title}`, LogPrefix.ExtraGameInfo)

  const storeName = storeMap[runner]
  if (!storeName) {
    return { steamID: '' }
  }
  const data = await libraryManagerMap['gog']
    .getGamesdbData(storeName, appName)
    .catch(() => undefined)
  const steamID =
    data?.game.releases.find((entry) => entry.platform_id === 'steam')
      ?.external_id ?? ''

  return { steamID }
}
