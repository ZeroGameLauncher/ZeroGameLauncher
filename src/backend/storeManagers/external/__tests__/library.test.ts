import { createCipheriv, randomBytes } from 'crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { execFile } from 'child_process'
import type { GameInfo } from 'common/types'
import { readList, readManifest } from '../ea'
import { readLaunchNames } from '../ubisoft'
import ExternalLibraryManager from '../library'

let mockGames: GameInfo[] = []
const mockSend = jest.fn()
const mockCover = jest.fn()

jest.mock('child_process', () => ({
  execFile: jest.fn(),
  // Windows opens the key, which is the content of its file here
  execFileSync: (_: string, { input }: { input: Buffer }) => input
}))
jest.mock('backend/running_game', () => ({ windowsHelper: 'helper' }))
jest.mock('backend/constants/environment', () => ({ isWindows: true }))
jest.mock('backend/ipc', () => ({
  sendFrontendMessage: (...args: unknown[]) => mockSend(...args)
}))
jest.mock('backend/logger', () => ({
  logError: jest.fn(),
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: {},
  RunnerToLogPrefixMap: {}
}))
jest.mock('backend/steamgrid', () => ({
  findCover: async (title: string) => mockCover(title)
}))
jest.mock('../../sideload/scan', () => ({
  stripTrademarks: (text: string) => text.replace(/[™®]/g, '').trim()
}))
jest.mock('../games', () => ({ __esModule: true, default: class {} }))
jest.mock('../electronStores', () => ({
  libraryStores: Object.fromEntries(
    ['ea', 'ubisoft'].map((runner) => [
      runner,
      {
        get: () => mockGames,
        set: (_: string, games: GameInfo[]) => (mockGames = games)
      }
    ])
  )
}))

const LIST = '530c11479fe252fc5aabc24935b9776d4900eb3ba58fdc271e0d6229413ad40e'
const writeList = (installInfos: object[]) => {
  const cipher = createCipheriv(
    'aes-256-cbc',
    Buffer.from(
      '8f4c9090ff0980b2ffe1db0afe1654422fe1ac7e0afa6aad5315e52e051a3d1b',
      'hex'
    ),
    Buffer.from('84efc4b836119c20419398c3f3f2bcef', 'hex')
  )
  return Buffer.concat([
    Buffer.alloc(64),
    cipher.update(JSON.stringify({ installInfos, schema: { version: 21 } })),
    cipher.final()
  ])
}

const manifest = (ids: string[], title: string) =>
  `<?xml version="1.0" encoding="utf-8"?><DiPManifest version="4.0"><contentIDs>${ids
    .map((id) => `<contentID>${id}</contentID>`)
    .join(
      ''
    )}</contentIDs><gameTitles><gameTitle locale="de_DE">Anders</gameTitle><gameTitle locale="en_US">${title}</gameTitle></gameTitles></DiPManifest>`

/** A field of a protobuf message */
const field = (id: number, value: Buffer | number | string) => {
  const number = (rest: number): number[] =>
    rest > 127 ? [(rest & 127) | 128, ...number(rest >>> 7)] : [rest]
  if (typeof value === 'number') {
    return Buffer.from([...number(id << 3), ...number(value)])
  }
  const content = Buffer.from(value)
  return Buffer.concat([
    Buffer.from([...number((id << 3) | 2), ...number(content.length)]),
    content
  ])
}

const BLACK_FLAG = `version: 2.0
root:
  name: Black Flag
  start_game:
    online:
      overlay_required: yes
      executables:
      - shortcut_name:
        description: Singleplayer
        path:
          relative: AC4BFSP.exe
      - shortcut_name:
        description: Multiplayer
        path:
          relative: AC4BFMP.exe
    offline:
      executables:
      - shortcut_name:
        description: Offline
`

test('names all ways to start a game of Ubisoft Connect', () => {
  expect(readLaunchNames(BLACK_FLAG)).toEqual(['Singleplayer', 'Multiplayer'])
  const programs = (...lines: string[]) =>
    `root:\r\n  start_game:\r\n    online:\r\n      executables:\r\n${lines
      .map((line) => `      ${line}\r\n`)
      .join(
        ''
      )}localizations:\r\n  default:\r\n    l1: Venice\r\n  de:\r\n    l1: Venedig\r\n`
  expect(
    readLaunchNames(
      programs(
        '- shortcut_name: l1',
        '  description: Game',
        '- shortcut_name: "Anno 1404"',
        '  description: Game',
        '- shortcut_name:',
        '  path:',
        '    relative: Editor.exe'
      )
    )
  ).toEqual(['Venice', 'Anno 1404', 'Editor.exe'])
  expect(readLaunchNames('root:\n  name: DLC\n')).toEqual([])
})

