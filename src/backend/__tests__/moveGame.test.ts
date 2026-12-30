import { exec, spawn } from 'child_process'
import { existsSync, realpathSync } from 'graceful-fs'
import { EventEmitter } from 'events'
import { lstat, rename } from 'fs/promises'
import { PassThrough } from 'stream'
import { moveGame } from '../utils'
import { sendFrontendMessage } from '../ipc'

jest.mock('child_process', () => ({ spawn: jest.fn(), exec: jest.fn() }))
jest.mock('backend/logger', () => ({
  LogPrefix: { Backend: 'Backend', Gog: 'Gog' },
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  logError: jest.fn(),
  logDebug: jest.fn()
}))
jest.mock('../ipc', () => ({
  addHandler: jest.fn(),
  addListener: jest.fn(),
  sendFrontendMessage: jest.fn()
}))
jest.mock('backend/constants/environment', () => ({ isLinux: true }))
jest.mock('fs/promises', () => ({
  ...jest.requireActual('fs/promises'),
  lstat: jest.fn(),
  rename: jest.fn()
}))
jest.mock('graceful-fs', () => ({
  ...jest.requireActual('graceful-fs'),
  existsSync: jest.fn(() => true),
  realpathSync: jest.fn((value: string) => value)
}))

type FakeChild = EventEmitter & { stdout: PassThrough; stderr: PassThrough }

function mockRun(exitCode: number, output: string[] = []) {
  ;(spawn as unknown as jest.Mock).mockImplementation(() => {
    const child = new EventEmitter() as FakeChild
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    setImmediate(() => {
      output.forEach((data) => child.stdout.emit('data', data))
      child.emit('close', exitCode)
    })
    return child
  })
}

function spawnCalls(): Array<[string, string[]]> {
  return (spawn as unknown as jest.Mock).mock.calls.map(
    (call) => call.slice(0, 2) as [string, string[]]
  )
}

const gameInfo = {
  app_name: 'test',
  title: 'Test',
  runner: 'gog',
  install: { install_path: '/games/Test' }
} as never

describe('moveGame', () => {
  beforeEach(() => {
    ;(lstat as jest.Mock).mockResolvedValue({ isSymbolicLink: () => false })
    ;(rename as jest.Mock).mockRejectedValue(new Error('EXDEV'))
    ;(exec as unknown as jest.Mock).mockImplementation(
      (_command: string, callback: (err: null, out: string) => void) =>
        callback(null, '/usr/bin/rsync')
    )
    ;(existsSync as jest.Mock).mockReturnValue(true)
    ;(realpathSync as unknown as jest.Mock).mockImplementation(
      (value: string) => value
    )
  })

  it('refuses to move a game into its own folder', async () => {
    const result = await moveGame('/games', gameInfo)

    expect(result.status).toBe('error')
    expect(spawnCalls().some(([command]) => command === 'rm')).toBe(false)
    expect(spawnCalls().some(([command]) => command === 'rsync')).toBe(false)
  })

  it('refuses the same folder reached through a symlink', async () => {
    // Fedora Atomic and friends mount the home as a symlink, so two paths that
    // look different are the same folder on disk.
    ;(realpathSync as unknown as jest.Mock).mockImplementation(
      (value: string) =>
        value.startsWith('/home/user')
          ? value.replace('/home/user', '/var/home/user')
          : value
    )

    const result = await moveGame('/var/home/user/games', {
      app_name: 'test',
      title: 'Test',
      runner: 'gog',
      install: { install_path: '/home/user/games/Test' }
    } as never)

    expect(result.status).toBe('error')
    expect(spawnCalls().some(([command]) => command === 'rm')).toBe(false)
    expect(spawnCalls().some(([command]) => command === 'rsync')).toBe(false)
  })

  it('only renames the folder within one disk', async () => {
    ;(rename as jest.Mock).mockResolvedValue(undefined)

    const result = await moveGame('/new-place', gameInfo)

    expect(result.status).toBe('done')
    expect(rename).toHaveBeenCalledWith('/games/Test', '/new-place/Test')
    expect(spawnCalls()).toEqual([])
  })

  it('does not delete the install when the copy fails', async () => {
    mockRun(11)

    const result = await moveGame('/new-place', gameInfo)

    expect(result.status).toBe('error')
    expect(spawnCalls().some(([command]) => command === 'rsync')).toBe(true)
    expect(spawnCalls().some(([command]) => command === 'rm')).toBe(false)
  })

  it('removes the old folder only after a successful copy', async () => {
    mockRun(0)

    const result = await moveGame('/new-place', gameInfo)

    expect(result.status).toBe('done')
    expect(spawnCalls().some(([command]) => command === 'rm')).toBe(true)
  })

  it('does not show every small file', async () => {
    const names = Array.from({ length: 500 }, (_, i) => `file${i}\n`)
    mockRun(0, names)

    await moveGame('/new-place', gameInfo)

    const shown = jest
      .mocked(sendFrontendMessage)
      .mock.calls.filter(([name]) => name === 'progressUpdate')
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.length).toBeLessThan(10)
    expect(shown[0][1]).toMatchObject({
      status: 'moving',
      progress: { file: 'file0' }
    })
  })
})
