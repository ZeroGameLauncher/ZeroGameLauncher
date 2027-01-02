/**
 * Runs the code of the stores against small programs which act like legendary,
 * nile and gogdl: installs, updates, repairs and removals, how they fail, and
 * what is known about the game afterwards.
 */
jest.mock('backend/config')
jest.mock('backend/game_config')
jest.mock('backend/logger')
jest.mock('backend/ipc')
jest.mock('backend/dialog')
jest.mock('backend/shortcuts/shortcuts')
jest.mock('backend/shortcuts/nonesteamgame/nonesteamgame')
jest.mock('backend/online_monitor')
jest.mock('backend/constants/paths', () => {
  const root = jest
    .requireActual<typeof import('fs')>('fs')
    .mkdtempSync(`${process.env.TMPDIR ?? '/tmp'}/zero-stores-`)
  return {
    ...jest.requireActual<object>('backend/constants/paths'),
    appFolder: root,
    storesPath: `${root}/stores`
  }
})
jest.mock('backend/constants/environment', () => ({
  ...jest.requireActual<object>('backend/constants/environment'),
  isWindows: false,
  isMac: false,
  isLinux: true
}))

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'fs'
import { dirname, join } from 'path'
import { GlobalConfig } from 'backend/config'
import { getGameSettings } from 'backend/game_config'
import { appFolder } from 'backend/constants/paths'
import { getRunnerLogWriter, createGameLogWriter } from 'backend/logger'
import * as utils from 'backend/utils'
import { getFileSize } from 'backend/utils'
import { callAbortController } from 'backend/utils/aborthandler'
import { sendFrontendMessage } from 'backend/ipc'
import { isOnline } from 'backend/online_monitor'
import * as common from '../storeManagerCommon/games'
import { addShortcuts, removeShortcuts } from 'backend/shortcuts/shortcuts'
import { libraryManagerMap } from '..'
import { installStore } from '../legendary/electronStores'
import { LegendaryUser } from '../legendary/user'
import {
  epicRedistPath,
  legendaryInstalled,
  legendaryMetadata,
  thirdPartyInstalled
} from '../legendary/constants'
import { nileInstalled, nileLibrary } from '../nile/constants'
import {
  installInfoStore,
  installedGamesStore,
  libraryStore,
  privateBranchesStore,
  syncStore
} from '../gog/electronStores'
import { GOGUser } from '../gog/user'
import { dialog } from 'electron'
import i18next from 'i18next'
import type { AppSettings, GameStatus, InstallArgs } from 'common/types'
import type { InstallResult } from 'common/types/game_manager'

const PROGRAMS = {
  legendary: 'altLegendaryBin',
  nile: 'altNileBin',
  gog: 'altGogdlBin'
} as const
type Store = keyof typeof PROGRAMS

const { setConfigValue } = GlobalConfig as unknown as {
  setConfigValue: (key: keyof AppSettings, value: unknown) => void
}

let folder: string

const writeJson = (file: string, content: unknown) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(content))
}

