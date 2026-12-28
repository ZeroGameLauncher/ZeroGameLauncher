import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { EventEmitter } from 'events'
import { spawn } from 'child_process'
import { callRunner } from 'backend/launcher'
import { windowsDaemonInfoPath } from '../helpers'
import type { ExecResult } from 'common/types'

const mockFolder = mkdtempSync(join(tmpdir(), 'zero-aurelia-'))
const marker = join(mockFolder, 'aurelia', 'daemon.info')

jest.mock('backend/launcher', () => ({ callRunner: jest.fn() }))
jest.mock('child_process', () => ({ spawn: jest.fn() }))
jest.mock('backend/constants/environment', () => ({}))
jest.mock('backend/utils', () => ({
  getHelperBin: () => ({ dir: '', bin: 'aurelia' }),
  formatTime: jest.fn(),
  sendProgressUpdate: jest.fn()
}))
jest.mock('backend/logger', () => ({
  logError: jest.fn(),
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Steam: 'Steam' }
}))
jest.mock('backend/constants/paths', () => ({ storesPath: mockFolder }))

type Aurelia = typeof import('../aurelia')
let aurelia: Aurelia
/** What happened, in order */
let log: string[]
let services: EventEmitter[]
const run = jest.mocked(callRunner)
const ci = process.env.CI

const settle = async (ms = 0) =>
  new Promise((resolve) => setTimeout(resolve, ms))

const until = async (done: () => boolean) => {
  while (!done()) await settle(5)
}

function endService() {
  rmSync(marker, { force: true })
  log.push('ended')
  services.at(-1)!.emit('exit', 0)
}

beforeEach(() => {
  // The value of the browser tests keeps the service off
  delete process.env.CI
  rmSync(join(mockFolder, 'aurelia'), { recursive: true, force: true })
  mkdirSync(join(mockFolder, 'aurelia'), { recursive: true })
  log = []
  services = []
  jest.mocked(spawn).mockImplementation(((_bin: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      pid: 1000 + services.length,
      unref: jest.fn()
    })
    if (args[1] === 'drain') {
      log.push('drain')
      setTimeout(endService, 20)
    } else {
      services.push(child)
      setTimeout(() => {
        log.push('ready')
        writeFileSync(marker, JSON.stringify({ owner_pid: process.pid }))
      }, 20)
    }
    return child
  }) as unknown as typeof spawn)
  run.mockImplementation(async ([command, action]) => {
    log.push(action ? `${command} ${action}` : command)
    await settle(10)
    return { stdout: '{}', stderr: '' }
  })
  jest.isolateModules(() => {
    aurelia = jest.requireActual<Aurelia>('../aurelia')
  })
})

afterAll(() => {
  process.env.CI = ci
  rmSync(mockFolder, { recursive: true, force: true })
})

