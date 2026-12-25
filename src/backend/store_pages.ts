import { existsSync } from 'graceful-fs'
import { join } from 'path'
import { app, session } from 'electron'

import { STORE_DOMAINS } from 'common/utils'
import { logWarning, LogPrefix } from 'backend/logger'

/**
 * Removes what the web pages stored, only the cookies of each store on its own
 * site stay: they hold the login. Browser games keep everything, their saves
 * are in there.
 */
export async function cleanStorePages() {
  const domains: Record<string, string[]> = {
    ...Object.fromEntries(
      Object.entries(STORE_DOMAINS).map(([name, domain]) => [name, [domain]])
    ),
    steam: [STORE_DOMAINS.steam, 'steamcommunity.com'],
    other: []
  }
  const folder = join(app.getPath('sessionData'), 'Partitions')

  await Promise.all(
    Object.entries(domains)
      .filter(([name]) => existsSync(join(folder, name)))
      .map(async ([name, keep]) => {
        const pages = session.fromPartition(`persist:${name}`)
        try {
          await pages.clearData({
            dataTypes: [
              'backgroundFetch',
              'cache',
              'downloads',
              'fileSystems',
              'indexedDB',
              'localStorage',
              'serviceWorkers',
              'webSQL'
            ]
          })
          await pages.clearCodeCaches({})
          await pages.clearData({
            dataTypes: ['cookies'],
            ...(keep.length && {
              excludeOrigins: keep.map((domain) => `https://${domain}`)
            })
          })
        } catch (error) {
          logWarning(
            [`Could not clean the pages of ${name}:`, error],
            LogPrefix.Backend
          )
        }
      })
  )
}
