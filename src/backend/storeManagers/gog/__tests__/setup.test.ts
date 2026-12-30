/** What runs after a Windows game of GOG was installed, on Windows and Linux */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'

const mockEnvironment = { isWindows: true }
const mockPaths = { gogdlConfigPath: '', gogRedistPath: '', gogSupportPath: '' }
let mockInfo: { title: string; install: Record<string, unknown> }

jest.mock('backend/logger')
jest.mock('backend/constants/environment', () => mockEnvironment)
jest.mock('../constants', () => mockPaths)
jest.mock('../redist', () => ({
  getManifestDependencies: ({ dependencies }: { dependencies?: string[] }) =>
    dependencies ?? [],
  isRedistNeeded: jest.fn(),
  rememberRedist: jest.fn(),
  removeUsedRedists: jest.fn(),
  updateRedist: jest.fn()
}))
jest.mock('../../../utils', () => ({
  sendGameStatusUpdate: jest.fn(),
  startWindowsProcess: jest.fn()
}))
jest.mock('../../../game_config', () => ({
  getGameSettings: () => ({})
}))
jest.mock('../../../launcher', () => ({
  getWinePath: async ({ path }: { path: string }) =>
    Promise.resolve(`Z:${path.replaceAll('/', '\\')}`),
  prepareWineSetup: jest.fn(),
  runWineCommand: jest.fn()
}))
jest.mock('../..', () => ({
  libraryManagerMap: { gog: { getGameInfo: () => mockInfo } }
}))

import { prepareWineSetup, runWineCommand } from '../../../launcher'
import { sendGameStatusUpdate, startWindowsProcess } from '../../../utils'
import {
  isRedistNeeded,
  rememberRedist,
  removeUsedRedists,
  updateRedist
} from '../redist'
import setup from '../setup'

let folder: string
const write = (path: string, content: unknown = '') => {
  mkdirSync(dirname(join(folder, path)), { recursive: true })
  writeFileSync(
    join(folder, path),
    typeof content === 'string' ? content : JSON.stringify(content)
  )
}
/** The commands without the path of the test */
const commands = () =>
  (mockEnvironment.isWindows
    ? jest
        .mocked(startWindowsProcess)
        .mock.calls.map(([exe, args]) => [exe, ...args])
    : jest
        .mocked(runWineCommand)
        .mock.calls.map(([{ commandParts }]) => commandParts)
  ).map((parts) =>
    parts
      .join(' ')
      .replaceAll(folder, '$')
      .replaceAll(folder.replaceAll('/', '\\'), '$')
  )

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'zero-gog-setup-'))
  Object.assign(mockPaths, {
    gogdlConfigPath: join(folder, 'config'),
    gogRedistPath: join(folder, 'redist'),
    gogSupportPath: join(folder, 'support')
  })
  mockEnvironment.isWindows = true
  mockInfo = {
    title: 'Game',
    install: {
      platform: 'windows',
      install_path: join(folder, 'Game'),
      version: '1.0',
      buildId: 'b1',
      language: 'de-DE',
      installedDLCs: ['2']
    }
  }
  jest.mocked(prepareWineSetup).mockResolvedValue(true)
  jest.mocked(isRedistNeeded).mockReturnValue(true)
  jest.mocked(startWindowsProcess).mockResolvedValue({ code: 0 } as never)
  jest.mocked(runWineCommand).mockResolvedValue({ code: 0 } as never)
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const version2 = (more: object = {}) =>
  write('config/manifests/1', {
    version: 2,
    products: [
      { productId: '1', temp_executable: 'one.exe' },
      { productId: '2', temp_executable: 'two.exe' },
      { productId: '3', temp_executable: 'three.exe' }
    ],
    ...more
  })

it('runs the script of the game and of its installed DLCs', async () => {
  version2()
  await setup('1')
  const common = (id: string) =>
    `/VERYSILENT /DIR=$/Game /Language=german /LANG=german /ProductId=${id} /galaxyclient /buildId=b1 /versionName=1.0 /lang-code=de-DE /nodesktopshorctut /nodesktopshortcut`
  expect(commands()).toEqual([
    `$/support/1/1/one.exe ${common('1')}`,
    `$/support/1/2/two.exe ${common('2')}`
  ])
  expect(startWindowsProcess).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    { asAdmin: true, cwd: join(folder, 'Game') }
  )
  expect(sendGameStatusUpdate).toHaveBeenCalledWith(
    expect.objectContaining({ status: 'redist', context: 'GOG' })
  )
})

