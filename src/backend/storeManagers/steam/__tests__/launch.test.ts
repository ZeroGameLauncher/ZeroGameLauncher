/** What happens around a Steam game, in its order */
const mockEnvironment = { isWindows: true, isLinux: false, isMac: false }
let mockConfig: Record<string, unknown>
const mockSteps: string[] = []
const mockAurelia = jest.fn()

jest.mock('backend/logger')
jest.mock('backend/dialog')
jest.mock('backend/constants/environment', () => mockEnvironment)
jest.mock('backend/config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => mockConfig }) }
}))
jest.mock('backend/online_monitor', () => ({
  isOnline: jest.fn(),
  onConnectivityChange: () => undefined
}))
jest.mock('backend/launcher', () => ({
  prepareLaunch: jest.fn(),
  setupWrappers: () => [],
  setupProtonSettingsEnvVars: () => ({}),
  launchCleanup: () => mockSteps.push('cleanup')
}))
jest.mock('backend/running_game', () => ({
  getGamePrograms: jest.fn(),
  waitForGame: async () => Promise.resolve(mockSteps.push('game over'))
}))
jest.mock('../host_steam', () => ({
  steamProgram: () => 'steam.exe',
  openSteamFor: jest.fn(),
  playInSteam: jest.fn()
}))
jest.mock('../offline_presence', () => ({
  enterOfflinePresence: async () => Promise.resolve(mockSteps.push('hidden')),
  leaveOfflinePresence: async () => Promise.resolve(mockSteps.push('shown'))
}))
jest.mock('../launch_options', () => ({
  ...jest.requireActual<object>('../launch_options'),
  detectSteamDrm: jest.fn()
}))
jest.mock('../linux_runtime', () => ({ steamLinuxRuntimeOf: jest.fn() }))
jest.mock('../aurelia', () => ({
  ...jest.requireActual<object>('../aurelia'),
  holdAurelia: () => () => mockSteps.push('release'),
  keepAurelia: async (job: () => Promise<unknown>) => job(),
  steamCloudPathArgs: () => [],
  disableAureliaCloudSync: async () => Promise.resolve('off'),
  runAurelia: async (args: string[]) => {
    const command = args.join(' ')
    if (/^(cloud|enable|disable|config)/.test(command)) mockSteps.push(command)
    return mockAurelia(command) as unknown
  }
}))
jest.mock('../../storeManagerCommon/games', () => ({
  ...jest.requireActual<object>('../../storeManagerCommon/games'),
  getAppSettings: jest.fn()
}))

import { dialog } from 'electron'
import type { ExecResult, GameInfo, LaunchOption } from 'common/types'
import type LogWriter from 'backend/logger/log_writer'
import { backendEvents } from 'backend/backend_events'
import { logError } from 'backend/logger'
import { showDialogBoxModalAuto } from 'backend/dialog'
import { prepareLaunch } from 'backend/launcher'
import { isOnline } from 'backend/online_monitor'
import { getGamePrograms } from 'backend/running_game'
import {
  callAbortController,
  deleteAbortController
} from 'backend/utils/aborthandler'
import { libraryManagerMap } from '../..'
import { getAppSettings } from '../../storeManagerCommon/games'
import { configStore } from '../electronStores'
import { openSteamFor, playInSteam } from '../host_steam'
import { steamLinuxRuntimeOf } from '../linux_runtime'
import { detectSteamDrm } from '../launch_options'
import SteamGame from '../games'

const steam = libraryManagerMap['steam']
const game = new SteamGame('10')
const logWriter = {
  logInfo: async () => Promise.resolve(),
  logWarning: jest.fn(async () => Promise.resolve()),
  logError: jest.fn(async () => Promise.resolve())
} as unknown as LogWriter

