import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'graceful-fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { pathToFileURL } from 'url'
import { gameOverridesStore } from 'backend/game_overrides'
import { getWikiGameInfo } from 'backend/wiki_game_info/wiki_game_info'
import { addNonSteamGame, removeNonSteamGame } from '../nonesteamgame'
import { showDialogBoxModalAuto } from 'backend/dialog'
import { GlobalConfig } from 'backend/config'
import { logInfo, logError, logWarning } from 'backend/logger'
import type { Game } from 'common/types/game_manager'

jest.mock('electron')
jest.mock('backend/logger')
jest.mock('backend/dialog')
jest.mock('backend/utils')
jest.mock('backend/config')
jest.mock('backend/wiki_game_info/wiki_game_info')
jest.mock('../steamProcess', () => ({
  isSteamRunning: jest.fn().mockReturnValue(false)
}))

let tmpDir = ''

function makeGameMock(title = 'MyGame', id = 'Game'): Game {
  return {
    getGameInfo: () => ({ title, app_name: id })
  } as Game
}

function userFile(user = 'steam_user') {
  const dir = join(tmpDir, 'userdata', user, 'config')
  mkdirSync(dir, { recursive: true })
  return join(dir, 'shortcuts.vdf')
}

const copyTestFile = (file: string, user?: string) =>
  copyFileSync(join(__dirname, 'test_data', file), userFile(user))

const read = (user?: string) => readFileSync(userFile(user)).toString()

/** The file before, between and after adding and removing a game */
async function addAndRemove(game: Game, removed = game) {
  const before = read()
  await addNonSteamGame(game)
  const between = read()
  await removeNonSteamGame(removed)
  return { before, between, after: read() }
}

const expectLogged = (log: unknown, ...messages: string[]) => {
  for (const message of messages) {
    expect(log).toBeCalledWith(message, 'Shortcuts')
  }
}

describe('NonSteamGame', () => {
  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'zero-steam-'))
    GlobalConfig.setConfigValue('defaultSteamPath', `'${tmpDir}'`)
    userFile()
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true })
  })

  test('does not touch shortcuts with the same title from other tools', async () => {
    // Has a "Discord" entry of another tool
    copyTestFile('shortcuts_valid.vdf')
    const { before, between, after } = await addAndRemove(
      makeGameMock('Discord', 'Discord')
    )

    expect(between).not.toBe(before)
    expect(between).toContain('heroic://launch')
    expect(after).toBe(before)
    expect(after).toContain('Discord')
  })

  test('adds and removes a game', async () => {
    copyTestFile('shortcuts_valid.vdf')
    const { before, between, after } = await addAndRemove(makeGameMock())

    expect(after).toBe(before)
    expect(between).not.toBe(before)
    expect(between).toContain('MyGame')
    expectLogged(
      logInfo,
      'Prepare Steam images for MyGame',
      'MyGame was successfully added to Steam.',
      'MyGame was successfully removed from Steam.'
    )
  })

  test('removes a game whose title changed since it was added', async () => {
    copyTestFile('shortcuts_valid.vdf')
    const { before, between, after } = await addAndRemove(
      makeGameMock(),
      makeGameMock('Renamed Title')
    )

    expect(between).toContain('MyGame')
    expect(after).toBe(before)
  })

  test('uses the name and the covers of the user', async () => {
    const cover = join(tmpDir, 'own.jpg')
    writeFileSync(cover, 'own')
    const url = pathToFileURL(cover).href
    jest
      .spyOn(gameOverridesStore, 'peek')
      .mockReturnValue({ Game: { title: 'My name', art_square: url } } as never)
    jest
      .mocked(getWikiGameInfo)
      .mockResolvedValueOnce({ pcgamingwiki: { steamID: '1' } } as never)

    await addNonSteamGame(makeGameMock())
    expect(read()).toContain('My name')
    expect(read()).not.toContain('MyGame')
    const grid = join(userFile(), '..', 'grid')
    const own = readdirSync(grid).find((file) => file.endsWith('p.jpg'))!
    expect(readFileSync(join(grid, own), 'utf-8')).toBe('own')
    jest.restoreAllMocks()
  })

  test('creates a missing shortcuts.vdf', async () => {
    const game = makeGameMock()
    await addNonSteamGame(game)
    await removeNonSteamGame(game)

    expect(read()).toBe('\x00shortcuts\x00\x08\x08')
    expectLogged(
      logInfo,
      'MyGame was successfully added to Steam.',
      'MyGame was successfully removed from Steam.'
    )
  })

  test('keeps going when the file of another Steam user is corrupted', async () => {
    copyTestFile('shortcuts_valid.vdf')
    copyTestFile('shortcuts_missing_appname.vdf', 'steam_user2')
    const corrupted = read('steam_user2')

    const game = makeGameMock()
    const before = read()
    await addNonSteamGame(game)
    expect(read()).toContain('MyGame')
    expect(read('steam_user2')).toBe(corrupted)
    await removeNonSteamGame(game)
    expect(read()).toBe(before)
    expect(read('steam_user2')).toBe(corrupted)

    expect(logInfo).toBeCalledTimes(1)
    expectLogged(logInfo, 'Prepare Steam images for MyGame')
    expectLogged(
      logWarning,
      'MyGame could not be added to all found Steam users.',
      'MyGame could not be removed from all found Steam users.'
    )
    const reason =
      `Steam user "steam_user2". "${userFile('steam_user2')}" is corrupted!\n` +
      'One of the game entries is missing the AppName parameter!'
    expectLogged(
      logError,
      `Can't add "MyGame" to ${reason}`,
      `Can't remove "MyGame" from ${reason}`
    )
    expect(showDialogBoxModalAuto).not.toBeCalled()
  })

  test.each(['commandmc', 'redromnon', 'felipecrs'])(
    'adds to the file of %s',
    async (name) => {
      copyTestFile(`shortcuts_${name}.vdf`)
      await addNonSteamGame(makeGameMock())

      expect(read()).toContain('MyGame')
      expectLogged(logInfo, 'MyGame was successfully added to Steam.')
      expect(logError).not.toBeCalled()
      expect(showDialogBoxModalAuto).not.toBeCalled()
    }
  )
})
