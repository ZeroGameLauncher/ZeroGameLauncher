/** What the interface asks for, answered by the real handlers */
const mockEnvironment = { isWindows: true }
const mockHandlers: Record<string, (...args: unknown[]) => unknown> = {}
const mockGame: Record<string, unknown> = {}
const mockManager: Record<string, unknown> = {}
const mockStatus = jest.fn()
const mockNotify = jest.fn()
const mockDialog = jest.fn()
const mockWriteConfig = jest.fn()
const mockAddToQueue = jest.fn()
const mockOnline = jest.fn()
const mockEpicOffline = jest.fn()
const mockRefreshSavePaths = jest.fn()
const mockRestore = jest.fn()
const mockInput = jest.fn()
const mockTool = jest.fn()
const mockAbort = jest.fn()
const mockSend = jest.fn()

jest.mock('electron', () => ({
  app: {
    on: jest.fn(),
    quit: jest.fn(),
    requestSingleInstanceLock: () => false
  }
}))
jest.mock('backend/ipc', () => {
  const add = (channel: string, handler: (...args: unknown[]) => unknown) =>
    (mockHandlers[channel] = handler)
  return {
    addHandler: add,
    addListener: add,
    addOneTimeListener: jest.fn(),
    sendFrontendMessage: (...args: unknown[]) => {
      mockSend(...args)
    }
  }
})
jest.mock('../constants/environment', () => mockEnvironment)
jest.mock('../constants/portable', () => ({}))
jest.mock('../constants/paths', () => ({}))
jest.mock('../constants/key_value_stores', () => ({}))
jest.mock('../logger', () => ({
  LogPrefix: {},
  RunnerToLogPrefixMap: {},
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  logError: jest.fn()
}))
jest.mock('../config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => ({}) }) }
}))
jest.mock('../dialog', () => ({
  notify: (...args: unknown[]) => {
    mockNotify(...args)
  },
  showDialogBoxModalAuto: (...args: unknown[]) => {
    mockDialog(...args)
  }
}))
jest.mock('../storeManagers', () => {
  const manager = new Proxy(mockManager, {
    get: (target, name) =>
      name === 'getGame' ? () => mockGame : target[name as string]
  })
  return {
    autoUpdate: jest.fn(),
    libraryManagerMap: {
      legendary: manager,
      gog: manager,
      steam: manager,
      ubisoft: manager
    }
  }
})
jest.mock('../utils', () => ({
  getGame: () => mockGame,
  sendGameStatusUpdate: (update: unknown) => {
    mockStatus(update)
  },
  writeConfig: async (...args: unknown[]) =>
    Promise.resolve(mockWriteConfig(...args)),
  isEpicServiceOffline: async () => Promise.resolve(mockEpicOffline())
}))
jest.mock('../online_monitor', () => ({ isOnline: () => mockOnline() }))
jest.mock('../save_sync', () => ({
  refreshSavePathsIfConfigurationChanged: async (...args: unknown[]) =>
    Promise.resolve(mockRefreshSavePaths(...args))
}))
jest.mock('../cloud_saves/backup', () => ({
  restoreSaveBackupById: (args: unknown) => mockRestore(args)
}))
jest.mock('../utils/aborthandler', () => ({
  callAbortController: (id: string) => {
    mockAbort(id)
  }
}))
jest.mock('../main_window', () => ({
  getMainWindow: () => ({
    getBounds: () => ({ width: 1000, height: 600 }),
    webContents: { zoomFactor: 2, sendInputEvent: mockInput, goBack: mockInput }
  })
}))
jest.mock('../tools', () => ({
  Winetricks: { run: async () => Promise.resolve(mockTool('winetricks')) },
  runWineCommandOnGame: async (...args: unknown[]) =>
    Promise.resolve(mockTool(...args))
}))
jest.mock('../downloadmanager/downloadqueue', () => ({
  addToQueue: async (...args: unknown[]) =>
    Promise.resolve(mockAddToQueue(...args))
}))
jest.mock('../game_overrides', () => ({
  attachOverrides: (info: object) => ({ ...info, title: 'Renamed' })
}))
jest.mock('../video_memory', () => ({ limitImageMemory: jest.fn() }))
jest.mock('../browser_data', () => ({}))
jest.mock('../cli_version', () => ({}))
jest.mock('../missing_paths', () => ({}))
jest.mock('../images_cache', () => ({}))
jest.mock('../community_data', () => ({}))
jest.mock('../utils/controller_battery', () => ({}))
jest.mock('../discounts', () => ({}))
jest.mock('../discounts/free_games', () => ({}))
jest.mock('../updater', () => ({}))
jest.mock('../storeManagers/legendary/eos_overlay', () => ({}))
jest.mock('../importExport/ipc_handler', () => ({}))
jest.mock('../game_config', () => ({}))
jest.mock('../storeManagers/legendary/user', () => ({}))
jest.mock('../storeManagers/gog/user', () => ({}))
jest.mock('../storeManagers/gog/presence', () => ({}))
jest.mock('../storeManagers/nile/user', () => ({}))
jest.mock('../storeManagers/itchio/library', () => ({}))
jest.mock('../storeManagers/itchio/user', () => ({}))
jest.mock('../storeManagers/zoom/user', () => ({}))
jest.mock('../storeManagers/humble_bundle/user', () => ({}))
jest.mock('../storeManagers/steam/aurelia', () => ({}))
jest.mock('../storeManagers/steam/user', () => ({}))
jest.mock('../utils/kwin_activate', () => ({}))
jest.mock('../utils/filesystem', () => ({}))
jest.mock('../utils/uninstaller', () => ({}))
jest.mock('../protocol', () => ({}))
jest.mock('../storeManagers/legendary/electronStores', () => ({}))
jest.mock('../launcher', () => ({}))
jest.mock('../active_games', () => ({}))
jest.mock('../tray_icon', () => ({}))
jest.mock('../program_icon', () => ({}))
jest.mock('../window_suspend', () => ({}))
jest.mock('../storeManagers/sideload/presets', () => ({}))
jest.mock('../storeManagers/sideload/store_apps', () => ({}))
jest.mock('../storeManagers/sideload/game_files', () => ({}))
jest.mock('../steamgrid', () => ({}))
jest.mock('../storeManagers/sideload/scan', () => ({}))
jest.mock('../migration', () => ({}))
jest.mock('../progress_bar', () => ({}))
jest.mock('../storeManagers/steam/ipc_handler', () => ({}))
jest.mock('../recent_games', () => ({}))
jest.mock('../wiki_game_info/wiki_game_info', () => ({}))
jest.mock('../shortcuts/nonesteamgame/nonesteamgame', () => ({}))
jest.mock('../shortcuts/shortcuts', () => ({}))
jest.mock('../utils/helperBinaries', () => ({}))
jest.mock('../utils/path', () => ({}))
jest.mock('../utils/systeminfo', () => ({}))
jest.mock('../utils/proton_shortcuts', () => ({}))
jest.mock('../logger/formatter', () => ({}))
jest.mock('../logger/uploader', () => ({}))
jest.mock('../wine/manager', () => ({}))
jest.mock('../wine/runtimes', () => ({}))