let info: Partial<GameInfo>
let result: Partial<ExecResult>
let sync: object
let targets: object[]
const option = (id: string): LaunchOption => ({
  type: 'basic',
  name: id,
  parameters: '',
  steamLaunchId: id
})
const launch = async (chosen?: LaunchOption) => {
  mockSteps.length = 0
  return game.launch(logWriter, chosen)
}
/** Without the settings Aurelia is given before each start */
const steps = () => mockSteps.filter((step) => !/^(config|release)/.test(step))
const failure = () =>
  jest.mocked(showDialogBoxModalAuto).mock.calls.map(([{ message }]) => message)

const DOWN = 'cloud sync 10 --down'
const UP = 'cloud sync 10 --up'
const PLAY = 'play 10 --json'

beforeEach(() => {
  configStore.clear()
  Object.assign(mockEnvironment, { isWindows: true, isLinux: false })
  mockConfig = {}
  info = {
    app_name: '10',
    title: 'Game',
    is_installed: true,
    install: { platform: 'windows', install_path: '/game' }
  }
  result = { stdout: '{"status":"exited"}' }
  sync = { status: 'ok' }
  targets = []
  jest.spyOn(steam, 'getGameInfo').mockImplementation(() => info as GameInfo)
  jest.spyOn(steam, 'refresh').mockResolvedValue(null)
  jest.spyOn(steam, 'getLaunchOptions').mockResolvedValue([])
  jest.spyOn(steam, 'runRunnerCommand').mockImplementation(async (parts) => {
    mockSteps.push(parts.join(' '))
    return Promise.resolve({ stdout: '', stderr: '', ...result })
  })
  jest
    .mocked(detectSteamDrm)
    .mockResolvedValue({ steamDrm: true, steamworks: false } as never)
  jest.mocked(getAppSettings).mockResolvedValue({} as never)
  jest.mocked(prepareLaunch).mockResolvedValue({ success: true })
  jest.mocked(isOnline).mockReturnValue(true)
  jest.mocked(getGamePrograms).mockResolvedValue({ folder: '/game' })
  jest.mocked(openSteamFor).mockImplementation(async () => {
    mockSteps.push('open Steam')
    return Promise.resolve(true)
  })
  jest.mocked(playInSteam).mockImplementation((id, args) => {
    mockSteps.push(['Steam plays', id, ...args].join(' '))
    return true
  })
  mockAurelia.mockImplementation(async (command: string) =>
    Promise.resolve(
      command.startsWith('cloud')
        ? sync
        : command.startsWith('launch-targets')
          ? { targets }
          : {}
    )
  )
  dialog.showMessageBox = jest.fn().mockResolvedValue({ response: 2 })
})
afterEach(() => deleteAbortController('10'))

