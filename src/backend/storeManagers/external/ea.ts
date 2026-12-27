import { createDecipheriv } from 'crypto'
import { readFile } from 'fs/promises'
import { existsSync } from 'graceful-fs'
import { basename, join, normalize } from 'path'
import { logWarning, LogPrefix } from 'backend/logger'
import type { ExternalGameInfo } from './library'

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

export async function findEAGames(): Promise<ExternalGameInfo[]> {
  const programData = process.env.ProgramData ?? 'C:\\ProgramData'
  const list = join(programData, 'EA Desktop', LIST)
  if (!existsSync(list)) return []

  const games: ExternalGameInfo[] = []
  for (const folder of readList(await readFile(list))) {
    // A removed game can stay in the list
    if (!existsSync(folder)) continue
    const manifest = await readFile(
      join(folder, '__Installer', 'installerdata.xml')
    )
      .then(readManifest)
      .catch(() => undefined)
    if (!manifest?.ids.length) {
      logWarning(
        `${folder} does not say how the EA app starts it`,
        LogPrefix.EA
      )
      continue
    }
    games.push({
      id: manifest.ids[0],
      title: manifest.title || basename(folder),
      folder,
      launchUrl: `origin2://game/launch?offerIds=${manifest.ids.map(encodeURIComponent).join()}`
    })
  }
  return games
}
