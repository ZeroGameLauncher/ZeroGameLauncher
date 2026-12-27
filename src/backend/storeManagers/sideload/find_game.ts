import { shell } from 'electron'
import { readFileSync } from 'fs'
import { dirname } from 'path'
import type { GameInfo } from 'common/types'
import { isStoreApp } from 'common/utils'
import { libraryManagerMap } from '..'
import { getUbisoftFolders } from '../external/ubisoft_folders'

// Links and shortcuts do not say where their game is. This is only looked up
// when a game is added or refreshed and when Zero starts, a launch works the
// same for all.

/** For each store: its links with the id of the game, and how to find it */
const stores: [RegExp, (id: string) => Promise<string | undefined>][] = [
  [
    /^uplay:\/\/launch\/(\d+)/i,
    async (id) => (await getUbisoftFolders()).get(id)
  ],
  [
    /^steam:\/\/(?:run|rungameid|launch)\/(\d+)/i,
    async (id) =>
      Promise.resolve(
        libraryManagerMap['steam'].getGameInfo(id)?.install.install_path
      )
  ]
]

/** Shortcuts to Store apps have no path, only the id of the app as UTF-16 */
const readStoreApp = (shortcut: string) =>
  readFileSync(shortcut, 'latin1')
    .match(/(?:[\w.-]\0)+!\0(?:[\w.-]\0)+/g)
    ?.map((text) => text.replaceAll('\0', ''))
    .find(isStoreApp)

/** @returns What to change about an added game, so that it can be followed */
export async function findGame({
  install,
  launchUrl
}: GameInfo): Promise<Partial<GameInfo> | undefined> {
  const { executable } = install
  if (executable && /\.lnk$/i.test(executable)) {
    const storeApp = readStoreApp(executable)
    // The same app, and the shortcut can be deleted
    if (storeApp) {
      return {
        launchUrl: storeApp,
        install: { ...install, executable: undefined },
        folder_name: undefined
      }
    }
    const { target } = shell.readShortcutLink(executable)
    return target ? { folder_name: dirname(target) } : undefined
  }
  if (executable || !launchUrl) return undefined
  for (const [link, findFolder] of stores) {
    const id = link.exec(launchUrl)?.[1]
    const folder = id && (await findFolder(id))
    if (folder) return { folder_name: folder }
  }
  return undefined
}
