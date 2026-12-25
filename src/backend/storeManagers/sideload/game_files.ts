import { shell } from 'electron'
import { readFile } from 'fs/promises'
import { basename, dirname, extname, relative } from 'path'

import { isMac, isWindows } from 'backend/constants/environment'
import type { GameTarget } from 'common/types'

const isGameFile = (path: string) =>
  /\.(exe|bat|cmd|msi|url)$/i.test(path) ||
  (isWindows
    ? /\.lnk$/i
    : isMac
      ? /\.(app|sh)$/i
      : /\.(sh|appimage|x86_64|x86)$/i
  ).test(path)

/** Shortcuts often get deleted, so Zero keeps what they start if it can */
async function readTarget(path: string): Promise<string> {
  try {
    if (/\.url$/i.test(path)) {
      const link = /^URL=(.+)$/im.exec(await readFile(path, 'utf8'))
      return link?.[1].trim() || path
    }
    if (/\.lnk$/i.test(path)) {
      const { target, args, cwd } = shell.readShortcutLink(path)
      const isPlain = !args && (!cwd || !relative(cwd, dirname(target)))
      if (isPlain && /\.exe$/i.test(target)) return target
    }
  } catch {
    // Such as shortcuts to Microsoft Store apps. Windows can still open them.
  }
  return path
}

/** What the files that can start a game start. Leaves out all others. */
export const readGameFiles = async (paths: string[]): Promise<GameTarget[]> =>
  Promise.all(
    paths.filter(isGameFile).map(async (path) => ({
      target: await readTarget(path),
      title: basename(path, extname(path)).replace(/ - Shortcut$/, '')
    }))
  )
