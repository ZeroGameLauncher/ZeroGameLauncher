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
jest.mock('backend/running_game', () => ({ windowsHelper: '/zero_game.exe' }))
jest.mock('../aurelia', () => ({ readSteamValue: jest.fn() }))

let isOpen: boolean
// Every Steam has another one
let lastPid = 0
const newPid = () => `0x${(++lastPid).toString(16)}`
let values: Record<string, string>

/** What was started, the helper is `close` */
let calls: string[]
/** The helper is done: 0 if it asked Steam to quit */
let closed: (code: number) => void
const kill = jest.fn()
const end = (appName: string) =>
  backendEvents.emit('gameStatusUpdate', { appName, status: 'done' })

const start = async (appName: string, isTracked = true) =>
  openSteamFor(appName, new AbortController().signal, isTracked)

beforeEach(() => {
  jest.useFakeTimers()
  isOpen = false
  values = {
    SteamPath: '/steam',
    ActiveUser: '0x5',
    pid: newPid()
  }
  jest.mocked(existsSync).mockReturnValue(true)
  jest.mocked(isSteamRunning).mockImplementation(() => isOpen)
  jest.mocked(readSteamValue).mockImplementation((name) => values[name])
  calls = []
  jest.mocked(spawn).mockImplementation((program, args) => {
    const child = {
      on: (event: string, listener: typeof closed) => {
        if (event === 'exit') closed = listener
        return child
      },
      unref: jest.fn(),
      kill
    }
    if (program === '/zero_game.exe') {
      calls.push('close')
      return child as never
    }
    expect(program).toBe('/steam/steam.exe')
    calls.push(args.join(' '))
    if (args[0] === '-silent') {
      isOpen = true
      values.pid = newPid()
    }
    return child as never
  })
})
afterEach(() => {
  end('10')
  end('20')
  // Nothing is left for the next test
  if (calls.includes('close')) closed(1)
  kill.mockClear()
  jest.useRealTimers()
})

describe('opening Steam for a game', () => {
  it('waits until it is signed in', async () => {
    values.ActiveUser = '0x0'
    let isReady: boolean | undefined
    void start('10').then((ready) => (isReady = ready))
    await jest.advanceTimersByTimeAsync(60_000)
    expect(calls).toEqual(['-silent'])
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
    expect(calls).toEqual(['-silent'])

    isOpen = false
    jest.mocked(existsSync).mockReturnValue(false)
    await expect(start('10')).resolves.toBe(false)
  })

  it('leaves it open for a game that is not tracked', async () => {
    await start('10', false)
    end('10')
    expect(calls).toEqual(['-silent'])
  })

  it('stops waiting when the start is cancelled', async () => {
    values.ActiveUser = '0x0'
    const stop = new AbortController()
    const cancelled = openSteamFor('10', stop.signal, true)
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
    expect(calls).toEqual([])
  })

  it('closes it after the last game', async () => {
    await start('10')
    await start('20')
    end('10')
    expect(calls).toEqual(['-silent'])
    end('20')
    expect(calls).toEqual(['-silent', 'close'])
  })

  it('keeps it for a game that starts before it was asked to quit', async () => {
    await start('10')
    end('10')
    await expect(start('20')).resolves.toBe(true)
    expect(kill).toHaveBeenCalledTimes(1)
    end('20')
    expect(calls).toEqual(['-silent', 'close', 'close'])
  })

  it('leaves it open when it runs another game', async () => {
    await start('10')
    end('10')
    closed(1)
    await start('20')
    end('20')
    expect(calls).toEqual(['-silent', 'close'])
  })

  it('does not wait for a Steam the user opened since', async () => {
    await start('10')
    end('10')
    closed(0)
    values.pid = newPid()
    await expect(start('20')).resolves.toBe(true)
    end('20')
    expect(calls).toEqual(['-silent', 'close'])
  })

  it('starts it again when it is still closing', async () => {
    await start('10')
    end('10')
    closed(0)
    let isReady: boolean | undefined
    void start('20').then((ready) => (isReady = ready))
    await jest.advanceTimersByTimeAsync(5000)
    expect(calls).toEqual(['-silent', 'close'])
    expect(isReady).toBeUndefined()
    isOpen = false
    await jest.advanceTimersByTimeAsync(1000)
    expect(calls).toEqual(['-silent', 'close', '-silent'])
    expect(isReady).toBe(true)
  })
})

it('asks Steam to start a game with its options', () => {
  expect(playInSteam('10', ['-window'])).toBe(true)
  expect(calls).toEqual(['-applaunch 10 -window'])
  jest.mocked(existsSync).mockReturnValue(false)
  expect(playInSteam('10', [])).toBe(false)
})