/** The program of the store, which runs `script` after noting its arguments */
function fakeProgram(store: Store, script: string) {
  const program = join(folder, store)
  writeFileSync(
    program,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> '${folder}/calls'\n${script}\n`,
    { mode: 0o755 }
  )
  setConfigValue(PROGRAMS[store], program)
}

/** What Zero knows about the game */
const isInstalled = (store: Store) => gameOf(store).getGameInfo().is_installed

/** What the refresh after each download does */
function reload(store: Store) {
  if (store === 'nile') libraryManagerMap.nile.loadGamesInAccount()
  if (store === 'legendary') {
    libraryManagerMap.legendary.getGameInfo('game', true)
  }
}

const progress = () =>
  jest
    .mocked(sendFrontendMessage)
    .mock.calls.filter(([channel]) => channel === 'progressUpdate')
    .map(([, payload]) => payload)

const allCalls = () =>
  existsSync(join(folder, 'calls'))
    ? readFileSync(join(folder, 'calls'), 'utf-8').trim().split('\n')
    : []
/** Without the time limit every command of legendary starts with */
const calls = () => allCalls().map((call) => call.replace(/^-A 60 /, ''))

const installedFile = { legendary: legendaryInstalled, nile: nileInstalled }

/** What the store's program writes once the game is there */
const installed = {
  legendary: (version: string) => ({
    game: {
      app_name: 'game',
      title: 'Game',
      install_path: join(folder, 'Game'),
      install_size: 1,
      platform: 'Windows',
      version,
      executable: 'game.exe',
      is_dlc: false
    }
  }),
  nile: (version: string) => [
    { id: 'game', path: join(folder, 'Game'), size: 1, version }
  ]
}

const gogInstall = (version: string) => ({
  appName: 'game',
  platform: 'windows' as const,
  executable: '',
  install_path: join(folder, 'Game'),
  install_size: '1 B',
  is_dlc: false,
  version
})

/** Shell commands which leave the game installed in that version */
function finish(store: Store, version: string) {
  if (store === 'gog') return `mkdir -p '${join(folder, 'Game')}'`
  writeJson(join(folder, `${version}.json`), installed[store](version))
  mkdirSync(dirname(installedFile[store]), { recursive: true })
  return `cp '${folder}/${version}.json' '${installedFile[store]}'`
}

/** The library, with the game installed in version 1 or not installed */
function prepare(store: Store, isInstalled: boolean) {
  if (store === 'gog') {
    installedGamesStore.set('installed', isInstalled ? [gogInstall('1')] : [])
    const manager = libraryManagerMap.gog
    manager.refreshInstalled()
    const info = {
      app_name: 'game',
      runner: 'gog' as const,
      title: 'Game',
      art_cover: '',
      art_square: '',
      canRunOffline: true,
      folder_name: 'Game',
      is_installed: isInstalled,
      install: isInstalled ? gogInstall('1') : {}
    }
    jest.spyOn(manager, 'getGameInfo').mockImplementation(() => info)
    jest.spyOn(manager, 'getInstallInfo').mockResolvedValue({
      game: { version: '2', buildId: 'b2' },
      manifest: { versionEtag: 'e2' }
    } as never)
    jest
      .spyOn(manager, 'getMetaResponse')
      .mockResolvedValue({ status: 200, etag: 'e2' } as never)
    jest.spyOn(GOGUser, 'getCredentials').mockResolvedValue({} as never)
    return
  }
  if (store === 'legendary') {
    writeJson(join(legendaryMetadata, 'game.json'), {
      app_name: 'game',
      app_title: 'Game',
      asset_infos: {},
      metadata: {
        id: 'id',
        namespace: 'ns',
        title: 'Game',
        description: '',
        developer: '',
        keyImages: [],
        categories: [{ path: 'games' }],
        customAttributes: {},
        releaseInfo: [{ platform: ['Windows'] }]
      }
    })
    installStore.set('game_Windows', {
      manifest: { download_size: 200 * 1024 ** 2, tag_download_size: [] }
    } as never)
    writeJson(legendaryInstalled, isInstalled ? installed.legendary('1') : {})
    libraryManagerMap.legendary.loadGamesInAccount()
    libraryManagerMap.legendary.refreshInstalled()
    libraryManagerMap.legendary.getGameInfo('game', true)
    return
  }
  writeJson(nileLibrary, [
    { product: { id: 'game', title: 'Game', productDetail: { details: {} } } }
  ])
  writeJson(nileInstalled, isInstalled ? installed.nile('1') : [])
  libraryManagerMap.nile.installState('game', isInstalled)
  libraryManagerMap.nile.loadGamesInAccount()
}

/** Waits until the fake program runs */
async function started() {
  const since = Date.now()
  while (!existsSync(join(folder, 'started'))) {
    if (Date.now() - since > 4000) throw new Error('The program never started')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const gameOf = (store: Store) => libraryManagerMap[store].getGame('game')

/** The installed version by what the store's files say */
function versionOf(store: Store): string | undefined {
  if (store === 'gog')
    return installedGamesStore.get('installed', [])[0]?.version
  const content = JSON.parse(readFileSync(installedFile[store], 'utf-8'))
  return (store === 'nile' ? content[0] : content.game)?.version
}

const run = async (
  store: Store,
  action: 'install' | 'update'
): Promise<InstallResult> =>
  action === 'install'
    ? gameOf(store).install({
        path: folder,
        platformToInstall: 'Windows'
      } as InstallArgs)
    : gameOf(store).update()

beforeEach(() => {
  setConfigValue('maxWorkers', 3)
  jest.mocked(getGameSettings).mockResolvedValue({ winePrefix: '' } as never)
  folder = mkdtempSync(join(appFolder, 'test-'))
  const writer = { logInfo: jest.fn(), writeString: jest.fn() }
  jest.mocked(getRunnerLogWriter).mockReturnValue(writer as never)
  jest.mocked(createGameLogWriter).mockResolvedValue(writer as never)
})
afterEach(() => jest.restoreAllMocks())
afterAll(() => rmSync(appFolder, { recursive: true, force: true }))

/** From the code of the programs: all of them end with 0 */
const NOTHING_TO_IMPORT: Record<Store, string> = {
  legendary:
    'echo \'[cli] CRITICAL: Did not find game "game" on account.\' >&2',
  nile: "printf 'ERROR [IMPORT]:\\t /x is not a directory\\n' >&2",
  gog: "echo 'Error importing, no info file'"
}

/** The complete commands, `$` is the folder of the test */
const COMMANDS: Record<Store, Record<string, string>> = {
  legendary: {
    install:
      'install game -y --max-workers 3 --platform Windows --base-path $ --skip-dlcs --skip-sdl',
    update: 'update game -y --max-workers 3 --skip-dlcs --skip-sdl',
    repair: 'repair game -y --max-workers 3 --skip-sdl',
    uninstall: 'uninstall game -y',
    import: 'import game $/Game --with-dlcs --platform Windows',
    launch: 'launch game -a -b --skip-version-check'
  },
  nile: {
    install: 'install --base-path $ --max-workers 3 game',
    update: 'update --max-workers 3 game',
    repair: 'verify --path $/Game game',
    uninstall: 'uninstall game',
    import: 'import --path $/Game game',
    launch: 'launch -- game -a -b'
  },
  gog: {
    install:
      'download game --platform windows --path $ --support SUPPORT --skip-dlcs --max-workers 3',
    update:
      'update game --platform windows --path $/Game --support SUPPORT --skip-dlcs --lang en-US --max-workers 3',
    repair:
      'repair game --platform windows --path $/Game --support SUPPORT --skip-dlcs --lang en-US --max-workers 3',
    import: 'import $/Game',
    launch: 'launch $/Game game --platform windows -a -b'
  }
}
const expectCommand = (store: Store, action: string) =>
  expect(
    calls().map((call) =>
      call
        .replaceAll(folder, '$')
        .replace(/--support \S+/, '--support SUPPORT')
        .replace(/^--auth-config-path \S+ /, '')
    )
  ).toEqual([COMMANDS[store][action]])

/** What the versions Zero comes with print while they download */
const PROGRESS: Record<Store, string[]> = {
  legendary: [
    '[cli] INFO: Download size: 200.00 MiB (Compression savings: 10.0%)',
    '[DLManager] INFO: = Progress: 50.00% (100/200), Running for 00:00:10, ETA: 00:00:20',
    '[DLManager] INFO:  - Downloaded: 100.00 MiB, Written: 110.00 MiB',
    '[DLManager] INFO:  - Cache usage: 1.00 MiB, active tasks: 4',
    '[DLManager] INFO:  + Download\t- 12.50 MiB/s (raw) / 13.00 MiB/s (decompressed)',
    '[DLManager] INFO:  + Disk\t- 30.25 MiB/s (write) / 0.00 MiB/s (read)'
  ],
  nile: [
    'INFO [PROGRESS]:\t = Progress: 50.00 100/200, Running for: 00:00:10, ETA: 00:00:20',
    'INFO [PROGRESS]:\t = Downloaded: 100.00 MiB, Written: 110.00 MiB',
    'INFO [PROGRESS]:\t  + Download\t- 12.50 MiB/s',
    'INFO [PROGRESS]:\t  + Disk\t- 30.25 MiB/s'
  ],
  gog: [
    '[PROGRESS] INFO: = Progress: 50.00 100/200, Running for: 00:00:10, ETA: 00:00:20',
    '[PROGRESS] INFO: = Downloaded: 100.00 MiB, Written: 110.00 MiB',
    '[PROGRESS] INFO:  + Download\t- 12.50 MiB/s (raw) / 13.00 MiB/s (decompressed)',
    '[PROGRESS] INFO:  + Disk\t- 30.25 MiB/s (write) / 0.00 MiB/s (read)'
  ]
}
const print = (lines: string[]) =>
  lines.map((line) => `printf '%s\\n' '${line}' >&2`).join('\n')

describe.each(['legendary', 'nile', 'gog'] as const)('%s', (store) => {
  test('installs a game', async () => {
    prepare(store, false)
    fakeProgram(store, finish(store, '2'))

    expect(await run(store, 'install')).toEqual({ status: 'done' })

    expectCommand(store, 'install')
    expect(versionOf(store)).toBe('2')
    reload(store)
    expect(isInstalled(store)).toBe(true)
    expect(addShortcuts).toHaveBeenCalledTimes(1)
  })

  test('updates a game', async () => {
    prepare(store, true)
    fakeProgram(store, finish(store, '2'))

    expect(await run(store, 'update')).toEqual({ status: 'done' })

    expectCommand(store, 'update')
    expect(versionOf(store)).toBe('2')
  })

  test.each([
    ['install', 'installing'],
    ['update', 'updating']
  ] as const)('shows the progress of an %s', async (action, status) => {
    prepare(store, action === 'update')
    fakeProgram(store, `${print(PROGRESS[store])}\n${finish(store, '2')}`)

    await run(store, action)

    expect(progress()).toEqual([
      {
        appName: 'game',
        runner: store,
        status,
        progress: {
          bytes: 100,
          eta: '00:00:20',
          downSpeed: 12.5,
          diskSpeed: 30.25,
          percent: 50
        }
      }
    ])
  })

  test('leaves the number of downloads to the program by default', async () => {
    setConfigValue('maxWorkers', 0)
    prepare(store, false)
    fakeProgram(store, finish(store, '2'))
    await run(store, 'install')
    expect(calls()[0]).not.toContain('--max-workers')
  })

  describe.each(['install', 'update'] as const)('%s', (action) => {
    const before = action === 'update' ? '1' : undefined

    test.each([
      ['an error code', 'exit 1', /exited with code 1/],
      ['a crash', 'kill -9 $$', /SIGKILL/]
    ])('fails with %s', async (_name, script, error) => {
      prepare(store, action === 'update')
      fakeProgram(store, script)

      const result = await run(store, action)

      expect(result).toEqual({
        status: 'error',
        error: expect.stringMatching(error) as string
      })
      expect(versionOf(store)).toBe(before)
      expect(addShortcuts).not.toHaveBeenCalled()
    })

    test('fails when the program is missing', async () => {
      prepare(store, action === 'update')
      fakeProgram(store, '')
      rmSync(join(folder, store))

      expect((await run(store, action)).status).toBe('error')
      expect(versionOf(store)).toBe(before)
    })

    test('ends the program when it is canceled', async () => {
      prepare(store, action === 'update')
      fakeProgram(store, `touch '${folder}/started'\nexec sleep 20`)

      const result = run(store, action)
      await started()
      callAbortController('game')

      expect(await result).toEqual({ status: 'abort' })
      expect(versionOf(store)).toBe(before)
      expect(addShortcuts).not.toHaveBeenCalled()
    })
  })

  test('tells when a repair failed', async () => {
    prepare(store, true)
    fakeProgram(store, 'exit 1')
    expect((await gameOf(store).repair()).error).toMatch(/code 1/)
    expectCommand(store, 'repair')

    fakeProgram(store, 'exit 0')
    expect((await gameOf(store).repair()).error).toBeFalsy()
  })

  test('removes a game', async () => {
    prepare(store, true)
    fakeProgram(store, 'exit 0')

    const { error } = await gameOf(store).uninstall({
      shouldRemovePrefix: false
    } as never)

    expect(error).toBeUndefined()
    if (store !== 'gog') expectCommand(store, 'uninstall')
    expect(removeShortcuts).toHaveBeenCalledTimes(1)
    expect(sendFrontendMessage).toHaveBeenCalled()
    reload(store)
    if (store === 'gog') expect(versionOf(store)).toBeUndefined()
    else expect(isInstalled(store)).toBe(false)
  })

  test('keeps a game when its removal was canceled', async () => {
    if (store === 'gog') return
    prepare(store, true)
    fakeProgram(store, `touch '${folder}/started'\nexec sleep 20`)

    const result = gameOf(store).uninstall({
      shouldRemovePrefix: false
    } as never)
    await started()
    callAbortController('game')

    expect((await result).abort).toBe(true)
    expect(removeShortcuts).not.toHaveBeenCalled()
    expect(isInstalled(store)).toBe(true)
  })

  test('keeps a game when its removal failed', async () => {
    if (store === 'gog') return
    prepare(store, true)
    fakeProgram(store, '')
    rmSync(join(folder, store))

    const { error } = await gameOf(store).uninstall({
      shouldRemovePrefix: false
    } as never)

    expect(error).toBeTruthy()
    expect(removeShortcuts).not.toHaveBeenCalled()
    expect(isInstalled(store)).toBe(true)
  })

  test('notices when the folder of a game is gone', async () => {
    prepare(store, true)
    expect(await gameOf(store).isGameAvailable()).toBe(false)
    mkdirSync(join(folder, 'Game'))
    expect(await gameOf(store).isGameAvailable()).toBe(true)
  })

  test('imports nothing when it was canceled', async () => {
    prepare(store, false)
    fakeProgram(store, `touch '${folder}/started'\nexec sleep 20`)

    const result = gameOf(store).importGame(folder, 'Windows')
    await started()
    callAbortController('game')

    expect(await result).toMatchObject({ abort: true })
    expect((await result).error).toBeFalsy()
    expect(addShortcuts).not.toHaveBeenCalled()
  })

  test('imports a game', async () => {
    prepare(store, false)
    const found = {
      appName: 'game',
      title: 'Game',
      platform: 'windows',
      versionName: '2',
      buildId: 'b2',
      installedLanguage: 'en-US',
      dlcs: []
    }
    const importGame =
      store === 'gog'
        ? jest.spyOn(libraryManagerMap.gog, 'importGame').mockResolvedValue()
        : undefined
    fakeProgram(
      store,
      store === 'gog' ? `echo '${JSON.stringify(found)}'` : finish(store, '2')
    )

    const { error } = await gameOf(store).importGame(
      join(folder, 'Game'),
      'Windows'
    )

    expect(error).toBeFalsy()
    expectCommand(store, 'import')
    reload(store)
    if (store !== 'gog') expect(versionOf(store)).toBe('2')
    if (store === 'nile') expect(isInstalled(store)).toBe(true)
    if (importGame) {
      expect(importGame).toHaveBeenCalledWith(found, join(folder, 'Game'))
    }
    expect(addShortcuts).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['stops with an error', 'exit 1'],
    ['finds nothing', NOTHING_TO_IMPORT[store]]
  ])('tells when an import %s', async (_name, script) => {
    prepare(store, false)
    fakeProgram(store, script)

    const { error } = await gameOf(store).importGame(folder, 'Windows')

    expect(error).toBeTruthy()
    expect(addShortcuts).not.toHaveBeenCalled()
  })

  describe('launch', () => {
    const rpcClient = { destroy: jest.fn() }
    beforeEach(() => {
      prepare(store, true)
      mkdirSync(join(folder, 'Game'))
      const gameSettings = { launcherArgs: '-b', ignoreGameUpdates: true }
      jest.mocked(getGameSettings).mockResolvedValue(gameSettings as never)
      jest.spyOn(common, 'prepareStoreLaunch').mockResolvedValue({
        gameSettings,
        gameInfo: { title: 'Game', install: {} },
        env: { FOR_GAME: 'yes' },
        wrappers: [],
        rpcClient,
        isNative: true
      } as never)
    })
    const launch = async () =>
      gameOf(store).launch(
        { logInfo: jest.fn(), writeString: jest.fn() } as never,
        { type: 'basic', name: '', parameters: '-a' }
      )

    test('gives the game its arguments and variables', async () => {
      fakeProgram(store, `echo "$FOR_GAME" > '${folder}/env'`)

      expect(await launch()).toBe(true)

      expectCommand(store, 'launch')
      expect(readFileSync(join(folder, 'env'), 'utf-8').trim()).toBe('yes')
      expect(sendFrontendMessage).toHaveBeenCalledWith(
        'gameStatusUpdate',
        expect.objectContaining({ status: 'playing', runner: store })
      )
      expect(rpcClient.destroy).toHaveBeenCalledTimes(1)
    })

    test('starts nothing when the preparation failed', async () => {
      jest.spyOn(common, 'prepareStoreLaunch').mockResolvedValue(undefined)
      fakeProgram(store, '')
      expect(await launch()).toBe(false)
      expect(calls()).toEqual([])
    })

    test('tells when the program could not start', async () => {
      fakeProgram(store, '')
      rmSync(join(folder, store))
      expect(await launch()).toBe(false)
      expect(rpcClient.destroy).toHaveBeenCalledTimes(1)
    })
  })
})

// These programs end with 0 after some errors, the messages are from their code
test.each([
  [
    'legendary',
    `echo ' ! Failure: Not enough available disk space! 5 GiB < 9 GiB'
echo '[cli] CRITICAL: Installation cannot proceed, exiting.' >&2; exit 1`,
    'Not enough available disk space! 5 GiB < 9 GiB'
  ],
  [
    'legendary',
    "echo '[cli] CRITICAL: Failed to acquire installed data lock' >&2",
    'Failed to acquire installed data lock'
  ],
  [
    'legendary',
    `echo '[cli] WARNING: The following exception occurred while waiting for the downloader to finish: OSError(5). Try restarting the process' >&2`,
    'OSError(5)'
  ],
  [
    'nile',
    "printf 'ERROR [DOWNLOAD]:\\t Not enough space available\\nINFO [CLI]:\\t Download complete\\n' >&2",
    'Not enough space available'
  ],
  [
    'nile',
    `printf "ERROR [CLI]:\\t Couldn't find what you are looking for\\n" >&2`,
    "Couldn't find what you are looking for"
  ]
] as const)('%s: finds the error in the output (%#)', async (...args) => {
  const [store, script, error] = args
  prepare(store, false)
  fakeProgram(store, script)
  expect(await run(store, 'install')).toEqual({ status: 'error', error })
})

test('legendary: harmless errors in the output are no failure', async () => {
  prepare('legendary', false)
  fakeProgram(
    'legendary',
    `echo '[cli] ERROR: Unable to get SDL data for game' >&2
${finish('legendary', '2')}`
  )
  expect(await run('legendary', 'install')).toEqual({ status: 'done' })
})

test('legendary: tries again with more memory', async () => {
  prepare('legendary', false)
  fakeProgram(
    'legendary',
    `case "$*" in *--max-shared-memory*) ${finish('legendary', '2')};;
*) echo 'MemoryError: too small' >&2; exit 1;; esac`
  )
  expect(await run('legendary', 'install')).toEqual({ status: 'done' })
  expect(calls()).toHaveLength(2)
})

test('legendary: waits 60 seconds for Epic, or as long as it is set', async () => {
  prepare('legendary', true)
  fakeProgram('legendary', '')
  await run('legendary', 'update')
  setConfigValue('legendaryApiTimeout', 15)
  await run('legendary', 'update')
  setConfigValue('legendaryApiTimeout', undefined)
  expect(allCalls()[0]).toMatch(/^-A 60 update game/)
  expect(allCalls()[1]).toMatch(/^-A 15 update game/)
})

describe('DLCs of Epic', () => {
  const app = (app_name: string, version: string) => ({
    ...installed.legendary(version).game,
    app_name
  })
  /** The game in version 1 with two installed DLCs, and one which is not */
  const setup = (newest: Record<string, string>) => {
    prepare('legendary', true)
    const game = JSON.parse(
      readFileSync(join(legendaryMetadata, 'game.json'), 'utf-8')
    )
    for (const name of ['dlc1', 'dlc2', 'other']) {
      writeJson(join(legendaryMetadata, `${name}.json`), {
        metadata: {
          ...game.metadata,
          mainGameItem: { releaseInfo: [{ appId: 'game' }] }
        }
      })
    }
    writeJson(legendaryInstalled, {
      game: app('game', '1'),
      dlc1: app('dlc1', '1'),
      dlc2: app('dlc2', '1')
    })
    writeJson(join(dirname(legendaryInstalled), 'assets.json'), {
      Windows: Object.entries(newest).map(([app_name, build_version]) => ({
        app_name,
        build_version
      }))
    })
  }
  const updates = async () => {
    jest.mocked(isOnline).mockReturnValue(true)
    jest.spyOn(LegendaryUser, 'isLoggedIn').mockReturnValue(true)
    jest.spyOn(utils, 'isEpicServiceOffline').mockResolvedValue(false)
    return libraryManagerMap.legendary.listUpdateableGames()
  }
  const updated = () => calls().map((call) => call.split(' ')[1])
  afterEach(() => {
    for (const name of ['dlc1', 'dlc2', 'other']) {
      rmSync(join(legendaryMetadata, `${name}.json`))
    }
    rmSync(join(dirname(legendaryInstalled), 'assets.json'))
  })

  test('their updates are updates of the game', async () => {
    setup({ game: '1', dlc1: '1', dlc2: '2', other: '5' })
    fakeProgram('legendary', '')
    expect(await updates()).toEqual(['game'])
  })

  test('a new list forgets which ones the account owned', async () => {
    setup({ game: '1' })
    jest.spyOn(LegendaryUser, 'isLoggedIn').mockReturnValue(true)
    jest.spyOn(utils, 'isEpicServiceOffline').mockResolvedValue(false)
    fakeProgram('legendary', 'exit 1')
    await libraryManagerMap.legendary.refresh()
    expect(installStore.get('game_Windows')).toBeDefined()
    fakeProgram('legendary', '')
    await libraryManagerMap.legendary.refresh()
    expect(installStore.get('game_Windows')).toBeUndefined()
  })

  test('an update shows how much of itself is done', async () => {
    setup({ game: '2' })
    installStore.set('game_Windows', {
      manifest: { download_size: 20_000 * 1024 ** 2, tag_download_size: [] }
    } as never)
    fakeProgram('legendary', print(PROGRESS.legendary))
    await run('legendary', 'update')
    expect(progress()).toMatchObject([{ progress: { percent: 50 } }])
  })

  test('all in the newest version need nothing', async () => {
    setup({ game: '1', dlc1: '1', dlc2: '1', other: '5' })
    fakeProgram('legendary', '')
    expect(await updates()).toEqual([])
  })

  test('only the installed ones are updated, after the game', async () => {
    setup({ game: '2', dlc1: '2', dlc2: '2', other: '5' })
    fakeProgram('legendary', print(PROGRESS.legendary))
    expect(await updates()).toEqual(['game'])
    // The list of a minute ago is used again
    rmSync(join(folder, 'calls'), { force: true })

    expect(await run('legendary', 'update')).toEqual({ status: 'done' })
    expect(updated()).toEqual(['game', 'dlc1', 'dlc2'])
    expect(calls().every((call) => call.includes('--skip-dlcs'))).toBe(true)
    // All on the card of the game
    const sent = progress() as GameStatus[]
    expect(sent.every(({ appName }) => appName === 'game')).toBe(true)
    expect(sent.map(({ progress }) => progress?.percent)).toEqual([
      50,
      // Each of them starts from zero again
      undefined,
      50,
      undefined,
      50
    ])
  })

  test('the newest ones are left alone', async () => {
    setup({ game: '1', dlc1: '1', dlc2: '2' })
    fakeProgram('legendary', '')
    await run('legendary', 'update')
    expect(updated()).toEqual(['game', 'dlc2'])
  })

  test('a failed one is a failed update', async () => {
    setup({ game: '2', dlc1: '2', dlc2: '2' })
    fakeProgram('legendary', 'case "$*" in *dlc1*) exit 1;; esac')
    expect(await run('legendary', 'update')).toMatchObject({ status: 'error' })
    expect(updated()).toEqual(['game', 'dlc1'])
  })

  test('a failed game leaves them alone', async () => {
    setup({ game: '2', dlc1: '2', dlc2: '2' })
    fakeProgram('legendary', 'exit 1')
    expect(await run('legendary', 'update')).toMatchObject({ status: 'error' })
    expect(updated()).toEqual(['game'])
  })

  test('a stop ends all of it', async () => {
    setup({ game: '2', dlc1: '2', dlc2: '2' })
    fakeProgram('legendary', `touch '${folder}/started'; exec sleep 20`)
    const result = run('legendary', 'update')
    await started()
    callAbortController('game')
    expect(await result).toEqual({ status: 'abort' })
    expect(updated()).toEqual(['game'])
  })
})

test('legendary: passes the chosen parts and the setting for HTTP', async () => {
  setConfigValue('downloadNoHttps', true)
  prepare('legendary', false)
  fakeProgram('legendary', finish('legendary', '2'))

  await gameOf('legendary').install({
    path: folder,
    platformToInstall: 'Windows',
    sdlList: ['tag1', 'tag2']
  } as InstallArgs)
  setConfigValue('downloadNoHttps', false)

  expect(calls()[0].replaceAll(folder, '$')).toBe(
    'install game -y --max-workers 3 --no-https --platform Windows --base-path $ --skip-dlcs --install-tag= --install-tag=tag1 --install-tag=tag2'
  )
})

describe('gog', () => {
  const saved = () => installedGamesStore.get('installed', [])[0]
  afterEach(() => privateBranchesStore.clear())

  /** Info from the program itself, saved without the folder before */
  const withoutFolder = (folder_name: string) => {
    prepare('gog', false)
    jest.mocked(libraryManagerMap.gog.getInstallInfo).mockRestore()
    i18next.languages = ['en']
    jest.mocked(isOnline).mockReturnValue(true)
    delete libraryManagerMap.gog.getGameInfo('game')!.folder_name
    libraryStore.set('games', [{ app_name: 'game' } as never])
    installInfoStore.set('game_windows_null_undefined_', {} as never)
    const info = JSON.stringify({
      folder_name,
      languages: ['en-US'],
      dlcs: [],
      size: {},
      versionName: '2',
      buildId: 'b2'
    })
    fakeProgram(
      'gog',
      `case "$*" in *info*) echo '${info}';; *) mkdir '${folder}/Game';; esac`
    )
  }
  const commands = () =>
    calls().map((call) => /\b(info|download) game/.exec(call)?.[1])

  test('asks for a missing folder before the download', async () => {
    withoutFolder('Game')
    expect(await run('gog', 'install')).toEqual({ status: 'done' })
    expect(commands()).toEqual(['info', 'download'])
    expect(saved().install_path).toBe(join(folder, 'Game'))
  })

  test('downloads nothing without a folder', async () => {
    withoutFolder('')
    expect(await run('gog', 'install')).toEqual({ status: 'error' })
    expect(commands()).toEqual(['info'])
  })

  test('installs the chosen version, branch, language and DLCs', async () => {
    prepare('gog', false)
    privateBranchesStore.set('game', 'secret')
    fakeProgram(
      'gog',
      `mkdir '${folder}/Game'; printf 12345 > '${folder}/Game/file'`
    )

    const result = await gameOf('gog').install({
      path: folder,
      platformToInstall: 'Windows',
      installDlcs: ['1', '2'],
      installLanguage: 'de-DE',
      build: 'b1',
      branch: 'beta'
    } as InstallArgs)

    expect(result).toEqual({ status: 'done' })
    expect(calls()[0]).toMatch(
      / --with-dlcs --dlcs 1,2 --lang de-DE --build b1 --branch beta --max-workers 3 --password secret$/
    )
    expect(libraryManagerMap.gog.getInstallInfo).toHaveBeenCalledWith(
      'game',
      'windows',
      { branch: 'beta', build: 'b1' }
    )
    const record = {
      appName: 'game',
      platform: 'windows',
      executable: '',
      install_path: join(folder, 'Game'),
      install_size: getFileSize(5),
      install_size_bytes: 5,
      is_dlc: false,
      version: '2',
      installedDLCs: ['1', '2'],
      language: 'de-DE',
      versionEtag: 'e2',
      buildId: 'b2',
      branch: 'beta',
      pinnedVersion: true
    }
    expect(saved()).toEqual(record)
    expect(gameOf('gog').getGameInfo().install).toEqual(record)
  })

  test("asks for macOS as 'osx' and takes the main branch for 'null'", async () => {
    prepare('gog', false)
    fakeProgram('gog', finish('gog', '2'))
    await gameOf('gog').install({
      path: folder,
      platformToInstall: 'Mac',
      branch: 'null'
    } as InstallArgs)
    expect(calls()[0]).toContain('--platform osx')
    expect(calls()[0]).not.toContain('--branch')
    expect(saved()).toMatchObject({ platform: 'osx', pinnedVersion: false })
    expect(saved().branch).toBeUndefined()
  })

  test.each(['install', 'update'] as const)(
    'starts no %s without an account',
    async (action) => {
      prepare('gog', action === 'update')
      jest.spyOn(GOGUser, 'getCredentials').mockResolvedValue(undefined)
      fakeProgram('gog', '')
      expect(await run('gog', action)).toEqual({ status: 'error' })
      expect(calls()).toEqual([])
    }
  )

  test.each(['install', 'update'] as const)(
    'reports an %s without information about the version',
    async (action) => {
      prepare('gog', action === 'update')
      jest
        .spyOn(libraryManagerMap.gog, 'getInstallInfo')
        .mockResolvedValue(undefined)
      fakeProgram('gog', finish('gog', '2'))
      expect(await run('gog', action)).toEqual({ status: 'error' })
      expect(versionOf('gog')).toBe(action === 'update' ? '1' : undefined)
    }
  )

  describe('update', () => {
    beforeEach(() => {
      prepare('gog', true)
      installedGamesStore.set('installed', [
        {
          ...gogInstall('1'),
          branch: 'beta',
          language: 'de-DE',
          installedDLCs: ['1']
        }
      ])
      fakeProgram(
        'gog',
        `mkdir '${folder}/Game'; printf 12345 > '${folder}/Game/file'`
      )
    })

    test('keeps the branch, language and DLCs', async () => {
      expect(await run('gog', 'update')).toEqual({ status: 'done' })

      expect(calls()[0]).toMatch(
        / --with-dlcs --dlcs 1 --lang de-DE --branch beta --max-workers 3$/
      )
      const record = {
        version: '2',
        buildId: 'b2',
        versionEtag: 'e2',
        branch: 'beta',
        language: 'de-DE',
        installedDLCs: ['1'],
        install_size: getFileSize(5),
        install_size_bytes: 5
      }
      expect(saved()).toMatchObject(record)
      expect(gameOf('gog').getGameInfo().install).toMatchObject(record)
      expect(sendFrontendMessage).toHaveBeenCalledWith(
        'pushGameToLibrary',
        expect.objectContaining({ app_name: 'game' })
      )
    })

    test('changes them', async () => {
      const game = libraryManagerMap.gog.getGame('game')
      const result = await game.update({
        build: 'b1',
        branch: 'null',
        language: 'fr-FR',
        dlcs: ['2']
      })

      expect(result).toEqual({ status: 'done' })
      expect(calls()[0]).toMatch(
        / --with-dlcs --dlcs 2 --lang fr-FR --build b1 --max-workers 3$/
      )
      expect(saved()).toMatchObject({ language: 'fr-FR', installedDLCs: ['2'] })
      expect(saved().branch).toBeUndefined()
    })

    test('removes all DLCs', async () => {
      await libraryManagerMap.gog.getGame('game').update({ dlcs: [] })
      expect(calls()[0]).toContain('--skip-dlcs')
      expect(saved().installedDLCs).toEqual([])
    })
  })
})

describe('cloud saves', () => {
  const saves = () => join(folder, 'saves')
  const backups = () =>
    existsSync(join(folder, 'Saves_Backup'))
      ? (
          readdirSync(join(folder, 'Saves_Backup'), {
            recursive: true
          }) as string[]
        )
          .filter((file) => /files.+\.sav$/.test(file))
          .map((file) =>
            readFileSync(join(folder, 'Saves_Backup', file), 'utf-8')
          )
      : []
  const locations = (...names: string[]) =>
    names.map((name) => ({ name, location: saves() }))

  beforeEach(() => {
    setConfigValue('defaultInstallPath', folder)
    setConfigValue('backupSaves', false)
    mkdirSync(saves())
    writeFileSync(join(saves(), 'one.sav'), 'mine')
    syncStore.clear()
  })

  /** What gogdl prints, and its time at the end */
  const gogdl = (text: string, end = 'printf 123.5') =>
    fakeProgram(
      'gog',
      `echo '[SAVES] INFO: Local files: 1' >&2