describe("Aurelia's service", () => {
  it('starts for a command, is ready before it and ends after it', async () => {
    await aurelia.runAureliaCommand(['list'])
    await until(() => log.includes('ended'))

    expect(log).toEqual(['ready', 'list', 'drain', 'ended'])
    expect(jest.mocked(spawn).mock.calls[0][1]).toEqual([
      'daemon',
      '--owner-pid',
      String(process.pid)
    ])
  })

  it.each([
    [['config', 'download-limit']],
    [['config', 'game', '10', '--no-platform']],
    [['install', 'list']],
    [['install', 'pause', '10']],
    [['libraries']],
    [['stop', '10']],
    [['steam-wine', 'status']]
  ])('is not started for %j', async (command) => {
    await aurelia.runAureliaCommand(command)
    await settle(5)

    expect(spawn).not.toHaveBeenCalled()
    expect(run.mock.calls[0][2]?.env).toMatchObject({ AURELIA_NO_SPAWN: '1' })
  })

  it('is started for a platform change, which may download', async () => {
    await aurelia.runAureliaCommand(['config', 'game', '1', '--platform', 'x'])
    await until(() => log.includes('ended'))
    expect(services).toHaveLength(1)
  })

  it('is shared by commands which overlap, and never ends under one', async () => {
    let finishInstall!: (result: ExecResult) => void
    run.mockImplementationOnce(
      async () => new Promise((resolve) => (finishInstall = resolve))
    )
    const install = aurelia.runAureliaCommand(['install', '10'])
    await until(() => run.mock.calls.length === 1)
    await aurelia.runAureliaCommand(['list'])
    await aurelia.runAureliaCommand(['install', 'pause', '10'])
    await settle(30)
    expect(log).not.toContain('drain')

    finishInstall({ stdout: '{}', stderr: '' })
    await install
    await until(() => log.includes('ended'))
    expect(services).toHaveLength(1)
  })

  it('stays between the commands of one job', async () => {
    await aurelia.keepAurelia(async () => {
      await aurelia.runAureliaCommand(['list'])
      await settle(30)
      await aurelia.runAureliaCommand(['info', '10'])
    })
    await until(() => log.includes('ended'))
    expect(log).toEqual(['ready', 'list', 'info 10', 'drain', 'ended'])
  })

  it('is let go before the end of a job, and only once', async () => {
    const release = aurelia.holdAurelia()
    await aurelia.runAureliaCommand(['list'])
    expect(log).not.toContain('drain')
    release()
    release()
    await until(() => log.includes('ended'))

    const other = aurelia.holdAurelia()
    await aurelia.runAureliaCommand(['list'])
    await settle(5)
    expect(log.filter((entry) => entry === 'drain')).toHaveLength(1)
    other()
    await until(() => log.filter((entry) => entry === 'ended').length === 2)
  })

  it('does not start for a job without commands', async () => {
    await aurelia.keepAurelia(async () => settle())
    expect(spawn).not.toHaveBeenCalled()
  })

  it('makes a new command wait until the last service is gone', async () => {
    await aurelia.runAureliaCommand(['list'])
    await aurelia.runAureliaCommand(['info', '10'])
    await until(() => log.filter((entry) => entry === 'ended').length === 2)
    expect(log).toEqual([
      ...['ready', 'list', 'drain', 'ended'],
      ...['ready', 'info 10', 'drain', 'ended']
    ])
  })

  it('starts again after it crashed', async () => {
    const release = aurelia.holdAurelia()
    await aurelia.runAureliaCommand(['list'])
    endService()
    await settle()
    await aurelia.runAureliaCommand(['info', '10'])
    expect(services).toHaveLength(2)
    release()
    await until(() => log.filter((entry) => entry === 'ended').length === 2)
  })

  it('does not stop a command when it cannot start', async () => {
    jest.mocked(spawn).mockImplementation(() => {
      throw new Error('not found')
    })
    await expect(aurelia.runAureliaCommand(['list'])).resolves.toMatchObject({
      stdout: '{}'
    })
  })

  it('runs the next command when the last service could not be stopped', async () => {
    const start = jest.mocked(spawn).getMockImplementation()!
    jest.mocked(spawn).mockImplementation(((bin: string, args: string[]) => {
      if (args[1] === 'drain') throw new Error('not found')
      return start(bin, args, {})
    }) as unknown as typeof spawn)
    await aurelia.runAureliaCommand(['list'])
    await aurelia.runAureliaCommand(['info', '10'])
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('ends after a failed command too', async () => {
    run.mockRejectedValueOnce(new Error('failed'))
    await expect(aurelia.runAureliaCommand(['list'])).rejects.toThrow('failed')
    await until(() => log.includes('ended'))
  })
})

describe('windowsDaemonInfoPath', () => {
  // Name Aurelia wrote under Wine
  it("matches Aurelia's marker name", () => {
    const path = windowsDaemonInfoPath('\\\\.\\pipe\\aurelia-heroic-alex', {
      TEMP: '/temp'
    })
    expect(path).toBe(join('/temp', '--.-pipe-aurelia-heroic-alex.info'))
  })

  it('prefers TMP like Rust', () => {
    const path = windowsDaemonInfoPath('p', { TMP: '/a', TEMP: '/b' })
    expect(path).toBe(join('/a', 'p.info'))
  })

  it('maps each non-ASCII char once', () => {
    const path = windowsDaemonInfoPath('ü😀', { TEMP: '/t' })
    expect(path).toBe(join('/t', '--.info'))
  })
})
