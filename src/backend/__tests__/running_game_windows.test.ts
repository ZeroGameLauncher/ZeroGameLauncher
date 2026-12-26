import { execFile } from 'child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { Game } from 'common/types/game_manager'
import { getGamePrograms } from '../running_game'

jest.mock('child_process', () => ({ execFile: jest.fn() }))
jest.mock('electron', () => ({
  app: { getPath: () => '' },
  shell: { readShortcutLink: () => ({ target: '' }) }
}))
jest.mock('../logger', () => ({
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Backend: 'Backend' }
}))
const mockSettings = { disableGameTracking: false }
jest.mock('backend/config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => mockSettings }) }
}))
jest.mock('backend/constants/environment', () => ({
  isWindows: true,
  isLinux: false
}))

const folder = mkdtempSync(join(tmpdir(), 'zero-shortcut-'))
const shortcut = join(folder, 'Game.lnk')
afterAll(() => rmSync(folder, { recursive: true }))

const programsOf = async (executable: string) =>
  getGamePrograms({
    getGameInfo: () => ({ runner: 'sideload', install: { executable } }),
    getSettings: async () => Promise.resolve({})
  } as unknown as Game)

const utf16 = (text: string) => Buffer.from(`${text}\0`, 'utf16le')

it.each([0, 1])(
  'finds the Store app of a shortcut, shifted by %i',
  async (shift) => {
    const id = 'Microsoft.OpusPG_8wekyb3d8bbwe!OpusReleaseFinal'
    const length = Buffer.alloc(4)
    length.writeUInt32LE(id.length + 1)
    writeFileSync(
      shortcut,
      Buffer.concat([
        Buffer.alloc(77 + shift, 1),
        utf16('C:\\Program Files\\WindowsApps'),
        length,
        utf16(id),
        utf16('Forza!')
      ])
    )
    await expect(programsOf(shortcut)).resolves.toEqual({
      storeApp: 'Microsoft.OpusPG_8wekyb3d8bbwe'
    })
  }
)

it('does not know the game of an empty shortcut', async () => {
  writeFileSync(shortcut, Buffer.alloc(100))
  await expect(programsOf(shortcut)).resolves.toBeUndefined()
})

it('finds the folder of a Ubisoft game by its link', async () => {
  let output = `\r\nHKEY_LOCAL_MACHINE\\X\\1651\r\n    InstallDir    REG_SZ    ${folder}/\r\n\r\n`
  jest.mocked(execFile).mockImplementation(((
    _file: string,
    args: string[],
    _options: object,
    done: (error: Error | null, result?: { stdout: string }) => void
  ) => {
    expect(args[2]).toContain('Installs\\1651 /v InstallDir')
    if (output) done(null, { stdout: output })
    else done(new Error('not installed'))
  }) as unknown as typeof execFile)

  const link = 'uplay://launch/1651/0'
  await expect(programsOf(link)).resolves.toEqual({
    folder: realpathSync.native(folder)
  })
  output = ''
  await expect(programsOf(link)).resolves.toBeUndefined()
})

it('follows no game when the user does not want it', async () => {
  const game = 'Microsoft.OpusPG_8wekyb3d8bbwe!OpusReleaseFinal'
  await expect(programsOf(game)).resolves.toBeDefined()
  mockSettings.disableGameTracking = true
  await expect(programsOf(game)).resolves.toBeUndefined()
  mockSettings.disableGameTracking = false
})
