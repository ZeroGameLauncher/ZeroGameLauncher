import { createDecipheriv } from 'crypto'
import { readFile } from 'fs/promises'
import { existsSync } from 'graceful-fs'
import { basename, join, normalize } from 'path'
import type { GameInfo } from 'common/types'
import type {
  LibraryManager,
  RunnerBackupPaths
} from 'common/types/game_manager'
import { isWindows } from 'backend/constants/environment'
import { sendFrontendMessage } from 'backend/ipc'
import { logError, logInfo, logWarning, LogPrefix } from 'backend/logger'
import { findCover } from 'backend/steamgrid'
import { stripTrademarks } from '../sideload/scan'
import { libraryStore } from './electronStores'
import EAGame from './games'

// The EA app installs, updates and starts the games. This only finds them.

// The list of the EA app. Its folder, key and start value are the SHA3-256 of
// fixed texts, which are the same on every computer.
const LIST =
  '530c11479fe252fc5aabc24935b9776d4900eb3ba58fdc271e0d6229413ad40e/IS'
const KEY = '8f4c9090ff0980b2ffe1db0afe1654422fe1ac7e0afa6aad5315e52e051a3d1b'
const START = '84efc4b836119c20419398c3f3f2bcef'

interface InstallInfo {
  baseInstallPath?: string
  /** Only DLCs have one */
  dlcSubPath?: string
}

/** @returns The folders of the installed games */
export function readList(file: Buffer) {
  const decipher = createDecipheriv(
    'aes-256-cbc',
    Buffer.from(KEY, 'hex'),
    Buffer.from(START, 'hex')
  )
  // A checksum comes first
  const text = Buffer.concat([
    decipher.update(file.subarray(64)),
    decipher.final()
  ]).toString()
  const { installInfos } = JSON.parse(text) as { installInfos: InstallInfo[] }
  const folders = installInfos.flatMap(({ baseInstallPath, dlcSubPath }) =>
    baseInstallPath && !dlcSubPath ? [normalize(baseInstallPath)] : []
  )
  return [...new Set(folders)]
}

const decodeXml = (text: string) =>
  text
    .replace(/&#(x?)([\da-f]+);/gi, (_, isHex: string, code: string) =>
      String.fromCodePoint(parseInt(code, isHex ? 16 : 10))
    )
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')

/** What the EA app writes next to each game, older ones have other names */
export function readManifest(file: Buffer) {
  const isUtf16 = file[0] === 0xff && file[1] === 0xfe
  const text = file.toString(isUtf16 ? 'utf16le' : 'utf8')
  const ids = [...text.matchAll(/<contentID>\s*([^<]+?)\s*<\/contentID>/gi)]
  // In English, which is what covers and scores are looked up with
  const title =
    /<gameTitle\s+locale="en_US"\s*>([^<]+)</i.exec(text) ??
    /<localeInfo\s+locale="en_US"\s*>\s*<title>([^<]+)</i.exec(text)
  return {
    ids: [...new Set(ids.map(([, id]) => decodeXml(id)))],
    title: title ? decodeXml(title[1]) : undefined
  }
}

async function findGames(): Promise<GameInfo[]> {
  const programData = process.env.ProgramData ?? 'C:\\ProgramData'
  const list = join(programData, 'EA Desktop', LIST)
  if (!existsSync(list)) return []

  const known = new Map(
    libraryStore.get('games', []).map((game) => [game.app_name, game])
  )
  const games = new Map<string, GameInfo>()
  for (const path of readList(await readFile(list))) {
    // A removed game can stay in the list
    if (!existsSync(path)) continue
    const manifest = await readFile(
      join(path, '__Installer', 'installerdata.xml')
    )
      .then(readManifest)
      .catch(() => undefined)
    if (!manifest?.ids.length) {
      logWarning(`${path} does not say how the EA app starts it`, LogPrefix.EA)
      continue
    }
    // Settings are stored under it for all stores, and others also use numbers
    const app_name = `ea_${manifest.ids[0].replace(/[^\w.-]/g, '_')}`
    const cover = known.get(app_name)?.art_square ?? ''
    games.set(app_name, {
      runner: 'ea',
      app_name,
      title: stripTrademarks(manifest.title || basename(path)),
      install: { install_path: path, platform: 'Windows', is_dlc: false },
      art_cover: cover,
      art_square: cover,
      is_installed: true,
      canRunOffline: true,
      launchUrl: `origin2://game/launch?offerIds=${manifest.ids.map(encodeURIComponent).join()}`
    })
  }

  await Promise.all(
    [...games.values()].map(async (game) => {
      game.art_square ||= (await findCover(game.title)) ?? ''
      game.art_cover = game.art_square
    })
  )
  return [...games.values()]
}

export default class EALibraryManager implements LibraryManager {
  init = async () => {
    if (await this.update()) sendFrontendMessage('refreshLibrary', 'ea')
  }

  /** @returns Whether something changed */
  private async update() {
    if (!isWindows) return false
    try {
      const games = await findGames()
      const before = JSON.stringify(libraryStore.get('games', []))
      if (JSON.stringify(games) === before) return false
      libraryStore.set('games', games)
      logInfo(`Found ${games.length} games of the EA app`, LogPrefix.EA)
      return true
    } catch (error) {
      // The ones of the last time stay
      logError(['Could not look for games of the EA app:', error], LogPrefix.EA)
      return false
    }
  }

  refresh = async () => {
    await this.update()
    return null
  }

  getGame = (id: string) => new EAGame(id)
  getGameInfo = (appName: string) =>
    libraryStore.get('games', []).find((game) => game.app_name === appName)
  listUpdateableGames = async () => []
  getInstallInfo = async () => undefined
  changeGameInstallPath = async () => {}
  getBackupPaths = (): RunnerBackupPaths => ({
    credentials: [],
    libraryCache: []
  })
}