jest.spyOn(console, 'log').mockImplementation()
import '../main'

const ask = async (channel: string, ...args: unknown[]) =>
  Promise.resolve(mockHandlers[channel]({}, ...args))
const statuses = () =>
  mockStatus.mock.calls.map(([{ status }]) => status as string)
const args = { appName: 'game', runner: 'gog', path: '/new' }

beforeEach(() => {
  for (const values of [mockGame, mockManager]) {
    for (const key of Object.keys(values)) delete values[key]
  }
  Object.assign(mockGame, {
    getGameInfo: () => ({
      title: 'Game',
      install: { install_path: '/games/Game', platform: 'windows' }
    }),
    getSettings: async () => Promise.resolve({ savesPath: '/saves', own: 1 })
  })
  mockOnline.mockReturnValue(true)
  mockEpicOffline.mockReturnValue(false)
})

describe('a move', () => {
  it.each(['/games/Game', '/games/Game/inside'])(
    'into the game itself (%s) is refused before anything is touched',
    async (path) => {
      mockGame.moveInstall = jest.fn()
      expect(await ask('moveInstall', { ...args, path })).toEqual({})
      expect(mockGame.moveInstall).not.toHaveBeenCalled()
      expect(mockDialog).toHaveBeenCalledTimes(1)
      expect(statuses()).toEqual(['moving', 'done'])
    }
  )

  it.each(['/games', '/games/Game 2', '/games/..Game'])(
    'next to the game (%s) is done, with its warnings',
    async (path) => {
      mockGame.moveInstall = jest
        .fn()
        .mockResolvedValue({ status: 'done', warnings: ['w'] })
      expect(await ask('moveInstall', { ...args, path })).toEqual({
        warnings: ['w']
      })
      expect(mockDialog).not.toHaveBeenCalled()
      expect(statuses()).toEqual(['moving', 'done'])
    }
  )

  it('asks once which copy of a Steam game to keep', async () => {
    const move = { ...args, runner: 'steam' }
    mockGame.moveInstall = async () =>
      Promise.resolve({
        status: 'error',
        error: 'twice',
        kind: 'already_installed'
      })
    expect(await ask('moveInstall', move)).toEqual({ duplicate: true })
    expect(mockDialog).not.toHaveBeenCalled()

    expect(await ask('moveInstall', { ...move, unify: 'keep' })).toEqual({})
    expect(mockDialog).toHaveBeenCalledTimes(1)
  })

  it('which is stopped is no mistake', async () => {
    mockGame.moveInstall = async () => Promise.resolve({ status: 'abort' })
    expect(await ask('moveInstall', args)).toEqual({})
    expect(mockDialog).not.toHaveBeenCalled()
  })

  it('always ends, also when it fails', async () => {
    mockGame.moveInstall = async () => Promise.reject(new Error('disk full'))
    await ask('moveInstall', args)
    expect(statuses()).toEqual(['moving', 'done'])
    expect(mockDialog).toHaveBeenCalledTimes(1)
  })
})