echo '[SAVES] INFO: Files in cloud: 2' >&2
echo '[SAVES] ${text}' >&2
${end}`
    )
  const syncGog = async (arg = '--skip-download', ...names: string[]) =>
    gameOf('gog').syncSaves(
      arg,
      '',
      locations(...(names.length ? names : ['saves']))
    )

  test('gog: remembers when each folder was synced', async () => {
    prepare('gog', true)
    gogdl('INFO: Uploading files')
    expect(await syncGog('--skip-download', 'a', 'b')).toMatchObject({
      state: 'ok',
      counts: { local: 2, cloud: 4, deletedLocal: 0, deletedCloud: 0 }
    })
    await syncGog('--skip-upload', 'a')
    expect(
      calls().map((call) =>
        call.replace(/^--auth-config-path \S+ /, '').replace(saves(), '$')
      )
    ).toEqual([
      'save-sync $ game --os windows --ts 0 --name a --skip-download',
      'save-sync $ game --os windows --ts 0 --name b --skip-download',
      'save-sync $ game --os windows --ts 123.5 --name a --skip-upload'
    ])
  })

  test.each<[string, string, string]>([
    [
      'an error of the server',
      'ERROR: There was an error uploading a file',
      ''
    ],
    ['an error code', 'INFO: Uploading files', 'exit 1'],
    ['a crash', 'INFO: Downloading files', 'kill -9 $$'],
    ['a time before the end', 'INFO: Uploading files', 'printf 123.5; exit 3']
  ])('gog: %s is a failure', async (_name, text, end) => {
    prepare('gog', true)
    gogdl(text, end)
    expect(await syncGog()).toMatchObject({
      state: 'failed',
      reason: 'provider-error'
    })
    expect(syncStore.get('game.saves', '0')).toBe('0')
  })

  test('gog: a stop ends all of it', async () => {
    prepare('gog', true)
    fakeProgram('gog', `touch '${folder}/started'; exec sleep 20`)
    const result = syncGog('--skip-download', 'a', 'b')
    await started()
    callAbortController('game')
    expect(await result).toMatchObject({ state: 'failed' })
    expect(calls()).toHaveLength(1)
  })

  test.each([
    [0, '--force-download'],
    [1, '--force-upload'],
    [2, undefined]
  ])('gog: asks about a conflict, answer %s', async (response, forced) => {
    prepare('gog', true)
    jest
      .mocked(dialog.showMessageBox)
      .mockResolvedValue({ response, checkboxChecked: false })
    gogdl(
      'WARNING: Files in conflict force downloading or uploading of files',
      `case "$*" in *--force*) echo '[SAVES] INFO: Uploading files' > /dev/null;; esac; printf 123.5`
    )
    const result = await syncGog()
    // Still the same answer of the fake, but it is asked only once
    expect(result).toMatchObject({ state: 'conflicts', reason: 'conflict' })
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1)
    expect(calls().map((call) => call.split(' ').at(-1))).toEqual(
      ['--skip-download', forced].filter(Boolean)
    )
    expect(syncStore.get('game.saves', '0')).toBe('0')
  })

  test('gog: needs a folder and an account', async () => {
    prepare('gog', true)
    fakeProgram('gog', '')
    const game = gameOf('gog')
    expect(await game.syncSaves('', '', [])).toMatchObject({
      state: 'failed',
      reason: 'no-path'
    })
    expect(
      await game.syncSaves('', '', [{ name: 'a', location: 'relative' }])
    ).toMatchObject({ state: 'failed', reason: 'no-path' })
    jest.spyOn(GOGUser, 'getCredentials').mockResolvedValue(undefined)
    expect((await syncGog()).state).toBe('failed')
    expect(calls()).toEqual([])
  })

  const epic = (text: string, end = '') =>
    fakeProgram('legendary', `echo '[cli] ${text}' >&2\n${end}`)
  const syncEpic = async (arg = '--skip-download') =>
    gameOf('legendary').syncSaves(arg, saves())

  test('legendary: syncs', async () => {
    prepare('legendary', true)
    epic('INFO: Uploading local savegame...')
    expect(await syncEpic()).toMatchObject({ state: 'ok', action: 'upload' })
    expect(calls().map((call) => call.replace(saves(), '$'))).toEqual([
      'sync-saves game --skip-download --save-path $ -y'
    ])
  })

  test.each([
    ['an error code', 'exit 1'],
    ['a crash', 'kill -9 $$']
  ])('legendary: %s is a failure', async (_name, end) => {
    prepare('legendary', true)
    epic('INFO: Downloading remote savegame...', end)
    expect(await syncEpic()).toMatchObject({
      state: 'failed',
      reason: 'provider-error'
    })
  })

  test('legendary: needs a folder', async () => {
    prepare('legendary', true)
    epic('')
    expect(await gameOf('legendary').syncSaves('', '')).toMatchObject({
      state: 'failed',
      reason: 'no-path'
    })
    expect(calls()).toEqual([])
  })

  describe.each(['gog', 'legendary'] as const)('%s', (store) => {
    const sync = async (arg: string) =>
      store === 'gog' ? syncGog(arg) : syncEpic(arg)
    // The program replaces the save, as a download does
    const download = () => {
      prepare(store, true)
      fakeProgram(
        store,
        `printf cloud > '${saves()}/one.sav'
