import { spawn } from 'child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import type { Game } from 'common/types/game_manager'
import { callRunner } from '../launcher'
import { LogPrefix } from '../logger'
import { getGamePrograms, waitForEnd, waitForGame } from '../running_game'
import { callAbortController } from '../utils/aborthandler'

jest.mock('../logger', () => ({
  logInfo: jest.fn(),
  logError: jest.fn(),
  logDebug: jest.fn(),
  logWarning: jest.fn(),
  getRunnerLogWriter: () => ({ logInfo: jest.fn(), writeString: jest.fn() }),
  LogPrefix: { Backend: 'Backend', Gog: 'Gog' }
}))

const describeUnix = process.platform === 'linux' ? describe : describe.skip

describeUnix('a running game', () => {
  let root: string
  let folder: string
  let play: string
  const none = new AbortController().signal
  const seconds = (since: Date) => (Date.now() - +since) / 1000

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'zero game ')))
    folder = join(root, 'game (1)')
    play = join(folder, 'play')
    mkdirSync(join(root, 'game (1) 2'))
    mkdirSync(folder)
    copyFileSync('/bin/bash', play)
    copyFileSync('/bin/bash', join(root, 'game (1) 2', 'play'))
  })
  afterEach(() => rmSync(root, { recursive: true }))

  it('is waited for after its launcher ended', async () => {
    const since = new Date()
    const runner = { name: 'gog' as const, logPrefix: LogPrefix.Gog, bin: 'sh' }
    const { exitCode } = await callRunner(
      ['-c', `"${play}" -c "sleep 3; :" & exit 4`],
      runner,
      { programs: { folder } }
    )
    expect(exitCode).toBe(4)
    expect(seconds(since)).toBeGreaterThan(2.5)
  })

  it('is over although something else goes on', async () => {
    const since = new Date()
    const runner = { name: 'gog' as const, logPrefix: LogPrefix.Gog, bin: 'sh' }
    const other = join(root, 'game (1) 2', 'play')
    await callRunner(['-c', `"${other}" -c "sleep 6; :" & exit 0`], runner, {
      programs: { folder }
    })
    expect(seconds(since)).toBeLessThan(4)
  })

  it('ends with Stop when its launcher is gone', async () => {
    const since = new Date()
    const runner = { name: 'gog' as const, logPrefix: LogPrefix.Gog, bin: 'sh' }
    const game = callRunner(
      ['-c', `"${play}" -c "sleep 20; :" & exit 0`],
      runner,
      {
        programs: { folder },
        abortId: 'game'
      }
    )
    await new Promise((resolve) => setTimeout(resolve, 1000))
    callAbortController('game')
    expect((await game).abort).toBe(true)
    const stopped = new Date()
    await waitForEnd({ folder }, since, none)
    expect(seconds(stopped)).toBeLessThan(1.5)
  })

  it('can start later', async () => {
    const since = new Date()
    const onStart = jest.fn()
    const game = waitForGame({
      programs: { program: 'play' },
      since,
      stop: none,
      onStart
    })
    await new Promise((resolve) => setTimeout(resolve, 1000))
    expect(onStart).not.toHaveBeenCalled()
    spawn(play, ['-c', 'sleep 1.5; :'])
    await expect(game).resolves.toBe(true)
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('does not count what ran before', async () => {
    const old = spawn(play, ['-c', 'sleep 3; :'])
    await new Promise((resolve) => setTimeout(resolve, 500))
    const since = new Date()
    await waitForEnd({ folder }, since, none)
    expect(seconds(since)).toBeLessThan(1)
    old.kill()
  })
})

describe('the programs of a game', () => {
  const programsOf = async (info: object, settings = {}) =>
    getGamePrograms({
      getGameInfo: () => ({ install: {}, ...info }),
      getSettings: async () => Promise.resolve(settings)
    } as unknown as Game)

  it('are those in its folder', async () => {
    await expect(
      programsOf({ runner: 'gog', install: { install_path: '/no/game' } })
    ).resolves.toEqual({ folder: '/no/game' })
    await expect(
      programsOf({ runner: 'sideload', install: { executable: '/no/a/b' } })
    ).resolves.toEqual({ folder: '/no/a' })
    await expect(
      programsOf({ runner: 'sideload', install: { executable: '/no/B.app' } })
    ).resolves.toEqual({ folder: '/no/B.app' })
  })

  it('are in the folder around the one of its launcher', async () => {
    const folderOf = async (executable: string) =>
      programsOf({ runner: 'sideload', install: { executable } })
    await expect(folderOf('/no/game/bin/launch')).resolves.toEqual({
      folder: '/no/game'
    })
    await expect(folderOf('/no/game/Binaries/Win64/a')).resolves.toEqual({
      folder: '/no/game'
    })
    await expect(folderOf('/no/game/robin/a')).resolves.toEqual({
      folder: '/no/game/robin'
    })
    // Everything of the user is around this one
    await expect(folderOf(join(homedir(), 'bin', 'a'))).resolves.toEqual({
      folder: join(homedir(), 'bin')
    })
  })

  it('is one if it was entered, or shares its folder', async () => {
    await expect(
      programsOf({ runner: 'sideload' }, { gameProgram: ' game.exe ' })
    ).resolves.toEqual({ program: 'game.exe' })
    await expect(
      programsOf({ runner: 'sideload', install: { executable: '/usr/no/a' } })
    ).resolves.toEqual({ program: '/usr/no/a' })
    const executable = join(homedir(), 'no game')
    await expect(
      programsOf({ runner: 'sideload', install: { executable } })
    ).resolves.toEqual({ program: executable })
  })

  it('are those of a Store app', async () => {
    const id = 'Maker.Game_8wekyb3d8bbwe!Final'
    const programs = { storeApp: 'Maker.Game_8wekyb3d8bbwe' }
    await expect(
      programsOf({ runner: 'sideload', launchUrl: id })
    ).resolves.toEqual(programs)
    await expect(
      programsOf(
        { runner: 'sideload', install: { executable: '/no/a.bat' } },
        { gameProgram: id }
      )
    ).resolves.toEqual(programs)
  })

  it('are unknown for a link', async () => {
    await expect(
      programsOf({ runner: 'sideload', launchUrl: 'uplay://launch/1' })
    ).resolves.toBeUndefined()
  })
})
