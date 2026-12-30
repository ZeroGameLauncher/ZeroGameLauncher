import { mkdtempSync, rmSync } from 'fs'
import { createServer, type Socket } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import type { GameInfo } from 'common/types'
import { logWarning } from 'backend/logger'
import { showOnDiscord } from '../discord'

jest.mock('electron', () => ({ app: { getVersion: () => '0.7.0' } }))
jest.mock('backend/logger', () => ({
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: {}
}))
jest.mock('backend/constants/environment', () => ({ isLinux: true }))

const folder = mkdtempSync(join(tmpdir(), 'discord-'))
const env = { ...process.env }
beforeAll(() => (process.env.XDG_RUNTIME_DIR = folder))
afterAll(() => {
  process.env = env
  rmSync(folder, { recursive: true, force: true })
})

const game = { title: 'Élan', art_square: 'https://a/b.jpg' } as GameInfo

const frame = (kind: number, content: object | string) => {
  const body = Buffer.from(JSON.stringify(content))
  const head = Buffer.alloc(8)
  head.writeUInt32LE(kind, 0)
  head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body])
}

it('shows the game, answers pings and leaves', async () => {
  const got: [number, any][] = []
  let answered: () => void
  const answers = new Promise<void>((resolve) => (answered = resolve))
  let left: () => void
  const leaving = new Promise<void>((resolve) => (left = resolve))

  const onConnection = (socket: Socket) => {
    socket.on('close', () => left())
    socket.on('data', (data) => {
      for (let at = 0; at < data.length; ) {
        const end = at + 8 + data.readUInt32LE(at + 4)
        const kind = data.readUInt32LE(at)
        got.push([kind, JSON.parse(data.toString('utf8', at + 8, end))])
        at = end
      }
      if (got.length === 1) {
        // Messages can arrive in pieces
        const reply = Buffer.concat([
          frame(1, { evt: 'READY', data: { name: 'é' } }),
          frame(3, 'ping')
        ])
        socket.write(reply.subarray(0, 13))
        setTimeout(() => socket.write(reply.subarray(13)), 20)
      }
      if (got.length === 3) answered()
    })
  }
  const server = createServer(onConnection)
  await new Promise<void>((resolve) =>
    server.listen(join(folder, 'discord-ipc-3'), resolve)
  )

  const shown = showOnDiscord(game)
  await answers
  shown.destroy()
  await leaving
  server.close()

  expect(got[0]).toEqual([0, { v: 1, client_id: expect.any(String) }])
  expect(got[1][1]).toMatchObject({
    cmd: 'SET_ACTIVITY',
    args: {
      pid: process.pid,
      activity: { name: 'Élan', assets: { large_image: 'https://a/b.jpg' } }
    }
  })
  expect(got[2]).toEqual([4, 'ping'])
})

it('only notes that Discord does not run', async () => {
  const shown = showOnDiscord(game)
  await new Promise(setImmediate)
  expect(logWarning).toHaveBeenCalledTimes(1)
  shown.destroy()
})