echo '[cli] INFO: Downloading remote savegame...' >&2
echo '[SAVES] INFO: Downloading files' >&2`
      )
    }

    test.each(['--skip-upload', '--force-download'])(
      'keeps a copy before %s',
      async (arg) => {
        download()
        expect((await sync(arg)).state).toBe('ok')
        expect(readFileSync(join(saves(), 'one.sav'), 'utf-8')).toBe('cloud')
        expect(backups()).toEqual(['mine'])
      }
    )

    test('downloads nothing without that copy', async () => {
      download()
      writeFileSync(join(folder, 'Saves_Backup'), '')
      expect(await sync('--skip-upload')).toMatchObject({
        state: 'failed',
        reason: 'provider-error'
      })
      expect(calls()).toEqual([])
      expect(readFileSync(join(saves(), 'one.sav'), 'utf-8')).toBe('mine')
    })

    test('keeps a copy after a sync only if asked', async () => {
      download()
      await sync('--skip-download')
      expect(backups()).toEqual([])
      setConfigValue('backupSaves', true)
      await sync('--skip-download')
      expect(backups()).toEqual(['cloud'])
    })
  })
})

describe('games of Epic which need another launcher', () => {
  const manager = libraryManagerMap.legendary
  const list = () => JSON.parse(readFileSync(thirdPartyInstalled, 'utf-8'))
  let download: jest.SpyInstance

  beforeEach(() => {
    prepare('legendary', false)
    fakeProgram('legendary', '')
    rmSync(thirdPartyInstalled, { force: true })
    rmSync(epicRedistPath, { recursive: true, force: true })
    download = jest
      .spyOn(utils, 'downloadFile')
      .mockImplementation(async ({ dest }) =>
        Promise.resolve(writeFileSync(dest, ''))
      )
  })
  const need = (app: string, isKnown = true) =>
    jest.spyOn(manager, 'getGameInfo').mockReturnValue({
      ...manager.getGameInfo('game')!,
      thirdPartyManagedApp: app,
      isEAManaged: isKnown && app === 'Origin',
      isUbisoftManaged: isKnown && app === 'Uplay'
    })

  test.each([
    ['Origin', 'EAappInstaller.exe'],
    ['Uplay', 'UbisoftConnectInstaller.exe']
  ])('%s: downloads its installer once', async (app, file) => {
    need(app)
    expect(await run('legendary', 'install')).toEqual({ status: 'done' })
    expect(await run('legendary', 'install')).toEqual({ status: 'done' })
    expect(download).toHaveBeenCalledTimes(1)
    expect(existsSync(join(epicRedistPath, file))).toBe(true)
    expect(list()).toEqual([['game', 'Windows']])
    expect(calls()).toEqual([])

    await gameOf('legendary').uninstall({} as never)
    expect(list()).toEqual([])
    expect(calls()).toEqual([])
  })

  test('a failed download is reported', async () => {
    need('Origin')
    download.mockRejectedValue(new Error('offline'))
    expect(await run('legendary', 'install')).toEqual({
      status: 'error',
      error: 'Error: offline'
    })
    expect(existsSync(thirdPartyInstalled)).toBe(false)
  })

  test('an unknown launcher is reported', async () => {
    need('Other')
    expect(await run('legendary', 'install')).toEqual({ status: 'error' })
    expect(download).not.toHaveBeenCalled()
  })
})

describe('games of GOG for Linux', () => {
  const game = () => libraryManagerMap.gog.getGame('game')
  const setup = () => join(folder, 'Game', 'support')
  /** Downloads the game with the script which sets it up */
  const download = (script = 'touch "$(dirname "$0")/ran"') =>
    fakeProgram(
      'gog',
      `mkdir -p '${setup()}'
