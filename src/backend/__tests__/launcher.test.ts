import {
  callRunner,
  endStoreCommands,
  getRunnerCallWithoutCredentials
} from '../launcher'
import { LogPrefix } from '../logger'

jest.mock('../logger', () => ({
  ...jest.requireActual<typeof import('../logger')>('../logger'),
  logInfo: jest.fn(),
  logError: jest.fn(),
  getRunnerLogWriter: () => ({ logInfo: jest.fn(), writeString: jest.fn() })
}))

const unixIt = process.platform === 'win32' ? it.skip : it

describe('callRunner', () => {
  unixIt('passes the exit code of the runner through', async () => {
    const runner = { name: 'gog' as const, logPrefix: LogPrefix.Gog, bin: 'sh' }

    expect((await callRunner(['-c', 'exit 3'], runner, {})).exitCode).toBe(3)
    expect((await callRunner(['-c', 'exit 0'], runner, {})).exitCode).toBe(0)
  })

  unixIt('keeps the empty arguments of games only', async () => {
    const runner = { name: 'gog' as const, logPrefix: LogPrefix.Gog, bin: 'sh' }
    const command = ['-c', 'printf "[%s]" "$@"', 'sh', '-name', '', '-x']

    const game = await callRunner(command, runner, { programs: undefined })
    expect(game.stdout).toBe('[-name][][-x]')
    const other = await callRunner(command, runner, {})
    expect(other.stdout).toBe('[-name][-x]')
  })

  unixIt('ends downloads but no games when Zero quits', async () => {
    const runner = { name: 'gog' as const, logPrefix: LogPrefix.Gog, bin: 'sh' }
    const download = callRunner(['-c', 'exec sleep 20'], runner, {})
    const game = callRunner(['-c', 'sleep 1; exit 4', 'launch'], runner, {})
    await new Promise((resolve) => setTimeout(resolve, 300))
    endStoreCommands()

    expect((await download).abort).toBe(true)
    expect((await game).exitCode).toBe(4)
  })
})

describe('getRunnerCallWithoutCredentials', () => {
  it('redacts GOG and Legendary auth credentials', () => {
    const commands = [
      ['--auth-config-path', 'auth.json', 'auth', '--code', 'secret-code'],
      ['auth', '--token', 'secret-token'],
      ['update', '1207664643', '--password', 'secret-branch-password'],
      ['-p', 'secret-password'],
      ['--guard', 'secret-guard'],
      ['register', '--code-verifier', 'secret-verifier'],
      ['register', '--serial', 'secret-serial']
    ]

    for (const command of commands) {
      const safeCommand = getRunnerCallWithoutCredentials(command, {}, 'gogdl')

      expect(safeCommand).not.toContain(command.at(-1))
      expect(safeCommand).toContain('<redacted>')
    }
  })
})