describe('an import', () => {
  const wine = {
    winePrefix: '/prefix',
    wineVersion: { name: 'GE' },
    wineCrossoverBottle: ''
  }

  it('keeps the other settings of the game', async () => {
    mockGame.importGame = jest.fn().mockResolvedValue({})
    await ask('importGame', { ...args, platform: 'windows', ...wine })
    expect(mockGame.importGame).toHaveBeenCalledWith('/new', 'windows')
    expect(mockWriteConfig).toHaveBeenCalledWith('game', {
      savesPath: '/saves',
      own: 1,
      ...wine
    })
    expect(statuses()).toEqual(['importing', 'done'])
  })

  it('writes no settings without Wine', async () => {
    mockGame.importGame = async () => Promise.resolve({})
    await ask('importGame', { ...args, winePrefix: '/prefix' })
    expect(mockWriteConfig).not.toHaveBeenCalled()
  })

  it.each([
    ['fails', { error: 'x' }],
    ['is stopped', { abort: true }]
  ])('changes nothing when it %s', async (_name, result) => {
    mockGame.importGame = async () => Promise.resolve(result)
    await ask('importGame', { ...args, ...wine })
    expect(mockWriteConfig).not.toHaveBeenCalled()
    expect(statuses()).toEqual(['importing', 'done'])
  })

  it('says so when the servers of Epic are away', async () => {
    mockEpicOffline.mockReturnValue(true)
    mockGame.importGame = jest.fn()
    await ask('importGame', { ...args, runner: 'legendary' })
    expect(mockGame.importGame).not.toHaveBeenCalled()
    expect(mockDialog).toHaveBeenCalledTimes(1)
    expect(statuses()).toEqual([])
  })
})

