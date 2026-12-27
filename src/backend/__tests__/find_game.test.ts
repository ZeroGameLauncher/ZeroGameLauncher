import { execFile } from 'child_process'
import { shell } from 'electron'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { GameInfo } from 'common/types'
import { findGame } from '../storeManagers/sideload/find_game'

jest.mock('child_process', () => ({ execFile: jest.fn() }))
jest.mock('electron', () => ({ shell: { readShortcutLink: jest.fn() } }))
jest.mock('../storeManagers', () => ({
  libraryManagerMap: {
    steam: {
      getGameInfo: (id: string) =>
        id === '40' ? { install: { install_path: '/steam/game' } } : undefined
    }
  }
}))

const folder = mkdtempSync(join(tmpdir(), 'zero-find-'))
const executable = join(folder, 'Game.lnk')
afterAll(() => rmSync(folder, { recursive: true }))

const find = async (info: object) =>
  findGame({ install: {}, ...info } as GameInfo)
const utf16 = (text: string) => Buffer.from(`${text}\0`, 'utf16le')

it.each([0, 1])(
  'finds the Store app of a shortcut, shifted by %i',
  async (shift) => {
    const id = 'Microsoft.OpusPG_8wekyb3d8bbwe!OpusReleaseFinal'
    const length = Buffer.alloc(4)
    length.writeUInt32LE(id.length + 1)
    writeFileSync(
      executable,
      Buffer.concat([
        Buffer.alloc(77 + shift, 1),
        utf16('C:\\Program Files\\WindowsApps'),
        length,
        utf16(id),
        utf16('Forza!')
      ])
    )
    await expect(find({ install: { executable } })).resolves.toEqual({
      launchUrl: id,
      install: { executable: undefined },
      folder_name: undefined
    })
  }
)

it('finds the folder of the program of a shortcut', async () => {
  writeFileSync(executable, Buffer.alloc(100))
  jest
    .mocked(shell.readShortcutLink)
    .mockReturnValueOnce({ target: '/g/game.exe' })
    .mockReturnValueOnce({ target: '' })
  const game = { install: { executable } }
  await expect(find(game)).resolves.toEqual({ folder_name: '/g' })
  await expect(find(game)).resolves.toBeUndefined()
})

it('finds the folder of a Ubisoft game by its link', async () => {
  jest.mocked(execFile).mockImplementation(((
    _file: string,
    args: string[],
    _options: object,
    done: (error: null, result: { stdout: string }) => void
  ) => {
    expect(args[2]).toContain('Installs /s /v InstallDir')
    done(null, {
      stdout:
        '\r\nHKEY\\Installs\\4\r\n    InstallDir    REG_SZ    T:/Ubi/B/\r\n\r\nHKEY\\Installs\\1651\r\n    InstallDir    REG_SZ    T:/Ubi/A Game®\r\n\r\n'
    })
  }) as unknown as typeof execFile)
  await expect(find({ launchUrl: 'uplay://launch/1651/0' })).resolves.toEqual({
    folder_name: 'T:/Ubi/A Game®'
  })
})

it('finds the folder of a Steam game by its link', async () => {
  const link = 'steam://rungameid/'
  await expect(find({ launchUrl: `${link}40` })).resolves.toEqual({
    folder_name: '/steam/game'
  })
  await expect(find({ launchUrl: `${link}41` })).resolves.toBeUndefined()
})

it('leaves programs and other links alone', async () => {
  await expect(
    find({ install: { executable: '/a.exe' }, launchUrl: 'uplay://launch/1/0' })
  ).resolves.toBeUndefined()
  await expect(find({ launchUrl: 'other://1' })).resolves.toBeUndefined()
})
