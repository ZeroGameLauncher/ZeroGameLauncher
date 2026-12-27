import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { GameInfo } from 'common/types'
import EALibraryManager, { readInstalled, readManifest } from '../library'

let mockGames: GameInfo[] = []
let mockOutput: string | Error = ''
const mockSend = jest.fn()
const mockCover = jest.fn()

jest.mock('child_process', () => ({
  execFile: (
    _file: string,
    _args: string[],
    _options: object,
    done: (error: Error | null, result?: { stdout: string }) => void
  ) =>
    mockOutput instanceof Error
      ? done(mockOutput)
      : done(null, { stdout: mockOutput })
}))
jest.mock('backend/constants/environment', () => ({ isWindows: true }))
jest.mock('backend/ipc', () => ({
  sendFrontendMessage: (...args: unknown[]) => mockSend(...args)
}))
jest.mock('backend/logger', () => ({
  logError: jest.fn(),
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: {}
}))
jest.mock('backend/steamgrid', () => ({
  findCover: async (title: string) => mockCover(title)
}))
jest.mock('../../sideload/scan', () => ({
  stripTrademarks: (text: string) => text.replace(/[™®]/g, '').trim()
}))
jest.mock('../games', () => ({ __esModule: true, default: class {} }))
jest.mock('../electronStores', () => ({
  libraryStore: {
    get: () => mockGames,
    set: (_: string, games: GameInfo[]) => (mockGames = games)
  }
}))

const UNINSTALL =
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
const section = (name: string, folder: string, uninstaller: string) =>
  [
    `${UNINSTALL}\\${name}`,
    `    DisplayName    REG_SZ    ${name}`,
    '    EstimatedSize    REG_DWORD    0x1000',
    `    InstallLocation    REG_SZ    ${folder}`,
    `    UninstallString    REG_EXPAND_SZ    ${uninstaller}`,
    ''
  ].join('\r\n')
const EA = '"C:\\Program Files\\Common Files\\EAInstaller\\Game\\Cleanup.exe" x'

const manifest = (ids: string[], title: string) =>
  `<?xml version="1.0" encoding="utf-8"?><DiPManifest version="4.0"><contentIDs>${ids
    .map((id) => `<contentID>${id}</contentID>`)
    .join(
      ''
    )}</contentIDs><gameTitles><gameTitle locale="de_DE">Anders</gameTitle><gameTitle locale="en_US">${title}</gameTitle></gameTitles></DiPManifest>`

test('only finds what the EA app installed', () => {
  const output = [
    section('Bejeweled® 3', 'E:\\Games\\Bejeweled 3\\', EA),
    section('Other', 'E:\\Games\\Other\\', '"E:\\Games\\Other\\unins000.exe"'),
    section('No folder', '', EA)
  ].join('\r\n')
  expect(readInstalled(output)).toEqual([
    expect.objectContaining({
      title: 'Bejeweled® 3',
      folder: 'E:\\Games\\Bejeweled 3\\'
    })
  ])
})

describe('the file next to a game', () => {
  test('has the ids once and the English title', () => {
    const file = manifest(
      ['71715', ' 71715_pc ', '71715'],
      'Zuma&apos;s &#38; X'
    )
    const expected = { ids: ['71715', '71715_pc'], title: "Zuma's & X" }
    expect(readManifest(Buffer.from(file))).toEqual(expected)
    expect(readManifest(Buffer.from(`\ufeff${file}`, 'utf16le'))).toEqual(
      expected
    )
  })

  test('is also read in the older form', () => {
    const file =
      '<game><metadata><localeInfo locale="en_US">\r\n <title>Nox</title></localeInfo></metadata><contentIDs><contentID>71114</contentID></contentIDs></game>'
    expect(readManifest(Buffer.from(file))).toEqual({
      ids: ['71114'],
      title: 'Nox'
    })
  })
})

describe('the library', () => {
  let root: string
  const addGame = (name: string, file?: string) => {
    const folder = join(root, name)
    mkdirSync(join(folder, '__Installer'), { recursive: true })
    if (file) {
      writeFileSync(join(folder, '__Installer', 'installerdata.xml'), file)
    }
    return section(name, folder, EA)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ea-'))
    mkdirSync(join(root, 'EA Desktop'))
    process.env.ProgramData = root
    mockGames = []
    mockSend.mockReset()
    mockCover.mockReset().mockResolvedValue('https://cover')
  })
  afterEach(() => {
    delete process.env.ProgramData
    rmSync(root, { recursive: true })
  })

  test('has the games with a link for the EA app, and keeps their covers', async () => {
    mockOutput =
      addGame('Bejeweled 3', manifest(['71715', '71715_pc'], 'Bejeweled® 3')) +
      addGame('Unknown')
    const manager = new EALibraryManager()
    await manager.init()

    expect(mockGames).toEqual([
      expect.objectContaining({
        runner: 'ea',
        app_name: 'ea_71715',
        title: 'Bejeweled 3',
        art_square: 'https://cover',
        launchUrl: 'origin2://game/launch?offerIds=71715,71715_pc',
        install: expect.objectContaining({
          install_path: join(root, 'Bejeweled 3')
        })
      })
    ])
    expect(mockSend).toHaveBeenCalledWith('refreshLibrary', 'ea')

    // Nothing is new
    await manager.init()
    expect(mockCover).toHaveBeenCalledTimes(1)
    expect(mockSend).toHaveBeenCalledTimes(1)

    mockOutput = ''
    await manager.refresh()
    expect(mockGames).toEqual([])
  })

  test('stays when Windows does not answer', async () => {
    mockGames = [{ app_name: 'ea_1' } as GameInfo]
    mockOutput = new Error('no')
    await new EALibraryManager().refresh()
    expect(mockGames).toHaveLength(1)
  })
})
