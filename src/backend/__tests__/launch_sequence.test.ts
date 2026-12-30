/** Everything around a game, in the order in which it happens */
const mockEnvironment = {
  isWindows: false,
  isLinux: true,
  isMac: false,
  isCLINoGui: false
}
let mockConfig: Record<string, unknown>
let mockGames: Record<string, unknown>
const mockSteps: string[] = []
const mockReleaseForGame = jest.fn()

jest.mock('../logger')
jest.mock('../constants/environment', () => mockEnvironment)
jest.mock('../config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => mockConfig }) }
}))
jest.mock('../tools', () => ({}))
jest.mock('../storeManagers/gog/setup', () => ({}))
jest.mock('../storeManagers/nile/setup', () => ({}))
jest.mock('../storeManagers/legendary/setup', () => ({}))
jest.mock('../storeManagers/legendary/eos_overlay', () => ({}))
jest.mock('../storeManagers/gog/presence', () => ({
  __esModule: true,
  default: {
    setCurrentGame: (name: string) => mockSteps.push(`gog shows "${name}"`),
    setPresence: async () => Promise.resolve()
  }
}))
jest.mock('../online_monitor', () => ({ isOnline: jest.fn() }))
jest.mock('../dialog', () => ({}))
jest.mock('../discord', () => ({}))
jest.mock('../recent_games', () => ({
  addRecentGame: () => mockSteps.push('recent')
}))
jest.mock('../wine/runtimes', () => ({}))
jest.mock('../window_suspend', () => ({
  releaseForGame: async (options: object) => {
    mockSteps.push('window away')
    mockReleaseForGame(options)
    return Promise.resolve(() => mockSteps.push('window back'))
  }
}))
jest.mock('../running_game', () => ({ getGamePrograms: jest.fn() }))
jest.mock('../save_sync', () => ({
  refreshSavePathsIfConfigurationChanged: jest.fn()
}))
jest.mock('../utils', () => ({
  askForceUninstall: async () => Promise.resolve(mockSteps.push('ask')),
  checkWineBeforeLaunch: jest.fn(),
  sendGameStatusUpdate: ({ status }: { status: string }) =>
    mockSteps.push(status)
}))
jest.mock('backend/storeManagers', () => ({
  get libraryManagerMap() {
    return mockGames
  }
}))

import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { app, powerSaveBlocker } from 'electron'
import { createGameLogWriter } from '../logger'
import { tsStore } from '../constants/key_value_stores'
import { isOnline } from '../online_monitor'
import { getGamePrograms } from '../running_game'
import { refreshSavePathsIfConfigurationChanged } from '../save_sync'
import { checkWineBeforeLaunch } from '../utils'
import { launchEventCallback } from '../launcher'

let folder: string
let info: Record<string, unknown>
let settings: Record<string, unknown>

const game = {
  getGameInfo: () => info,
  getSettings: async () => Promise.resolve(settings),
  isNative: jest.fn(),
  launch: jest.fn(),
  syncSaves: jest.fn(),
  updateGOGPlaytime: async () => Promise.resolve(mockSteps.push('playtime')),
  updateEpicPlaytime: async () => Promise.resolve(mockSteps.push('playtime'))
}
const play = async (runner = 'gog', more: object = {}) => {
  mockSteps.length = 0
  return launchEventCallback({ appName: 'game', runner, ...more } as never)
}
const script = (name: string, content: string) => {
  const path = join(folder, name)
  writeFileSync(path, `#!/bin/sh\n${content}\n`)
  chmodSync(path, 0o755)
  return path
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'zero-launch-'))
  tsStore.clear()
  Object.assign(mockEnvironment, { isWindows: false, isCLINoGui: false })
  mockConfig = {
    launchDelay: 0,
    minimizeOnLaunch: false,
    minimizeToTray: false
  }
  info = {
    app_name: 'game',
    title: 'Game',
    runner: 'gog',
    install: { install_path: folder }
  }
  settings = {
    autoSyncSaves: true,
    savesPath: '/saves',
    gogSaves: [{ name: 'a', location: '/a' }],
    wineVersion: { name: 'Wine' }
  }
  mockGames = Object.fromEntries(
    ['gog', 'legendary', 'steam', 'sideload'].map((runner) => [
      runner,
      { getGame: () => game }
    ])
  )
  jest.mocked(isOnline).mockReturnValue(true)
  jest.mocked(getGamePrograms).mockResolvedValue({ folder })
  jest.mocked(checkWineBeforeLaunch).mockResolvedValue(true)
  jest.mocked(createGameLogWriter).mockResolvedValue({
    logWarning: async () => Promise.resolve(),
    logError: async () => Promise.resolve(),
    writeString: async () => Promise.resolve(),
    close: async () => Promise.resolve(mockSteps.push('log closed'))
  } as never)
  game.isNative.mockReturnValue(true)
  game.syncSaves.mockImplementation(async (arg: string) => {
    mockSteps.push(arg)
    return Promise.resolve({ state: 'ok' })
  })
  game.launch.mockImplementation(async () =>
    Promise.resolve(!!mockSteps.push('game'))
  )
  powerSaveBlocker.start = () => mockSteps.push('awake')
  powerSaveBlocker.stop = () => !!mockSteps.push('may sleep')
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const AROUND = {
  before: [
    'syncing-saves',
    '--skip-upload',
    'launching',
    'awake',
    'window away',
    'launching'
  ],
  after: ['window back', 'recent', 'log closed']
}