describe('a repair', () => {
  it.each([
    ['done', async () => Promise.resolve({}), ['finished']],
    ['stopped', async () => Promise.resolve({ abort: true }), []],
    ['failed', async () => Promise.resolve({ error: 'x' }), ['error']],
    ['broken', async () => Promise.reject(new Error('x')), ['error']]
  ])('which is %s ends', async (_name, repair, notes) => {
    mockGame.repair = repair
    await ask('repair', 'game', 'gog')
    expect(statuses()).toEqual(['repairing', 'done'])
    expect(
      mockNotify.mock.calls.map(([{ body }]) => (body as string).split('.')[1])
    ).toEqual(notes)
  })

  it('does not begin offline', async () => {
    mockOnline.mockReturnValue(false)
    await ask('repair', 'game', 'gog')
    expect(statuses()).toEqual([])
  })
})

describe('saves', () => {
  it('are not synced offline, which is said', async () => {
    mockGame.syncSaves = jest.fn()
    mockOnline.mockReturnValue(false)
    expect(await ask('syncSaves', args)).toMatchObject({
      state: 'failed',
      reason: 'offline'
    })
    mockOnline.mockReturnValue(true)
    mockEpicOffline.mockReturnValue(true)
    expect(
      await ask('syncSaves', { ...args, runner: 'legendary' })
    ).toMatchObject({ reason: 'offline' })
    expect(mockGame.syncSaves).not.toHaveBeenCalled()
  })

  it('of Epic are in the folder just found', async () => {
    const result = { state: 'done', output: '' }
    mockGame.syncSaves = jest.fn().mockResolvedValue(result)
    const sync = { ...args, arg: '--up' }
    expect(await ask('syncSaves', sync)).toBe(result)
    expect(mockGame.syncSaves).toHaveBeenCalledWith('--up', '/new')
    await ask('syncSaves', { ...sync, runner: 'legendary' })
    expect(mockGame.syncSaves).toHaveBeenLastCalledWith('--up', '/saves')
    expect(mockRefreshSavePaths).toHaveBeenCalledWith('game', 'legendary')
  })

  it.each([
    ['as given', false, [{ location: 'new' }], [{ location: 'given' }]],
    ['as found again', true, [{ location: 'new' }], [{ location: 'new' }]],
    ['as given if none is found', true, [], [{ location: 'given' }]]
  ])('of GOG are %s', async (_name, changed, gogSaves, used) => {
    mockRefreshSavePaths.mockReturnValue(changed)
    mockGame.getSettings = async () => Promise.resolve({ gogSaves })
    mockGame.syncSaves = jest.fn()
    await ask('syncGOGSaves', [{ location: 'given' }], 'game', '--up')
    expect(mockGame.syncSaves).toHaveBeenCalledWith('--up', '', used)
  })

  it('are restored to where the game has them now', async () => {
    await ask('restoreSaveBackup', 'game', 'legendary', 'id')
    expect(mockRestore.mock.lastCall![0]).toEqual({
      appName: 'game',
      title: 'Game',
      backupId: 'id',
      currentLocations: ['/saves']
    })
    mockGame.getSettings = async () =>
      Promise.resolve({ gogSaves: [{ location: 'a' }, { location: '' }] })
    await ask('restoreSaveBackup', 'game', 'gog', 'id')
    expect(mockRestore.mock.lastCall![0].currentLocations).toEqual(['a'])
  })
})

describe('the ways to start a game', () => {
  const other = { name: 'Editor', parameters: '-e', type: 'basic' }
  const names = async (options: object[] | undefined, runner = 'gog') => {
    const before = options?.length ?? 0
    mockManager.getLaunchOptions = async () => Promise.resolve(options)
    const all = (await ask('getLaunchOptions', 'game', runner)) as object[]
    return all.length - before
  }

  it('begin with the normal one, unless it is there', async () => {
    expect(await names([other])).toBe(1)
    expect(await names([{ name: 'Default', parameters: '' }])).toBe(0)
    expect(await names([])).toBe(0)
    expect(await names(undefined)).toBe(0)
  })

  it('are complete for stores which name them all', async () => {
    expect(await names([other], 'steam')).toBe(0)
    expect(await names([other], 'ubisoft')).toBe(0)
  })
})