test('only finds installed games, without their DLCs', () => {
  const file = writeList([
    { baseInstallPath: '/games/Titanfall/', dlcSubPath: '' },
    { baseInstallPath: '/games/Titanfall/', dlcSubPath: '\\' },
    { baseInstallPath: '', dlcSubPath: '' },
    { baseInstallPath: '/games/NOX/' }
  ])
  expect(readList(file)).toEqual(['/games/Titanfall/', '/games/NOX/'])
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
    return { baseInstallPath: folder, dlcSubPath: '' }
  }

  const setList = (content: Buffer) =>
    writeFileSync(join(root, 'EA Desktop', LIST, 'IS'), content)

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ea-'))
    mkdirSync(join(root, 'EA Desktop', LIST), { recursive: true })
    process.env.ProgramData = root
    mockGames = []
    mockSend.mockReset()
    mockCover.mockReset().mockResolvedValue('https://cover')
  })
  afterEach(() => {
    delete process.env.ProgramData
    delete process.env.LOCALAPPDATA
    rmSync(root, { recursive: true })
  })

  test('has the games with a link for the EA app, and keeps their covers', async () => {
    setList(
      writeList([
        addGame('Bejeweled 3', manifest(['71715', '71715_pc'], 'Bejeweled® 3')),
        addGame('Unknown'),
        { baseInstallPath: join(root, 'Removed') }
      ])
    )
    const manager = new ExternalLibraryManager('ea')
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

    setList(writeList([]))
    await manager.refresh()
    expect(mockGames).toEqual([])
  })

  test('stays when the list cannot be read', async () => {
    mockGames = [{ app_name: 'ea_1' } as GameInfo]
    setList(Buffer.alloc(80))
    await new ExternalLibraryManager('ea').refresh()
    expect(mockGames).toHaveLength(1)
  })

  test('has the games of Ubisoft Connect, named after their folders', async () => {
    const answer = (code: number | null, stdout: string) =>
      jest
        .mocked(execFile)
        .mockImplementationOnce(((
          ...args: [unknown, unknown, unknown, (...result: unknown[]) => void]
        ) =>
          args[3](code && { code }, { stdout })) as unknown as typeof execFile)
    const registry =
      'HKEY_LOCAL_MACHINE\\SOFTWARE\\Ubisoft\\Launcher\\Installs\\'
    const line = (id: number, folder: string) =>
      `\r\n${registry}${id}\r\n    InstallDir    REG_SZ    ${root}/${folder}\r\n`
    addGame('WATCH_DOGS2')
    addGame('Assassin’s Creed® Unity')
    answer(
      null,
      line(2688, 'WATCH_DOGS2/') +
        line(720, 'Assassin’s Creed® Unity') +
        line(4, 'Removed/')
    )
    // Its file about all games is encrypted
    const key = randomBytes(32)
    const nonce = randomBytes(12)
    const keyId = '0640adc5590d47b6a556f0d2e5dcd4e0'
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    const content = Buffer.concat([
      cipher.update(
        field(
          1,
          Buffer.concat([field(1, 2688), field(2, 2688), field(3, BLACK_FLAG)])
        )
      ),
      cipher.final()
    ])
    const header = Buffer.concat([
      field(1, 1),
      field(2, keyId),
      field(3, nonce),
      field(4, cipher.getAuthTag())
    ])
    const local = join(root, 'Ubisoft Game Launcher')
    mkdirSync(join(local, 'cache', 'configuration'), { recursive: true })
    mkdirSync(join(local, 'store'))
    writeFileSync(join(local, 'store', `${keyId}.bin`), key)
    writeFileSync(
      join(local, 'cache', 'configuration', 'configurations.vdat'),
      field(
        1,
        Buffer.concat([
          field(
            1,
            Buffer.concat([field(1, 1), field(2, header), field(3, '')])
          ),
          field(2, content)
        ])
      )
    )
    process.env.LOCALAPPDATA = root

    const manager = new ExternalLibraryManager('ubisoft')
    await manager.init()
    expect(mockGames).toEqual([
      expect.objectContaining({
        runner: 'ubisoft',
        app_name: 'ubisoft_2688',
        title: 'WATCH DOGS 2',
        launchUrl: 'uplay://launch/2688/0'
      }),
      expect.objectContaining({ title: "Assassin's Creed Unity" })
    ])
    expect(manager.getLaunchOptions('ubisoft_2688')).toEqual([
      { name: 'Singleplayer', parameters: '0' },
      { name: 'Multiplayer', parameters: '1' }
    ])
    expect(manager.getLaunchOptions('ubisoft_720')).toEqual([])

    answer(5, '')
    await manager.refresh()
    expect(mockGames).toHaveLength(2)
    // Windows says this when Ubisoft Connect or all of its games are gone
    answer(1, '')
    await manager.refresh()
    expect(mockGames).toEqual([])
  })
})
