import { spawn } from 'child_process'
import { app } from 'electron'
import { existsSync } from 'graceful-fs'
import { backendEvents } from 'backend/backend_events'
import { isSteamRunning } from 'backend/shortcuts/nonesteamgame/steamProcess'
import { readSteamValue } from '../aurelia'
import { openSteamFor, playInSteam } from '../host_steam'

jest.mock('electron', () => ({ app: { on: jest.fn() } }))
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

let quit: () => void
let isOpen: boolean
let values: Record<string, string>

const calls = () =>
  jest
    .mocked(spawn)
    .mock.calls.map(([program, args]) =>
      program === 'powershell' ? 'powershell' : args.join(' ')
    )
const end = (appName: string) =>
  backendEvents.emit('gameStatusUpdate', { appName, status: 'done' })

async function start(appName: string) {
  const isReady = await openSteamFor(appName, new AbortController().signal)
  quit ??= jest.mocked(app.on).mock.calls[0][1] as () => void
  return isReady
}

beforeEach(() => {
  jest.useFakeTimers()
  isOpen = false
  values = { SteamPath: '/steam', ActiveUser: '0x5', RunningAppID: '0x0' }
  jest.mocked(existsSync).mockReturnValue(true)
  jest.mocked(isSteamRunning).mockImplementation(() => isOpen)
  jest.mocked(readSteamValue).mockImplementation((name) => values[name])
  const child = { on: () => child, unref: jest.fn() }
  jest.mocked(spawn).mockImplementation((program, args) => {
    expect(['/steam/steam.exe', 'powershell']).toContain(program)
    if (args[0] === '-silent') isOpen = true
    if (args[0] === '-shutdown') isOpen = false
    return child as never
  })
})
afterEach(() => {
  end('10')
  end('20')
  quit()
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
    jest.advanceTimersByTime(60_000)
    expect(calls()).toEqual([])
  })

  it('closes it some time after the last game', async () => {
    await start('10')
    await start('20')
    end('10')
    jest.advanceTimersByTime(60_000)
    end('20')
    expect(calls()).toEqual(['-silent'])
    jest.advanceTimersByTime(30_000)
    expect(calls()).toEqual(['-silent', '-shutdown'])
  })

  it('waits while Steam still knows of a running game', async () => {
    await start('10')
    end('10')
    values.RunningAppID = '0xa'
    jest.advanceTimersByTime(60_000)
    expect(calls()).toEqual(['-silent'])
    values.RunningAppID = '0x0'
    jest.advanceTimersByTime(30_000)
    expect(calls()).toEqual(['-silent', '-shutdown'])
  })

  it('stays open for a game started meanwhile', async () => {
    await start('10')
    end('10')
    await start('20')
    jest.advanceTimersByTime(60_000)
    expect(calls()).toEqual(['-silent'])
    end('20')
    quit()
    expect(calls()).toEqual(['-silent', 'powershell'])
  })
})

describe('a game started by Steam', () => {
  const play = (signal = new AbortController().signal, onStart = jest.fn()) =>
    playInSteam({
      appId: '10',
      args: ['-window'],
      folder: '/games/ten',
      signal,
      onStart
    })

  it('is over when Steam says so', async () => {
    const onStart = jest.fn()
    let isStarted: boolean | undefined
    void play(undefined, onStart).then((started) => (isStarted = started))
    await jest.advanceTimersByTimeAsync(60_000)
    expect(calls()).toEqual(['-applaunch 10 -window'])
    expect(onStart).not.toHaveBeenCalled()

    values.RunningAppID = '0xa'
    await jest.advanceTimersByTimeAsync(60_000)
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(isStarted).toBeUndefined()

    values.RunningAppID = '0x0'
    await jest.advanceTimersByTimeAsync(3000)
    expect(isStarted).toBe(true)
  })

  it('ends with the programs in its folder', async () => {
    const stop = new AbortController()
    values.RunningAppID = '0xa'
    const played = play(stop.signal)
    await jest.advanceTimersByTimeAsync(5000)
    stop.abort()
    await jest.advanceTimersByTimeAsync(3000)
    await expect(played).resolves.toBe(true)
    const [program, , options] = jest.mocked(spawn).mock.calls[1]
    expect(program).toBe('powershell')
    expect(options.env?.ZERO_FOLDER).toBe('/games/ten/')
  })

  it('ends as soon as it appears after a cancelled start', async () => {
    const stop = new AbortController()
    const played = play(stop.signal)
    await jest.advanceTimersByTimeAsync(5000)
    stop.abort()
    await jest.advanceTimersByTimeAsync(10_000)
    expect(calls()).toEqual(['-applaunch 10 -window'])
    values.RunningAppID = '0xa'
    await jest.advanceTimersByTimeAsync(2000)
    await expect(played).resolves.toBe(true)
    expect(calls()).toEqual(['-applaunch 10 -window', 'powershell'])
  })

  it('has not started if Steam never says so', async () => {
    const played = play()
    await jest.advanceTimersByTimeAsync(300_000)
    await expect(played).resolves.toBe(false)
  })
})
