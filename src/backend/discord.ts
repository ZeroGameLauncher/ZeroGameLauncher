import { randomUUID } from 'crypto'
import { app } from 'electron'
import { existsSync } from 'graceful-fs'
import { connect, type Socket } from 'net'
import { join } from 'path'
import type { GameInfo, RpcClient } from 'common/types'
import { isLinux, isMac, isWindows } from 'backend/constants/environment'
import { logInfo, LogPrefix, logWarning } from 'backend/logger'

// The kinds of messages between a program and Discord
const HANDSHAKE = 0
const FRAME = 1
const CLOSE = 2
const PING = 3
const PONG = 4

const LINUX_FOLDERS = [
  'snap.discord',
  'app/com.discordapp.Discord',
  'app/com.discordapp.DiscordCanary',
  'app/com.discordapp.DiscordPTB',
  'app/dev.vencord.Vesktop'
]

/** Where Discord can listen */
function getPaths() {
  const names = Array.from({ length: 10 }, (_, id) => `discord-ipc-${id}`)
  if (isWindows) return names.map((name) => `\\\\?\\pipe\\${name}`)

  const { XDG_RUNTIME_DIR, TMPDIR, TMP, TEMP } = process.env
  const root = XDG_RUNTIME_DIR ?? TMPDIR ?? TMP ?? TEMP ?? '/tmp'
  return ['', ...(isLinux ? LINUX_FOLDERS : [])]
    .flatMap((folder) => names.map((name) => join(root, folder, name)))
    .filter((path) => existsSync(path))
}

const open = async (path: string) =>
  new Promise<Socket | undefined>((resolve) => {
    const socket = connect(path)
    socket.on('connect', () => resolve(socket))
    socket.on('error', () => resolve(undefined))
  })

function send(socket: Socket, kind: number, content: string) {
  const body = Buffer.from(content)
  const head = Buffer.alloc(8)
  head.writeUInt32LE(kind, 0)
  head.writeUInt32LE(body.length, 4)
  socket.write(Buffer.concat([head, body]))
}

function getActivity({ title, art_icon, art_square }: GameInfo) {
  const versionText = `Zero ${app.getVersion()}`
  const image = art_icon || art_square
  const os = isWindows ? 'Windows' : isMac ? 'macOS' : 'Linux'
  return {
    name: title,
    type: 0,
    created_at: Date.now(),
    instance: false,
    state: `via Zero on ${os}`,
    timestamps: { start: Date.now() },
    assets: image?.startsWith('http')
      ? {
          large_image: image,
          small_image: 'icon_new',
          large_text: title,
          small_text: versionText
        }
      : { large_image: 'icon_new', large_text: versionText },
    status_display_type: 0 // Use game title for name plate
  }
}

/** Shows the game on Discord until the connection is destroyed */
export function showOnDiscord(gameInfo: GameInfo): RpcClient {
  let socket: Socket | undefined
  let isOver = false

  const onMessage = (kind: number, content: string) => {
    if (kind === PING) return send(socket!, PONG, content)
    if (kind !== FRAME && kind !== CLOSE) return
    const { evt } = JSON.parse(content) as { evt?: string }
    if (evt === 'READY') {
      const args = { pid: process.pid, activity: getActivity(gameInfo) }
      const request = { cmd: 'SET_ACTIVITY', args, nonce: randomUUID() }
      send(socket!, FRAME, JSON.stringify(request))
      logInfo('Started Discord Rich Presence', LogPrefix.Backend)
    } else if (evt === 'ERROR' || kind === CLOSE) {
      logWarning(['Discord refused:', content], LogPrefix.Backend)
    }
  }

  const start = async () => {
    for (const path of getPaths()) {
      socket = await open(path)
      if (isOver) socket?.destroy()
      if (socket || isOver) break
    }
    if (isOver) return
    if (!socket) throw new Error('Could not find a running Discord')

    let received = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      received = Buffer.concat([received, chunk])
      while (received.length >= 8) {
        const end = 8 + received.readUInt32LE(4)
        if (received.length < end) return
        onMessage(received.readUInt32LE(0), received.toString('utf8', 8, end))
        received = received.subarray(end)
      }
    })
    send(
      socket,
      HANDSHAKE,
      JSON.stringify({ v: 1, client_id: '852942976564723722' })
    )
  }

  start().catch((error) =>
    logWarning(['Discord did not answer:', error], LogPrefix.Backend)
  )
  return {
    destroy: () => {
      isOver = true
      socket?.destroy()
    }
  }
}