describe('without Steam', () => {
  it('syncs the saves before and after the game', async () => {
    expect(await launch()).toBe(true)
    expect(steps()).toEqual([DOWN, PLAY, 'cleanup', UP])
    expect(steam.refresh).toHaveBeenCalled()
    expect(openSteamFor).not.toHaveBeenCalled()
  })

  it('uploads first what an untracked game left the last time', async () => {
    jest.mocked(getGamePrograms).mockResolvedValue(undefined)
    await launch()
    expect(steps()).toEqual([UP, DOWN, PLAY, 'cleanup'])
  })

  it.each([
    ['offline', () => jest.mocked(isOnline).mockReturnValue(false)],
    [
      'turned off',
      () =>
        jest
          .mocked(getAppSettings)
          .mockResolvedValue({ autoSyncSaves: false } as never)
    ]
  ])('syncs nothing if that is %s', async (_name, change) => {
    change()
    expect(await launch()).toBe(true)
    expect(steps()).toEqual([PLAY, 'cleanup'])
  })

  it('plays although a sync failed, and says so once', async () => {
    sync = { status: 'failed', failed: [{ filename: 'a', error: 'x' }] }
    expect(await launch()).toBe(true)
    expect(steps()).toEqual([DOWN, PLAY, 'cleanup', UP])
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1)
    // Only before the game, the last one is only written down
    jest.mocked(dialog.showMessageBox).mockClear()
    result = { error: 'spawn ENOENT' }
    await launch()
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1)
  })

  it('plays although a sync could not run', async () => {
    mockAurelia.mockImplementation(async (command: string) =>
      command.startsWith('cloud')
        ? Promise.reject(new Error('no answer'))
        : Promise.resolve({})
    )
    expect(await launch()).toBe(true)
    expect(steps()).toEqual([DOWN, PLAY, 'cleanup', UP])
    expect(game.getCloudSyncStatus()).toMatchObject({
      state: 'failed',
      message: 'Error: no answer'
    })
  })

  it('shows that the game runs before it starts', async () => {
    const onStatus = jest.fn(() => mockSteps.push('status'))
    backendEvents.on('gameStatusUpdate', onStatus)
    await launch()
    backendEvents.off('gameStatusUpdate', onStatus)
    expect(onStatus).toHaveBeenCalledWith(
      expect.objectContaining({ appName: '10', status: 'playing' })
    )
    expect(mockSteps.indexOf('status')).toBeLessThan(mockSteps.indexOf(PLAY))
  })

  it.each([
    [0, [DOWN, `${DOWN} --resolve cloud`, PLAY]],
    [1, [DOWN, `${DOWN} --resolve local`, PLAY]],
    [2, [DOWN, PLAY]]
  ])('asks which save to keep: answer %s', async (response, expected) => {
    sync = { status: 'conflicts', conflicts: [{ filename: 'a' }] }
    jest
      .mocked(dialog.showMessageBox)
      .mockResolvedValue({ response, checkboxChecked: false })
    await launch()
    expect(steps().slice(0, expected.length)).toEqual(expected)
  })
})

describe('with Steam', () => {
  beforeEach(() => {
    mockConfig = { startSteam: true }
  })

  it('leaves the saves to Steam, which starts the game', async () => {
    jest
      .mocked(getAppSettings)
      .mockResolvedValue({ launcherArgs: '-a "b c"' } as never)
    expect(await launch()).toBe(true)
    expect(steps()).toEqual([
      'open Steam',
      'Steam plays 10 -a b c',
      'game over',
      'cleanup'
    ])
  })

  it('lets Aurelia go while Steam plays, and tracks with its signal', async () => {
    const programs = { folder: '/game' }
    jest.mocked(getGamePrograms).mockResolvedValue(programs)
    await launch()
    const order = mockSteps.filter((step) => /release|Steam plays/.test(step))
    expect(order.slice(0, 2)).toEqual(['release', 'Steam plays 10'])
    expect(programs).toEqual({
      folder: '/game',
      steam: { program: 'steam.exe', id: '10' }
    })
    // Nothing is left to stop
    callAbortController('10')
    expect(jest.mocked(logError).mock.lastCall![0]).toContain('10')
  })

  it('is not used for a game which does not need it', async () => {
    jest
      .mocked(detectSteamDrm)
      .mockResolvedValue({ steamDrm: false, steamworks: false } as never)
    await launch()
    expect(steps()).toEqual([DOWN, PLAY, 'cleanup', UP])
  })

  it('starts another option of the game through Aurelia', async () => {
    jest
      .spyOn(steam, 'getLaunchOptions')
      .mockResolvedValue([option('0'), option('1')])
    await launch(option('1'))
    expect(steps()).toEqual([
      'open Steam',
      `${PLAY} --launch-option 1`,
      'cleanup'
    ])
    await launch(option('0'))
    expect(steps()).toContain('Steam plays 10')
  })

  it('does not wait for an untracked game', async () => {
    jest.mocked(getGamePrograms).mockResolvedValue(undefined)
    expect(await launch()).toBe(true)
    expect(steps()).not.toContain('game over')
  })

  it('tells when Steam does not get ready', async () => {
    jest.mocked(openSteamFor).mockResolvedValue(false)
    expect(await launch()).toBe(false)
    expect(failure()).toHaveLength(1)
    expect(steps()).toEqual(['cleanup'])
  })

  it('says nothing if it was stopped meanwhile', async () => {
    jest.mocked(openSteamFor).mockImplementation(async () => {
      callAbortController('10')
      return Promise.resolve(false)
    })
    expect(await launch()).toBe(false)
    expect(failure()).toEqual([])
    expect(steps()).toEqual(['cleanup'])
  })

  it('fails if Steam is gone', async () => {
    jest.mocked(playInSteam).mockReturnValue(false)
    expect(await launch()).toBe(false)
    expect(steps()).toEqual(['open Steam', 'cleanup'])
  })
})

