import { spawn } from 'child_process'
import { existsSync } from 'graceful-fs'
import { backendEvents } from 'backend/backend_events'
import { isSteamRunning } from 'backend/shortcuts/nonesteamgame/steamProcess'
import { readSteamValue } from '../aurelia'
import { openSteamFor, playInSteam } from '../host_steam'

jest.mock('child_process', () => ({ spawn: jest.fn() }))
jest.mock('graceful-fs', () => ({ existsSync: jest.fn() }))
jest.mock('backend/logger', () => ({
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Steam: 'Steam' }
}))
jest.mock('backend/shortcuts/nonesteamgame/steamProcess', () => ({
  isSteamRunning: jest.fn()
}))
jest.mock('../aurelia', () => ({ readSteamValue: jest.fn() }))

let isOpen: boolean
// Every Steam has another one
let lastPid = 0
const newPid = () => `0x${(++lastPid).toString(16)}`
let values: Record<string, string>

const calls = () =>
  jest.mocked(spawn).mock.calls.map(([, args]) => args.join(' '))
const end = (appName: string) =>
  backendEvents.emit('gameStatusUpdate', { appName, status: 'done' })

const start = async (appName: string) =>
  openSteamFor(appName, new AbortController().signal)

beforeEach(() => {
  jest.useFakeTimers()
  isOpen = false
  values = {
    SteamPath: '/steam',
    ActiveUser: '0x5',
    RunningAppID: '0x0',
    pid: newPid()
  }
  jest.mocked(existsSync).mockReturnValue(true)
  jest.mocked(isSteamRunning).mockImplementation(() => isOpen)
  jest.mocked(readSteamValue).mockImplementation((name) => values[name])
  const child = { on: () => child, unref: jest.fn() }
  jest.mocked(spawn).mockImplementation((program, args) => {
    expect(program).toBe('/steam/steam.exe')
    if (args[0] === '-silent') {
      isOpen = true
      values.pid = newPid()
    }
    if (args[0] === '-shutdown') isOpen = false
    return child as never
  })
})
afterEach(() => {
  end('10')
  end('20')
  jest.useRealTimers()
})

describe('opening Steam for a game', () => {
  it('waits until it is signed in', async () => {
    values.ActiveUser = '0x0'
    let isReady: boolean | undefined
    void start('10').then((ready) => (isReady = ready))
    await jest.advanceTimersByTimeAsync(60_000)
    expect(calls()).toEqual(['-silent'])
    expect(isReady).toBeUndefined()
    values.ActiveUser = '0x5'
    await jest.advanceTimersByTimeAsync(1000)
    expect(isReady).toBe(true)
  })

  it('gives up in the end, or at once without Steam', async () => {
    values.ActiveUser = '0x0'
    const late = start('10')
    await jest.advanceTimersByTimeAsync(121_000)
    await expect(late).resolves.toBe(false)
    end('10')
    jest.advanceTimersByTime(60_000)
    expect(calls()).toEqual(['-silent'])

    isOpen = false
    jest.mocked(existsSync).mockReturnValue(false)
    await expect(start('10')).resolves.toBe(false)
  })

  it('stops waiting when the start is cancelled', async () => {
    values.ActiveUser = '0x0'
    const stop = new AbortController()
    const cancelled = openSteamFor('10', stop.signal)
    stop.abort()
    await jest.advanceTimersByTimeAsync(1000)
    await expect(cancelled).resolves.toBe(false)
  })
})

describe('closing Steam after a game', () => {
  it('leaves Steam open if it was open before', async () => {
    isOpen = true
    await start('10')
    end('10')
    expect(calls()).toEqual([])
  })

  it('closes it right after the last game', async () => {
    await start('10')
    await start('20')
    end('10')
    expect(calls()).toEqual(['-silent'])
    // Steam has not noticed the end yet
    values.RunningAppID = '0x14'
    end('20')
    expect(calls()).toEqual(['-silent', '-shutdown'])
  })

  it('leaves it open for a game Zero did not start', async () => {
    await start('10')
    values.RunningAppID = '0x1e'
    end('10')
    expect(calls()).toEqual(['-silent'])
  })

  it('does not wait for a Steam the user opened since', async () => {
    await start('10')
    end('10')
    isOpen = true
    values.pid = newPid()
    await expect(start('20')).resolves.toBe(true)
    end('20')
    expect(calls()).toEqual(['-silent', '-shutdown'])
  })

  it('starts it again when it is still closing', async () => {
    await start('10')
    end('10')
    isOpen = true
    let isReady: boolean | undefined
    void start('20').then((ready) => (isReady = ready))
    await jest.advanceTimersByTimeAsync(5000)
    expect(calls()).toEqual(['-silent', '-shutdown'])
    expect(isReady).toBeUndefined()
    isOpen = false
    await jest.advanceTimersByTimeAsync(1000)
    expect(calls()).toEqual(['-silent', '-shutdown', '-silent'])
    expect(isReady).toBe(true)
  })
})

it('asks Steam to start a game with its options', () => {
  expect(playInSteam('10', ['-window'])).toBe(true)
  expect(calls()).toEqual(['-applaunch 10 -window'])
  jest.mocked(existsSync).mockReturnValue(false)
  expect(playInSteam('10', [])).toBe(false)
})