it('does everything in order', async () => {
  settings['beforeLaunchScriptPath'] = script('a', 'exit 0')
  expect(await play()).toEqual({ status: 'done', error: undefined })
  expect(mockSteps).toEqual([
    ...AROUND.before,
    'game',
    'gog shows "game"',
    ...AROUND.after,
    'gog shows ""',
    'may sleep',
    'playtime',
    'done',
    'syncing-saves',
    '--skip-download',
    'done'
  ])
  expect(game.syncSaves).toHaveBeenCalledWith(
    '--skip-upload',
    '/saves',
    settings['gogSaves']
  )
})

it.each<[string, () => unknown, string | undefined]>([
  ['does not start', async () => Promise.resolve(false), undefined],
  ['throws', async () => Promise.reject(new Error('broken')), 'broken']
])('ends all of it if the game %s', async (_name, launch, error) => {
  game.launch.mockImplementation(launch)
  expect(await play()).toEqual({ status: 'error', error })
  expect(mockSteps).toEqual(
    expect.arrayContaining(['window back', 'log closed', 'may sleep'])
  )
  expect(mockSteps.at(-1)).toBe('done')
})

it('starts no game after a script which is missing', async () => {
  settings['beforeLaunchScriptPath'] = join(folder, 'missing')
  const result = await play()
  expect(result.status).toBe('error')
  expect(result.error).toMatch(/ENOENT/)
  expect(game.launch).not.toHaveBeenCalled()
  expect(mockSteps).toContain('window back')
})

it('runs the scripts before and after the game', async () => {
  const log = join(folder, 'log')
  const line = `echo "$HEROIC_GAME_SCRIPT_STAGE $HEROIC_GAME_TITLE $(pwd)" >> '${log}'`
  settings['beforeLaunchScriptPath'] = script('a', line)
  settings['afterLaunchScriptPath'] = script('b', line)
  game.launch.mockImplementation(async () => {
    writeFileSync(log, 'game\n', { flag: 'a' })
    return Promise.resolve(true)
  })
  await play()
  expect(readFileSync(log, 'utf-8').replaceAll(folder, '$')).toBe(
    'before Game $\ngame\nafter Game $\n'
  )
})

it.each<[string, string, () => void]>([
  ['is off', 'gog', () => (settings['autoSyncSaves'] = false)],
  [
    'has no connection',
    'gog',
    () => jest.mocked(isOnline).mockReturnValue(false)
  ],
  ['is done by Steam', 'steam', () => undefined]
])('syncs no saves if that %s', async (_name, runner, change) => {
  change()
  expect((await play(runner)).status).toBe('done')
  expect(game.syncSaves).not.toHaveBeenCalled()
  expect(mockSteps).not.toContain('syncing-saves')
})

it('plays although the saves can not be synced', async () => {
  game.syncSaves.mockRejectedValue(new Error('offline'))
  expect((await play()).status).toBe('done')
  expect(mockSteps).toContain('game')
  // Tried again after the game
  expect(game.syncSaves).toHaveBeenCalledTimes(2)
})

it('syncs with the folders which were found anew', async () => {
  jest
    .mocked(refreshSavePathsIfConfigurationChanged)
    .mockImplementationOnce(async () => {
      settings = { ...settings, savesPath: '/new', gogSaves: undefined }
      return Promise.resolve(true)
    })
  await play()
  expect(game.syncSaves).toHaveBeenCalledWith('--skip-upload', '/new', [])
})