cat > '${setup()}/postinst.sh' <<'END'
#!/bin/sh
${script}
END
chmod +x '${setup()}/postinst.sh'`
    )
  const offer = (version?: string) =>
    jest
      .spyOn(libraryManagerMap.gog, 'getLinuxInstallerInfo')
      .mockResolvedValue(version ? { version } : undefined)
  const installedNow = () => installedGamesStore.get('installed', [])[0]
  const install = async () =>
    game().install({
      path: folder,
      platformToInstall: 'linux',
      installDlcs: [],
      installLanguage: 'de-DE'
    } as unknown as InstallArgs)

  beforeEach(() => {
    prepare('gog', false)
    offer('5')
  })

  test('are set up with their script', async () => {
    download()
    expect(await install()).toEqual({ status: 'done' })
    expect(calls()[0]).toContain('download game --platform linux')
    expect(existsSync(join(setup(), 'ran'))).toBe(true)
    // They have versions, but no builds
    expect(installedNow()).toMatchObject({
      platform: 'linux',
      version: '5',
      buildId: '',
      versionEtag: '',
      language: 'de-DE'
    })
  })

  test('are installed although their script fails', async () => {
    download('exit 1')
    expect(await install()).toEqual({ status: 'done' })
    expect(isInstalled('gog')).toBe(true)
  })

  test('are updated in their language, or in a new one', async () => {
    download()
    await install()
    rmSync(join(setup(), 'ran'))
    offer('6')
    expect(await game().update()).toEqual({ status: 'done' })
    expect(calls().at(-1)).toMatch(/^.*update game --platform linux.*de-DE/)
    expect(existsSync(join(setup(), 'ran'))).toBe(true)
    expect(installedNow().version).toBe('6')

    await game().update({ language: 'fr-FR' })
    await game().update()
    expect(calls().at(-1)).toContain('fr-FR')
    expect(installedNow().language).toBe('fr-FR')
  })

  test('keep their version if the new one is not known', async () => {
    download()
    await install()
    offer(undefined)
    expect((await game().update()).status).toBe('error')
    expect(installedNow().version).toBe('5')
  })
})