describe('information', () => {
  it('about a game has the changes of the user', async () => {
    expect(await ask('getGameInfo', 'game', 'gog')).toMatchObject({
      title: 'Renamed'
    })
  })

  it('about an unknown game is nothing', async () => {
    mockManager.hasGame = () => false
    expect(await ask('getGameInfo', 'game', 'legendary')).toBeNull()
    expect(await ask('getExtraInfo', 'game', 'legendary')).toBeNull()
    mockGame.getGameInfo = () => ({})
    expect(await ask('getGameInfo', 'game', 'gog')).toBeNull()
  })

  it('about an install names what went wrong', async () => {
    mockManager.getInstallInfo = async () => Promise.reject(new Error('no'))
    const result = await ask('getInstallInfoResult', 'game', 'gog', 'windows')
    expect(result).toMatchObject({ info: null, error: expect.anything() })
    mockManager.getInstallInfo = async () => Promise.resolve(undefined)
    expect(await ask('getInstallInfoResult', 'game', 'gog', 'windows')).toEqual(
      { info: null }
    )
  })
})

it('stops what is worked on and the game itself', async () => {
  mockGame.stop = jest.fn()
  await ask('kill', 'game', 'gog')
  expect(mockAbort).toHaveBeenCalledWith('game')
  expect(mockGame.stop).toHaveBeenCalledTimes(1)
})

describe('a controller', () => {
  const act = async (action: string, metadata?: object) => {
    await ask('gamepadAction', { action, metadata })
    return mockInput.mock.calls.map(([event]) => event as object)
  }

  it('presses and releases a key', async () => {
    expect(await act('shiftTab')).toEqual([
      { type: 'keyDown', keyCode: 'Tab', modifiers: ['shift'] },
      { type: 'keyUp', keyCode: 'Tab', modifiers: ['shift'] }
    ])
  })

  it('scrolls in the middle, up is up', async () => {
    expect(await act('rightStickUp')).toEqual([
      { type: 'mouseWheel', deltaY: 50, x: 500, y: 300 }
    ])
  })

  it('opens the menu of what is under it in a zoomed window', async () => {
    const [down, up] = await act('rightClick', { x: 10, y: 20.2 })
    expect(down).toMatchObject({ button: 'right', x: 20, y: 40 })
    expect(up).toMatchObject({ type: 'mouseUp', x: 20, y: 40 })
  })
})

describe('a tool', () => {
  const start = { tool: 'winecfg', appName: 'game', runner: 'legendary' }

  it('ends without saying that the game or its update ended', async () => {
    await ask('callTool', start)
    await ask('callTool', { ...start, tool: 'runExe', exe: '/a/b.exe' })
    await ask('callTool', { ...start, tool: 'winetricks' })
    expect(mockTool).toHaveBeenCalledWith('legendary', 'game', {
      commandParts: ['/a/b.exe'],
      startFolder: '/a'
    })
    expect(mockTool).toHaveBeenCalledTimes(3)
    expect(statuses()).toEqual([])
  })

  it('may have installed something for a GOG game', async () => {
    mockManager.checkForOfflineInstallerChanges = jest.fn()
    mockManager.getGameInfo = () => ({ app_name: 'game' })
    await ask('callTool', { ...start, runner: 'gog' })
    expect(mockManager.checkForOfflineInstallerChanges).toHaveBeenCalled()
    expect(mockSend).toHaveBeenCalledWith('pushGameToLibrary', {
      app_name: 'game'
    })
  })
})

describe('the queue', () => {
  it('gets a game of Epic with its DLCs', async () => {
    const game = { appName: 'game', runner: 'legendary', installDlcs: ['d'] }
    await ask('install', game)
    expect(mockAddToQueue.mock.calls).toMatchObject([
      [{ type: 'install', params: game }, { userStarted: true }],
      [{ type: 'install', params: { ...game, appName: 'd' } }]
    ])
  })

  it('gets an update in the folder of the game', async () => {
    const gameInfo = { install: { install_path: '/g', platform: 'windows' } }
    await ask('updateGame', { ...args, gameInfo })
    expect(mockAddToQueue.mock.lastCall![0]).toMatchObject({
      type: 'update',
      params: { path: '/g', platformToInstall: 'windows' }
    })
  })
})