describe('a game on Windows which nothing tracks', () => {
  beforeEach(() => {
    mockEnvironment.isWindows = true
    jest.mocked(getGamePrograms).mockResolvedValue(undefined)
  })

  it('uploads the saves of the last time first', async () => {
    mockConfig['blackScreen'] = true
    await play()
    expect(mockSteps.filter((step) => step.startsWith('--'))).toEqual([
      '--skip-download',
      '--skip-upload'
    ])
    // It may still run, so the window stays away and no time counts
    expect(mockSteps).not.toContain('window back')
    expect(mockSteps).not.toContain('playtime')
    expect(tsStore.get('game.totalPlayed', -1)).toBe(-1)
    expect(mockReleaseForGame).toHaveBeenCalledWith({
      toTray: false,
      isBlack: false
    })
  })

  it('brings the window back if it did not start', async () => {
    game.launch.mockResolvedValue(false)
    await play()
    expect(mockSteps).toContain('window back')
  })
})

it('asks about a game whose folder is gone', async () => {
  rmSync(folder, { recursive: true })
  expect(await play()).toEqual({ status: 'abort' })
  expect(mockSteps).toEqual(['ask', 'done'])
})

it('stops if there is no Wine for it', async () => {
  game.isNative.mockReturnValue(false)
  jest.mocked(checkWineBeforeLaunch).mockResolvedValue(false)
  expect(await play()).toEqual({ status: 'error' })
  expect(mockSteps.slice(-3)).toEqual(['launching', 'done', 'log closed'])
  expect(mockSteps).not.toContain('awake')
})

it('leaves the window alone for a game in the browser', async () => {
  info['browserUrl'] = 'https://example.com'
  mockConfig['launchDelay'] = 100
  await play('sideload')
  expect(mockSteps).not.toContain('window away')
})

it.each([
  [{ minimizeOnLaunch: true }, true],
  [{ minimizeToTray: true }, true],
  [{ minimizeToTray: true, noTrayIcon: true }, false],
  [{}, false]
])('with %s the window goes to the tray: %s', async (config, toTray) => {
  Object.assign(mockConfig, config, { blackScreen: true })
  await play()
  expect(mockReleaseForGame).toHaveBeenCalledWith({ toTray, isBlack: true })
})

it.each([
  [0.2, undefined, true],
  [0.2, -1, true],
  [0, 0.2, true],
  [0.2, 0, false]
])(
  'waits with %s s for all games and %s for it: %s',
  async (all, own, waits) => {
    mockConfig['launchDelay'] = all
    settings['launchDelay'] = own
    let away = 0
    let started = 0
    mockReleaseForGame.mockImplementation(() => (away = performance.now()))
    game.launch.mockImplementation(async () => {
      started = performance.now()
      return Promise.resolve(true)
    })
    await play()
    expect(started - away > 190).toBe(waits)
  }
)

it('counts the time of all sessions', async () => {
  const now = jest.spyOn(Date.prototype, 'getTime')
  tsStore.set('game.totalPlayed', 10)
  let time = 0
  // Asked twice: at the end and at the start, 5 minutes apart
  now.mockImplementation(() => (time++ % 2 ? 0 : 5 * 60_000))
  await play()
  now.mockRestore()
  expect(tsStore.get('game.totalPlayed', 0)).toBe(15)
  expect(tsStore.get('game.lastPlayed', '')).not.toBe('')
})

it('remembers when it was played first', async () => {
  await play()
  const first = tsStore.get('game.firstPlayed', '')
  expect(first).not.toBe('')
  await play()
  expect(tsStore.get('game.firstPlayed', '')).toBe(first)
})

it.each([
  ['legendary', false, true],
  ['gog', true, false],
  ['sideload', false, false]
])('tells %s the time, turned off %s: %s', async (runner, isOff, isTold) => {
  mockConfig['disablePlaytimeSync'] = isOff
  await play(runner)
  expect(mockSteps.includes('playtime')).toBe(isTold)
})

it('starts what was chosen the last time', async () => {
  const last = { name: 'Settings', parameters: '-s' }
  settings['lastUsedLaunchOption'] = last
  await play('gog', { args: ['-x'], skipVersionCheck: true })
  expect(game.launch).toHaveBeenLastCalledWith(
    expect.anything(),
    last,
    ['-x'],
    true
  )
  const other = { name: 'Other', parameters: '-o' }
  await play('gog', { launchArguments: other })
  expect(game.launch.mock.lastCall![1]).toBe(other)
})

it('ends Zero after a game which was started without interface', async () => {
  app.exit = jest.fn()
  await play()
  expect(app.exit).not.toHaveBeenCalled()
  mockEnvironment.isCLINoGui = true
  await play()
  expect(app.exit).toHaveBeenCalledTimes(1)
})
