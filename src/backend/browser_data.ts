import { app, session } from 'electron'
import { join } from 'path'
import { browserData } from './constants/portable'

export const partitionsPath = () =>
  join(browserData ?? app.getPath('sessionData'), 'Partitions')

/**
 * The session of a store page or browser game. Electron only takes a new one
 * from the folder of its own caches, so that is another one for a moment.
 */
export function pagesSession(name: string) {
  const caches = app.getPath('sessionData')
  if (browserData) app.setPath('sessionData', browserData)
  try {
    return session.fromPartition(`persist:${name}`)
  } finally {
    if (browserData) app.setPath('sessionData', caches)
  }
}