it('uses the script interpreter if the game asks for it', async () => {
  version2({ scriptInterpreter: true })
  await setup('1')
  expect(commands()).toEqual([])

  write('redist/__redist/ISI/scriptinterpreter.exe')
  await setup('1')
  expect(commands()).toHaveLength(2)
  expect(commands()[1]).toMatch(
    /^\$\/redist\/__redist\/ISI\/scriptinterpreter\.exe .*\/ProductId=2 .*\/supportDir=\$\/support\/1/
  )
})

it('runs the scripts of old games in the right language', async () => {
  const command = (executable: string, ...languages: string[]) => ({
    languages,
    gameID: '1',
    executable
  })
  write('config/manifests/1', {
    version: 1,
    product: {
      timestamp: 7,
      support_commands: [
        command('en.exe', 'English'),
        command('de.exe', 'German'),
        command('code.exe', 'de-DE'),
        command('all.exe', 'Neutral')
      ]
    }
  })
  await setup('1')
  // Without its files there is nothing to run
  expect(commands()).toEqual([])

  mkdirSync(join(folder, 'support', '1'), { recursive: true })
  await setup('1')
  expect(commands().map((line) => /(\w+)\.exe/.exec(line)![1])).toEqual([
    'de',
    'code',
    'all'
  ])
  expect(commands()[0]).toContain('/buildId=7')
})

it('gives Wine the paths it knows', async () => {
  mockEnvironment.isWindows = false
  version2()
  await setup('1')
  expect(commands()[0]).toContain('/DIR=Z:$\\Game ')
  expect(startWindowsProcess).not.toHaveBeenCalled()
  expect(rememberRedist).not.toHaveBeenCalled()

  jest.mocked(runWineCommand).mockClear()
  jest.mocked(prepareWineSetup).mockResolvedValue(false)
  await setup('1')
  expect(commands()).toEqual([])
})

it.each([
  ['a game of another system', () => (mockInfo.install['platform'] = 'linux')],
  ['no manifest', () => rmSync(join(folder, 'config'), { recursive: true })],
  ['a broken manifest', () => write('config/manifests/1', '{')]
])('runs nothing with %s', async (_name, change) => {
  version2()
  change()
  await setup('1')
  expect(commands()).toEqual([])
})

describe('redistributables', () => {
  const depot = (
    dependencyId: string,
    path = `__redist/${dependencyId}.exe`
  ) => ({
    dependencyId,
    manifest: `m-${dependencyId}`,
    readableName: `Name ${dependencyId}`,
    executable: { path, arguments: '/q "a b"' }
  })

  beforeEach(() => {
    version2({
      products: [],
      dependencies: ['DirectX', 'PHYSXLEGACY', 'OPENAL', 'new']
    })
    write('redist/.gogdl-redist-manifest', {
      depots: [
        depot('DirectX'),
        depot('PHYSXLEGACY'),
        depot('OPENAL', ''),
        depot('unused')
      ]
    })
    write('redist/__redist/DirectX.exe')
    write('redist/__redist/PHYSXLEGACY.exe')
  })

  it('installs those of the game', async () => {
    await setup('1')
    expect(commands()).toEqual([
      '$/redist/__redist/DirectX.exe /q a b',
      'msiexec /i $/redist/__redist/PHYSXLEGACY.exe /q a b /qb'
    ])
    expect(updateRedist).not.toHaveBeenCalled()
    expect(jest.mocked(rememberRedist).mock.calls).toEqual([
      ['DirectX', 'm-DirectX'],
      ['PHYSXLEGACY', 'm-PHYSXLEGACY']
    ])
    expect(removeUsedRedists).toHaveBeenCalledWith('1')
    expect(sendGameStatusUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ context: 'Name PHYSXLEGACY' })
    )
  })

  it.each([
    [0, true],
    [1638, true],
    [1641, true],
    [3010, true],
    [1, false],
    [1603, false],
    [null, false]
  ])('exit code %s means installed: %s', async (code, isInstalled) => {
    jest.mocked(startWindowsProcess).mockResolvedValue({ code } as never)
    await setup('1')
    expect(rememberRedist).toHaveBeenCalledTimes(isInstalled ? 2 : 0)
  })

  it('downloads missing ones first', async () => {
    rmSync(join(folder, 'redist', '__redist', 'DirectX.exe'))
    await setup('1')
    expect(updateRedist).toHaveBeenCalledWith(['ISI', 'DirectX', 'PHYSXLEGACY'])
  })

  it('installs none twice, and none after an update', async () => {
    jest.mocked(isRedistNeeded).mockReturnValue(false)
    await setup('1')
    jest.mocked(isRedistNeeded).mockReturnValue(true)
    await setup('1', undefined, false)
    expect(commands()).toEqual([])
  })
})
