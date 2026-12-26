import { spawn } from 'child_process'
import { app } from 'electron'
import { backendEvents } from 'backend/backend_events'
import { isSteamRunning } from 'backend/shortcuts/nonesteamgame/steamProcess'
import { readSteamValue } from '../aurelia'

jest.mock('electron', () => ({ app: { on: jest.fn() } }))
jest.mock('child_process', () => ({ spawn: jest.fn() }))
jest.mock('backend/logger', () => ({
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Steam: 'Steam' }
}))
jest.mock('backend/shortcuts/nonesteamgame/steamProcess', () => ({
  isSteamRunning: jest.fn()
}))
jest.mock('../aurelia', () => ({ readSteamValue: jest.fn() }))

import { keepSteamFor } from '../host_steam'

let quit: () => void
let runningApp: string

const end = (appName: string) =>
  backendEvents.emit('gameStatusUpdate', { appName, status: 'done' })

function start(appName: string, isOpen: boolean) {
  jest.mocked(isSteamRunning).mockReturnValue(isOpen)
  keepSteamFor(appName)
  quit ??= jest.mocked(app.on).mock.calls[0][1] as () => void
  jest.mocked(isSteamRunning).mockReturnValue(true)
}

describe('closing Steam after a game', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    runningApp = '0x0'
    jest
      .mocked(readSteamValue)
      .mockImplementation((name) =>
        name === 'SteamPath' ? '/steam' : runningApp
      )
    const child = { on: () => child, unref: jest.fn() }
    jest.mocked(spawn).mockReturnValue(child as never)
  })
  afterEach(() => jest.useRealTimers())

  it('leaves Steam open if it was open before', () => {
    start('10', true)
    end('10')
    jest.advanceTimersByTime(60_000)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('closes it some time after the last game', () => {
    start('10', false)
    start('20', true)
    end('10')
    jest.advanceTimersByTime(60_000)
    end('20')
    expect(spawn).not.toHaveBeenCalled()
    jest.advanceTimersByTime(15_000)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(jest.mocked(spawn).mock.calls[0].slice(0, 2)).toEqual([
      '/steam/steam.exe',
      ['-shutdown']
    ])
  })

  it('waits while Steam still knows of a running game', () => {
    start('10', false)
    end('10')
    runningApp = '0xa'
    jest.advanceTimersByTime(60_000)
    expect(spawn).not.toHaveBeenCalled()
    runningApp = '0x0'
    jest.advanceTimersByTime(15_000)
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('stays open for a game started meanwhile', () => {
    start('10', false)
    end('10')
    start('20', true)
    jest.advanceTimersByTime(60_000)
    expect(spawn).not.toHaveBeenCalled()
    end('20')
    quit()
    expect(spawn).toHaveBeenCalledTimes(1)
  })
})
