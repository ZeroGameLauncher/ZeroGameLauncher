import { execFileSync } from 'child_process'
import { createDecipheriv } from 'crypto'
import { readFile } from 'fs/promises'
import { existsSync } from 'graceful-fs'
import { basename, join } from 'path'
import { logWarning, LogPrefix } from 'backend/logger'
import { windowsHelper } from 'backend/running_game'
import type { ExternalGameInfo } from './library'
import { getUbisoftFolders } from './ubisoft_folders'

/** Reads protobuf, which is how Ubisoft Connect saves its files */
function readFields(data: Buffer) {
  const fields: { id: number; value: number | Buffer }[] = []
  let at = 0
  const readNumber = () => {
    let value = 0
    for (let factor = 1; ; factor *= 128) {
      const byte = data[at++]
      value += (byte & 127) * factor
      if (!(byte & 128)) return value
    }
  }
  while (at < data.length) {
    const tag = readNumber()
    const type = tag & 7
    let value: number | Buffer
    if (type === 0) value = readNumber()
    else {
      const size = type === 2 ? readNumber() : type === 1 ? 8 : 4
      value = data.subarray(at, at + size)
      at += size
    }
    fields.push({ id: tag >>> 3, value })
  }
  return fields
}

function readField(data: Buffer, id: number) {
  const value = readFields(data).find((field) => field.id === id)?.value
  if (!Buffer.isBuffer(value)) throw new Error(`Field ${id} is missing`)
  return value
}

/** Opens a file of Ubisoft Connect with its key, which Windows protects */
export async function decrypt(
  file: Buffer,
  getKey: (id: string) => Promise<Buffer>
) {
  const envelope = readField(file, 1)
  const header = readField(readField(envelope, 1), 2)
  const key = await getKey(readField(header, 2).toString('latin1'))
  const decipher = createDecipheriv('aes-256-gcm', key, readField(header, 3), {
    authTagLength: 16
  })
  decipher.setAuthTag(readField(header, 4))
  return Buffer.concat([
    decipher.update(readField(envelope, 2)),
    decipher.final()
  ])
}

/** @returns The names of all ways to start a game, in the order of its links */
export function readLaunchNames(info: string) {
  const [root, texts = ''] = info.split(/^localizations:/m)
  const translate = (text = '') => {
    const value = text.trim().replace(/^(["'])(.*)\1$/, '$2')
    // The first language is the default
    return /^\w+$/.test(value)
      ? (new RegExp(`^ +${value}: *(.+)$`, 'm').exec(texts)?.[1].trim() ??
          value)
      : value
  }
  const online = root.split(/^ {4}online:/m)[1]?.split(/^ {0,4}\S/m)[0] ?? ''
  const programs = online
    .split(/^ +- (?=shortcut_name:)/m)
    .slice(1)
    .map((program) => {
      const read = (name: string) =>
        translate(new RegExp(`^ *${name}:(.*)$`, 'm').exec(program)?.[1])
      return {
        title: read('shortcut_name'),
        description: read('description'),
        file: read('relative')
      }
    })
  const names = programs.map((program) => program.description)
  return programs.map(({ title, description, file }) =>
    description && names.indexOf(description) === names.lastIndexOf(description)
      ? description
      : title || description || file
  )
}

/** @returns For each installed game, the names of all ways to start it */
export async function findLaunchNames() {
  const folder = join(process.env.LOCALAPPDATA ?? '', 'Ubisoft Game Launcher')
  const path = join(folder, 'cache', 'configuration', 'configurations.vdat')
  const found = new Map<string, string[]>()
  if (!existsSync(path)) return found
  try {
    const list = await decrypt(await readFile(path), async (id) =>
      execFileSync(windowsHelper, {
        input: await readFile(join(folder, 'store', `${basename(id)}.bin`)),
        env: { ...process.env, ZERO_GAME_MODE: 'unprotect' },
        windowsHide: true
      })
    )
    for (const { value } of readFields(list)) {
      if (!Buffer.isBuffer(value)) continue
      const game = readFields(value)
      const [id, installId, info] = [1, 2, 3].map(
        (field) => game.find((entry) => entry.id === field)?.value
      )
      if (!Buffer.isBuffer(info)) continue
      const names = readLaunchNames(info.toString())
      found.set(String(id), names)
      // Editions of a game can share their files
      if (!found.has(String(installId))) found.set(String(installId), names)
    }
  } catch (error) {
    // The games start without them
    logWarning(
      ['Could not read how games can start:', error],
      LogPrefix.Ubisoft
    )
  }
  return found
}

/** The folders have the names of the games, such as `WATCH_DOGS2` */
const toTitle = (folder: string) =>
  basename(folder)
    .replaceAll('_', ' ')
    .replaceAll('’', "'")
    .replace(/(?<=[a-z]{2})(?=\d+$)/i, ' ')

export async function findUbisoftGames(): Promise<ExternalGameInfo[]> {
  const folders = [...(await getUbisoftFolders())].filter(([, folder]) =>
    existsSync(folder)
  )
  const names = folders.length ? await findLaunchNames() : undefined
  return folders.map(([id, folder]) => ({
    id,
    title: toTitle(folder),
    folder,
    // The last number says which way to start it
    launchUrl: `uplay://launch/${id}/0`,
    launchNames: names?.get(id)
  }))
}
