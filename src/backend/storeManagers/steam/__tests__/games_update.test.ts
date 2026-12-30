import SteamGame from '../games'
import { libraryManagerMap } from '../..'
import { getSteamBacklogEntry } from '../backlog'
import { removeShortcuts } from 'backend/shortcuts/shortcuts'
import { runAureliaCommand } from '../aurelia'
import type { ExecResult, InstallArgs } from 'common/types'

const denied =
  '{"error":"operation failed: Steam denies every required depot","type":"unknown"}'

jest.mock('backend/logger')
jest.mock('backend/shortcuts/shortcuts')
jest.mock('../backlog')
jest.mock('../aurelia', () => {
  const actual = jest.requireActual<typeof import('../aurelia')>('../aurelia')
  return { ...actual, runAureliaCommand: jest.fn() }
})
jest.mock('backend/config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => ({}) }) }
}))

describe('SteamGame.update', () => {
  const run = (stdout: string) => {
    const steam = libraryManagerMap['steam']
    jest.spyOn(steam, 'refresh').mockResolvedValue(null)
    jest
      .spyOn(steam, 'runRunnerCommand')
      .mockResolvedValue({ stdout, stderr: '' })
    return new SteamGame('415880').update()
  }

  it('reports what Aurelia refused as failed', async () => {
    expect(await run(denied)).toMatchObject({
      status: 'error',
      error: 'operation failed: Steam denies every required depot'
    })
  })

  it('is done once Aurelia says so', async () => {
    expect(await run('{"app_id":415880,"status":"updated"}')).toEqual({
      status: 'done'
    })
  })
})

describe('Steam downloads', () => {
  const steam = libraryManagerMap['steam']
  const game = new SteamGame('10')
  let commands: string[][]
  let markInstalled: jest.SpyInstance

  /** The answer Aurelia gives as its last line */
  function answer(result: Partial<ExecResult>) {
    jest.spyOn(steam, 'runRunnerCommand').mockImplementation(async (parts) => {
      commands.push(parts)
      return Promise.resolve({ stdout: '', stderr: '', ...result })
    })
  }
  const install = async (args: Partial<InstallArgs> = {}) =>
    game.install({
      path: '/games/steamapps/common',
      platformToInstall: 'windows',
      ...args
    } as InstallArgs)

  beforeEach(() => {
    commands = []
    markInstalled = jest.spyOn(steam, 'markInstalled').mockResolvedValue()
    jest.spyOn(steam, 'refresh').mockResolvedValue(null)
    jest.mocked(getSteamBacklogEntry).mockResolvedValue(undefined)
  })

  it('installs the chosen language and DLCs into the library', async () => {
    answer({ stdout: '{"app_id":10,"status":"installed"}' })
    const result = await install({
      installLanguage: 'german',
      installDlcs: ['11', '12'],
      skippedDlcs: ['12']
    })
    expect(result).toEqual({ status: 'done' })
    expect(commands.map((parts) => parts.join(' '))).toEqual([
      'install 10 -p windows --library /games --language german --dlcs 11 --json'
    ])
    expect(markInstalled).toHaveBeenCalledWith('10')
  })

  it.each([
    ['the same library', { library: '/games/' }, 'install resume 10 --json'],
    [
      'another library',
      { library: '/other' },
      'install 10 -p windows --library /games --json'
    ],
    [
      'another system',
      { library: '/games', platform: 'linux' },
      'install 10 -p windows --library /games --json'
    ]
  ])(
    'continues a paused install for %s only',
    async (_name, entry, command) => {
      jest.mocked(getSteamBacklogEntry).mockResolvedValue({
        platform: 'windows',
        state: 'paused',
        ...entry
      } as never)
      answer({ stdout: '{"status":"installed"}' })
      await install()
      expect(commands.map((parts) => parts.join(' '))).toEqual([command])
    }
  )

  it.each<[string, Partial<ExecResult>, string]>([
    ['an error', { stdout: '{"error":"disk full"}', exitCode: 1 }, 'error'],
    ['no answer', { exitCode: 1 }, 'error'],
    ['a crash', { error: 'Process terminated with signal SIGSEGV' }, 'error'],
    ['a stop', { abort: true }, 'abort'],
    ['a pause', { stdout: '{"error":"paused","type":"cancelled"}' }, 'abort']
  ])('is not installed after %s', async (_name, result, status) => {
    answer(result)
    expect((await install()).status).toBe(status)
    expect(markInstalled).not.toHaveBeenCalled()
  })

  it('tells when a repair or an import failed', async () => {
    answer({ stdout: '{"error":"corrupt"}' })
    expect((await game.repair()).error).toBe('corrupt')
    expect((await game.importGame('/x')).error).toBe('corrupt')
    answer({ abort: true })
    expect(await game.repair()).toMatchObject({ abort: true })
  })

  it.each([
    [undefined, 'move 10 /new --json'],
    [{ restartSteam: true }, 'move 10 /new --restart-steam --json'],
    [{ unify: 'source' as never }, 'move 10 /new --unify=source --json']
  ])('moves with %j', async (options, command) => {
    answer({ stdout: '{"status":"moved"}' })
    expect(await game.moveInstall('/new', options)).toEqual({ status: 'done' })
    expect(commands.map((parts) => parts.join(' '))).toEqual([command])
    expect(steam.refresh).toHaveBeenCalledTimes(1)
  })

  it('passes on the warnings of a move', async () => {
    answer({ stdout: '{"status":"moved","warnings":["prefix stays"]}' })
    expect(await game.moveInstall('/new')).toEqual({
      status: 'done',
      warnings: ['prefix stays']
    })
  })

  it('tells when a move failed or has no library', async () => {
    answer({ stdout: '{"error":"disk full"}' })
    expect(await game.moveInstall('/new')).toEqual({
      status: 'error',
      error: 'disk full'
    })
    expect((await game.moveInstall('')).status).toBe('error')
    expect(commands).toHaveLength(1)
    expect(steam.refresh).not.toHaveBeenCalled()
  })

  describe('uninstall', () => {
    const uninstall = async (result: Partial<ExecResult>, prefix = false) => {
      jest
        .mocked(runAureliaCommand)
        .mockResolvedValue({ stdout: '', stderr: '', ...result })
      return game.uninstall({ shouldRemovePrefix: prefix })
    }
    let markUninstalled: jest.SpyInstance
    beforeEach(() => {
      markUninstalled = jest.spyOn(steam, 'markUninstalled').mockReturnValue()
    })

    it.each([
      [false, 'uninstall 10 --restart-steam --json'],
      [true, 'uninstall 10 --delete-prefix --restart-steam --json']
    ])('removes the game, its prefix: %s', async (prefix, command) => {
      await uninstall({ stdout: '{"status":"uninstalled"}' }, prefix)
      expect(
        jest.mocked(runAureliaCommand).mock.calls.map(([p]) => p.join(' '))
      ).toEqual([command])
      expect(markUninstalled).toHaveBeenCalledWith('10')
      expect(removeShortcuts).toHaveBeenCalledTimes(1)
    })

    it.each<[string, Partial<ExecResult>]>([
      ['an error', { stdout: '{"error":"in use"}' }],
      ['no answer', { exitCode: 1 }],
      ['a stop', { abort: true }]
    ])('keeps the game after %s', async (_name, result) => {
      await expect(uninstall(result)).rejects.toThrow()
      expect(markUninstalled).not.toHaveBeenCalled()
      expect(removeShortcuts).not.toHaveBeenCalled()
    })
  })
})
