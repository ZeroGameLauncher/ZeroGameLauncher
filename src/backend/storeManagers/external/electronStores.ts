import CacheStore from 'backend/cache'
import type { GameInfo } from 'common/types'
import type { ExternalRunner } from 'common/utils'

const openStore = (runner: ExternalRunner) =>
  new CacheStore<GameInfo[], 'games'>(`${runner}_library`, null)

export const libraryStores = {
  ea: openStore('ea'),
  ubisoft: openStore('ubisoft')
}