describe('the end', () => {
  it.each<[string, Partial<ExecResult>, string]>([
    [
      'the reason of Aurelia',
      { stdout: '{"error":"no licence","type":"drm","hint":"Buy it"}' },
      'no licence\n\nBuy it'
    ],
    ['a missing helper', { error: 'spawn ENOENT' }, 'spawn ENOENT']
  ])('is a failure with %s', async (_name, failed, message) => {
    result = failed
    expect(await launch()).toBe(false)
    expect(failure()).toEqual([message])
    // Nothing was played
    expect(steps()).toEqual([DOWN, PLAY, 'cleanup'])
  })

  it.each<[string, Partial<ExecResult>]>([
    ['was stopped', { error: 'Process terminated with signal SIGTERM' }],
    ['gave no answer', { exitCode: 1 }]
  ])('is none if the game %s', async (_name, ended) => {
    result = ended
    expect(await launch()).toBe(true)
    expect(failure()).toEqual([])
    expect(steps()).toContain(UP)
  })
})

it('hides the player only as long as the game runs', async () => {
  jest.mocked(getAppSettings).mockResolvedValue({ offlineMode: true } as never)
  await launch()
  expect(steps()).toEqual([DOWN, 'hidden', PLAY, 'cleanup', 'shown', UP])
  result = { error: 'spawn ENOENT' }
  await launch()
  expect(steps()).toEqual([DOWN, 'hidden', PLAY, 'cleanup', 'shown'])
  // Steam decides itself who sees what
  mockConfig = { startSteam: true }
  await launch()
  expect(steps()).not.toContain('hidden')
})

it('starts nothing that is not installed or not ready', async () => {
  jest
    .mocked(prepareLaunch)
    .mockResolvedValue({ success: false, failureReason: 'no GameMode' })
  expect(await launch()).toBe(false)
  expect(failure()).toEqual(['no GameMode'])
  info.is_installed = false
  expect(await launch()).toBe(false)
  expect(steps()).toEqual([])
})

it('ignores an option which the game does not have', async () => {
  jest
    .spyOn(steam, 'getLaunchOptions')
    .mockResolvedValue([option('0'), option('1')])
  await launch(option('7'))
  expect(steps()).toContain(PLAY)
  jest.spyOn(steam, 'getLaunchOptions').mockResolvedValue([option('0')])
  await launch(option('0'))
  expect(steps()).toContain(PLAY)
})

it('gives Aurelia the options of the game', async () => {
  jest.mocked(getAppSettings).mockResolvedValue({
    launcherArgs: '-windowed',
    enviromentOptions: [{ key: 'A', value: '"b"' }]
  } as never)
  await launch()
  const [line] = mockSteps.filter((step) => step.includes('--launch-options'))
  expect(line).toMatch(/^config game 10 --launch-options .*-windowed/)
  jest.mocked(getAppSettings).mockResolvedValue({} as never)
  await launch()
  expect(mockSteps).toContain('config game 10 --no-launch-options')
})

describe('DLC changes', () => {
  const change = (appId: string, enable: boolean) => ({ appId, enable })

  it('are applied once before the start', async () => {
    configStore.set('pendingDlc', [change('1', true), change('2', false)])
    await launch()
    expect(steps().slice(0, 3)).toEqual([
      'disable 2 --restart-steam',
      'enable 1 --restart-steam',
      DOWN
    ])
    await launch()
    expect(steps()[0]).toBe(DOWN)
  })

  it('are given up after three failures', async () => {
    configStore.set('pendingDlc', [change('1', true)])
    mockAurelia.mockImplementation(async (command: string) =>
      command.startsWith('enable')
        ? Promise.reject(new Error('busy'))
        : Promise.resolve({ status: 'ok' })
    )
    for (const isLast of [false, false, true]) {
      expect(await launch()).toBe(true)
      expect(steps()).toContain('enable 1 --restart-steam')
      expect(failure()).toHaveLength(isLast ? 1 : 0)
    }
    await launch()
    expect(steps()[0]).toBe(DOWN)
  })
})

describe('on Linux', () => {
  const target = (id: string, platform: string, more = {}) => ({
    id,
    platform,
    steam_mode: 'none',
    flags: ['--platform', platform],
    available: true,
    missing: null,
    default: false,
    ...more
  })
  const proton = { type: 'proton', bin: '/proton/proton', name: 'P' }

  beforeEach(() => {
    Object.assign(mockEnvironment, { isWindows: false, isLinux: true })
    jest.mocked(getGamePrograms).mockResolvedValue(undefined)
    jest
      .mocked(getAppSettings)
      .mockResolvedValue({ wineVersion: proton } as never)
    targets = [
      target('linux', 'linux', { default: true }),
      target('windows', 'windows')
    ]
  })
  const played = () => mockSteps.find((step) => step.startsWith('play'))

  it('takes the default, with Proton only for Windows', async () => {
    await launch()
    expect(played()).toBe('play 10 --json --platform linux')
    expect(steps().at(-1)).toBe(UP)
    configStore.set('steamLaunchTarget', { '10': 'windows' })
    await launch()
    // The chosen platform is told to Aurelia, a flag would change that
    expect(mockSteps).toContain('config game 10 --platform windows --json')
    expect(played()).toBe('play 10 --json --proton /proton')
  })

  it('takes the default if the chosen one is gone', async () => {
    configStore.set('steamLaunchTarget', { '10': 'gone' })
    await launch()
    expect(mockSteps).toContain('config game 10 --no-platform --json')
    expect(played()).toBe('play 10 --json --platform linux')
  })

  it('starts also if the versions can not be listed', async () => {
    mockAurelia.mockImplementation(async (command: string) =>
      command.startsWith('launch-targets')
        ? Promise.reject(new Error('unknown command'))
        : Promise.resolve({ status: 'ok' })
    )
    expect(await launch()).toBe(true)
    expect(played()).toBe('play 10 --json --proton /proton')
    info.is_linux_native = true
    await launch()
    expect(played()).toBe('play 10 --json')
  })

  it('uses the chosen prefix and runtime', async () => {
    jest.mocked(getAppSettings).mockResolvedValue({
      wineVersion: proton,
      steamPrefix: '/my/prefix',
      aureliaLinuxRuntime: 'sniper'
    } as never)
    await launch()
    expect(mockSteps.join()).toContain('/my/prefix')
    expect(steamLinuxRuntimeOf).not.toHaveBeenCalled()
    info.install!.platform = 'linux'
    await launch()
    expect(steamLinuxRuntimeOf).toHaveBeenCalledWith('10', 'sniper')
    jest.mocked(steamLinuxRuntimeOf).mockRejectedValue(new Error('missing'))
    expect(await launch()).toBe(true)
  })

  it('never starts Steam', async () => {
    mockConfig = { startSteam: true }
    await launch()
    expect(openSteamFor).not.toHaveBeenCalled()
  })

  it('uses Steam for games of the family', async () => {
    info.isFamilyShare = true
    await launch()
    expect(played()).toBe('play 10 --json --platform linux --steam')
  })
})
