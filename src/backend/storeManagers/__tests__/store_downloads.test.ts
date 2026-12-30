/**
 * Installs games of the stores without a program of their own from a local web
 * server, with real archives and installers, and looks at what stays behind
 * when something fails.
 */
jest.mock('backend/config')
jest.mock('backend/game_config')
jest.mock('backend/logger')
jest.mock('backend/ipc')
jest.mock('backend/dialog')
jest.mock('backend/steamgrid')
jest.mock('backend/shortcuts/shortcuts')
jest.mock('backend/shortcuts/nonesteamgame/nonesteamgame')
jest.mock('../humble_bundle/api')
jest.mock('backend/constants/environment', () => ({
  ...jest.requireActual<object>('backend/constants/environment'),
  isWindows: false,
  isMac: false,
  isLinux: true
}))

import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { createServer, type RequestListener, type Server } from 'http'
import type { AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { getGameSettings } from 'backend/game_config'
import { createGameLogWriter } from 'backend/logger'
import { sendFrontendMessage } from 'backend/ipc'
import { callAbortController } from 'backend/utils/aborthandler'
import { libraryManagerMap } from '..'
import { installedGamesStore } from '../zoom/electronStores'
import * as humbleApi from '../humble_bundle/api'
import {
  getInstalled,
  refreshLibrary,
  removeInstalled
} from '../humble_bundle/library_state'
import type { InstallArgs, InstallPlatform } from 'common/types'

const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0])

let folder: string
let server: Server
let answer: RequestListener
let requests: string[]

const url = (path: string) =>
  `http://127.0.0.1:${(server.address() as AddressInfo).port}/${path}`

/** An archive with these files, `args` packs the folder `.` into the target */
function archive(
  files: Record<string, string | Buffer>,
  ending = 'tar.xz',
  [program, ...args] = ['tar', '-cJf']
): Buffer {
  const source = mkdtempSync(join(folder, 'source-'))
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(source, name), content, { mode: 0o755 })
  }
  const target = `${source}.${ending}`
  execFileSync(program, [...args, target, '.'], {
    cwd: source,
    stdio: 'ignore'
  })
  return readFileSync(target)
}

const send =
  (content: Buffer | string): RequestListener =>
  (_request, response) =>
    response.end(content)

/** Ends the connection in the middle of the file */
const breakOff: RequestListener = (_request, response) => {
  response.writeHead(200, { 'content-length': '1000' })
  response.write('only the start', () => response.destroy())
}

/** Sends the start of the file and nothing more */
const stall =
  (onStart: () => void): RequestListener =>
  (_request, response) => {
    response.writeHead(200, { 'content-length': '1000' })
    response.write('only the start', onStart)
  }

/** What the interface was told about the game */
const messages = (channel: string) =>
  jest
    .mocked(sendFrontendMessage)
    .mock.calls.filter(([name]) => name === channel)
    .map(([, payload]) => payload)

/** Sends half of 2 MB, and the rest after a while */
const slowly: RequestListener = (_request, response) => {
  const half = Buffer.alloc(1024 ** 2)
  response.writeHead(200, { 'content-length': `${2 * half.length}` })
  response.write(half)
  setTimeout(() => {
    response.write(half.subarray(1))
    setTimeout(() => response.end('x'), 600)
  }, 600)
}

/** Wine, which runs `script` in place of the installer */
function fakeWine(script: string) {
  const bin = join(folder, 'wine')
  const winePrefix = join(folder, 'prefix')
  mkdirSync(join(winePrefix, 'dosdevices'), { recursive: true })
  mkdirSync(join(winePrefix, 'drive_c'), { recursive: true })
  for (const file of ['system.reg', 'user.reg', 'userdef.reg']) {
    writeFileSync(join(winePrefix, file), '')
  }
  const wineserver = join(folder, 'wineserver')
  writeFileSync(bin, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  writeFileSync(wineserver, '#!/bin/sh\n', { mode: 0o755 })
  jest.mocked(getGameSettings).mockResolvedValue({
    winePrefix,
    wineVersion: { type: 'wine', name: 'Wine', bin, wineserver },
    enviromentOptions: [],
    wrapperOptions: []
  } as never)
}

beforeAll((done) => {
  server = createServer((request, response) => {
    requests.push(request.url!)
    answer(request, response)
  }).listen(0, '127.0.0.1', done)
})
afterAll((done) => {
  server.closeAllConnections()
  server.close(done)
})
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'zero-downloads-'))
  requests = []
  jest
    .mocked(createGameLogWriter)
    .mockResolvedValue({ logInfo: jest.fn(), writeString: jest.fn() } as never)
  fakeWine('')
})
afterEach(() => {
  jest.restoreAllMocks()
  rmSync(folder, { recursive: true, force: true })
})

const args = (platformToInstall: InstallPlatform) =>
  ({ path: folder, platformToInstall }) as InstallArgs

describe('zoom', () => {
  const installed = () => installedGamesStore.get('installed', [])[0]
  const downloads = () => join(folder, '.zoom-download-game')

  function prepare(...names: string[]) {
    installedGamesStore.set('installed', [])
    const manager = libraryManagerMap.zoom
    manager.refreshInstalled()
    const info = {
      app_name: 'game',
      runner: 'zoom' as const,
      title: 'My Game',
      folder_name: 'My Game',
      art_cover: '',
      art_square: '',
      canRunOffline: true,
      is_installed: false,
      install: {}
    }
    jest.spyOn(manager, 'getGameInfo').mockImplementation(() => info)
    const files = names.map((name) => ({
      id: name,
      name,
      filename: name,
      url: url(name),
      size: '1 KB',
      total_size: 1024
    }))
    jest.spyOn(manager, 'getFiles').mockResolvedValue({
      game: files.filter(({ name }) => name !== 'manual.pdf'),
      extras: files.filter(({ name }) => name === 'manual.pdf')
    })
    return manager.getGame('game')
  }

  test('installs an archive', async () => {
    const game = prepare('game.tar.xz')
    answer = send(archive({ 'start.sh': '#!/bin/sh' }))

    expect(await game.install(args('linux'))).toEqual({ status: 'done' })

    const install_path = join(folder, 'My Game')
    expect(installed()).toMatchObject({
      appName: 'game',
      platform: 'linux',
      install_path,
      executable: join(install_path, 'start.sh')
    })
    expect(existsSync(downloads())).toBe(false)
  })

  test('reports an archive which is damaged at its end', async () => {
    const game = prepare('game.tar.xz')
    const whole = archive({
      'start.sh': '#!/bin/sh',
      // Does not get smaller, so the start is unpacked before the error
      zdata: Buffer.from(
        Array.from({ length: 400_000 }, (_, i) => (i * i * 7919) % 251)
      )
    })
    answer = send(whole.subarray(0, whole.length - 200))

    expect(await game.install(args('linux'))).toEqual({
      status: 'error',
      error: expect.stringMatching(/^Installer execution failed/) as string
    })
    expect(installed()).toBeUndefined()
  })

  test('reports an archive without a start script', async () => {
    const game = prepare('game.tar.xz')
    answer = send(archive({ readme: '' }))
    expect(await game.install(args('linux'))).toEqual({
      status: 'error',
      error: 'Could not find start.sh after installing the selected files'
    })
    expect(installed()).toBeUndefined()
  })

  test('shows the progress', async () => {
    const game = prepare('setup.exe')
    answer = slowly
    await game.install(args('windows'))
    const progress = messages('progressUpdate')
    expect(progress.length).toBeGreaterThan(0)
    expect(progress.at(-1)).toMatchObject({
      appName: 'game',
      runner: 'zoom',
      status: 'installing',
      progress: { bytes: 2, percent: 100 }
    })
  })

  test('gives the installer the folder and no questions', async () => {
    const game = prepare('setup.exe')
    answer = send('installer')
    fakeWine(
      `printf '%s\\n' "$@" > '${folder}/arguments'; cp '${downloads()}/zoom_installer.inf' '${folder}/inf'`
    )
    await game.install(args('windows'))
    const lines = readFileSync(join(folder, 'arguments'), 'utf-8').split('\n')
    expect(lines).toEqual(
      expect.arrayContaining([
        join(downloads(), 'setup.exe'),
        '/NORESTART',
        '/NOICONS',
        '/SP-',
        `/DIR=Z:${join(folder, 'My Game').replaceAll('/', '\\')}`
      ])
    )
    expect(readFileSync(join(folder, 'inf'), 'utf-8')).toContain(
      'DisableReadyPage=yes'
    )
  })

  test('reports a failed Linux installer', async () => {
    const game = prepare('game.sh')
    answer = send('#!/bin/sh\ntouch start.sh\nexit 3')
    expect(await game.install(args('linux'))).toEqual({
      status: 'error',
      error: 'Installer execution failed: exit code 3'
    })
    expect(installed()).toBeUndefined()
  })

  test('runs a Windows installer with Wine', async () => {
    const game = prepare('setup.exe')
    answer = send('installer')
    fakeWine(`touch '${folder}/My Game/mygame.exe' '${folder}/My Game/a.exe'`)
    expect(await game.install(args('windows'))).toEqual({ status: 'done' })
    expect(installed()).toMatchObject({
      platform: 'windows',
      executable: 'mygame.exe'
    })
  })

  test('reports a failed Windows installer', async () => {
    const game = prepare('setup.exe')
    answer = send('installer')
    fakeWine(`touch '${folder}/My Game/mygame.exe'; exit 5`)
    expect(await game.install(args('windows'))).toEqual({
      status: 'error',
      error: 'Installer execution failed: exit code 5'
    })
    expect(installed()).toBeUndefined()
  })

  test('reports a Windows installer which crashed', async () => {
    const game = prepare('setup.exe')
    answer = send('installer')
    fakeWine(`touch '${folder}/My Game/mygame.exe'; kill -9 $$`)
    expect((await game.install(args('windows'))).status).toBe('error')
    expect(installed()).toBeUndefined()
  })

  test('reports a Wine which can not be used', async () => {
    const game = prepare('setup.exe')
    answer = send('installer')
    rmSync(join(folder, 'wine'))
    expect(await game.install(args('windows'))).toEqual({
      status: 'error',
      error: 'Installer execution failed: Invalid wine'
    })
    expect(installed()).toBeUndefined()
  })

  test('stops after the first installer that fails', async () => {
    const game = prepare('one.exe', 'two.exe')
    answer = send('installer')
    fakeWine(
      `echo run >> '${folder}/runs'; touch '${folder}/My Game/mygame.exe'; exit 5`
    )
    expect((await game.install(args('windows'))).status).toBe('error')
    expect(readFileSync(join(folder, 'runs'), 'utf-8')).toBe('run\n')

    fakeWine(
      `echo run >> '${folder}/runs'; touch '${folder}/My Game/mygame.exe'`
    )
    expect((await game.install(args('windows'))).status).toBe('done')
    expect(readFileSync(join(folder, 'runs'), 'utf-8')).toBe('run\n'.repeat(3))
  })

  test('keeps nothing of a broken download, the next one starts over', async () => {
    const game = prepare('game.tar.xz')
    answer = breakOff
    expect(await game.install(args('linux'))).toEqual({
      status: 'error',
      error: expect.stringMatching(/^Failed to download game.tar.xz/) as string
    })
    expect(readdirSync(downloads())).toEqual([])

    answer = send(archive({ 'start.sh': '#!/bin/sh' }))
    expect(await game.install(args('linux'))).toEqual({ status: 'done' })
  })

  test('continues after the files which are complete', async () => {
    const game = prepare('base.tar.xz', 'patch.tar.xz')
    const base = archive({ 'start.sh': '#!/bin/sh' })
    answer = (request, response) =>
      (request.url === '/base.tar.xz' ? send(base) : breakOff)(
        request,
        response
      )
    expect((await game.install(args('linux'))).status).toBe('error')

    answer = send(archive({ patch: '' }))
    expect(await game.install(args('linux'))).toEqual({ status: 'done' })
    expect(requests).toEqual(['/base.tar.xz', '/patch.tar.xz', '/patch.tar.xz'])
  })

  test('installs without an extra which is not there', async () => {
    const game = prepare('game.tar.xz', 'manual.pdf')
    const content = archive({ 'start.sh': '#!/bin/sh' })
    answer = (request, response) =>
      request.url === '/manual.pdf'
        ? response.writeHead(404).end()
        : response.end(content)
    const result = await game.install({
      ...args('linux'),
      zoomFileIds: ['game.tar.xz', 'manual.pdf']
    })
    expect(result).toEqual({ status: 'done' })
  })

  test('can be canceled', async () => {
    const game = prepare('game.tar.xz')
    answer = stall(() => setTimeout(() => callAbortController('game'), 50))
    expect(await game.install(args('linux'))).toEqual({ status: 'abort' })
    expect(readdirSync(downloads())).toEqual([])
    expect(installed()).toBeUndefined()
  })
})

describe('humble', () => {
  const game = () => libraryManagerMap['humble-bundle'].getGame('game')
  const path = () => join(folder, 'game')

  /** What the web page of the game offers */
  async function offer(file: string, content: Buffer | string, md5?: string) {
    jest.mocked(humbleApi.fetchItemDownloads).mockResolvedValue([
      {
        key: 'key',
        platform: file.endsWith('.exe') ? 'windows' : 'linux',
        downloadStruct: [
          {
            name: file,
            fileSize: 1,
            md5: md5 ?? createHash('md5').update(content).digest('hex'),
            url: { web: file }
          }
        ]
      }
    ])
    jest
      .mocked(humbleApi.fetchSignedUrls)
      .mockResolvedValue({ product: { key: { [file]: url(file) } } })
    answer = send(content)
  }

  beforeEach(async () => {
    removeInstalled('game')
    jest.mocked(humbleApi.fetchLibraryItems).mockResolvedValue([
      {
        id: 'id',
        contentId: 'game',
        title: 'My Game',
        type: 'download_drm_free',
        deliveryMethods: ['download'],
        downloads: []
      }
    ])
    await offer('game.exe', 'listed')
    await refreshLibrary()
  })

  test('installs an archive', async () => {
    const content = archive({ mygame: ELF })
    await offer('game.tar.xz', content)
    await refreshLibrary()

    expect(await game().install(args('linux'))).toEqual({ status: 'done' })

    expect(getInstalled('game')).toMatchObject({
      install_path: path(),
      platform: 'linux',
      executable: join(path(), 'mygame'),
      md5: createHash('md5').update(content).digest('hex')
    })
    expect(existsSync(join(folder, '.zero-downloads'))).toBe(false)
  })

  test('takes the file which is offered now, not the one of the last refresh', async () => {
    await offer('newer.exe', 'newer')
    fakeWine(`touch '${folder}/game/mygame.exe'`)
    expect(await game().install(args('Windows'))).toEqual({ status: 'done' })
    expect(messages('gameStatusUpdate')).toEqual([
      expect.objectContaining({ status: 'installing', folder: path() }),
      expect.objectContaining({ status: 'done', runner: 'humble-bundle' })
    ])
    expect(requests).toEqual(['/newer.exe'])
  })

  test.each([
    ['another checksum', () => offer('game.exe', 'content', 'f'.repeat(32))],
    [
      'a broken connection',
      async () => {
        await offer('game.exe', 'content')
        answer = breakOff
      }
    ],
    [
      'no link',
      async () => {
        await offer('game.exe', 'content')
        jest.mocked(humbleApi.fetchSignedUrls).mockResolvedValue({})
      }
    ],
    [
      'a failed installer',
      async () => {
        await offer('game.exe', 'content')
        fakeWine(`touch '${folder}/game/mygame.exe'; exit 5`)
      }
    ],
    [
      'a crashed installer',
      async () => {
        await offer('game.exe', 'content')
        fakeWine(`touch '${folder}/game/mygame.exe'; kill -9 $$`)
      }
    ],
    [
      'a missing Wine',
      async () => {
        await offer('game.exe', 'content')
        rmSync(join(folder, 'wine'))
      }
    ]
  ])('fails with %s', async (_name, prepareFailure) => {
    await prepareFailure()
    const result = await game().install(args('Windows'))
    expect(result).toEqual({
      status: 'error',
      error: expect.stringMatching(/./) as string
    })
    expect(messages('gameStatusUpdate').at(-1)).toMatchObject({
      status: 'error'
    })
    expect(getInstalled('game')).toBeUndefined()
    expect(existsSync(join(folder, '.zero-downloads'))).toBe(false)
  })

  test('shows the progress', async () => {
    const content = Buffer.concat([
      Buffer.alloc(2 * 1024 ** 2 - 1),
      Buffer.from('x')
    ])
    await offer('game.exe', content)
    answer = slowly
    fakeWine(`touch '${folder}/game/mygame.exe'`)
    expect(await game().install(args('Windows'))).toEqual({ status: 'done' })
    const progress = messages('progressUpdate')
    expect(progress.length).toBeGreaterThan(0)
    expect(progress.at(-1)).toMatchObject({
      appName: 'game',
      runner: 'humble-bundle',
      status: 'installing',
      progress: { bytes: 2, percent: 100, folder: path() }
    })
  })

  test.each<[string, () => Buffer | string]>([
    ['game.tar', () => archive({ mygame: ELF }, 'tar', ['tar', '-cf'])],
    ['game.tar.gz', () => archive({ mygame: ELF }, 'gz', ['tar', '-czf'])],
    ['game.tar.bz2', () => archive({ mygame: ELF }, 'bz2', ['tar', '-cjf'])],
    ['game.zip', () => archive({ mygame: ELF }, 'zip', ['zip', '-qr'])],
    // Known by its content
    ['game', () => archive({ mygame: ELF }, 'zip', ['zip', '-qr'])],
    ['mygame.AppImage', () => ELF],
    ['mygame.bin', () => ELF],
    [
      'game.sh',
      () => `#!/bin/sh
[ "$1 $2 $3" = '--noprompt --i-agree-to-all-licenses --destination' ] || exit 1
printf '\\177ELF1234' > "$4/mygame"; chmod +x "$4/mygame"`
    ]
  ])('installs %s', async (file, content) => {
    await offer(file, content())
    await refreshLibrary()
    expect(await game().install(args('linux'))).toEqual({ status: 'done' })
    const { executable } = getInstalled('game')!
    expect(executable).toMatch(/\/game\/mygame/)
    expect(readFileSync(executable!).subarray(0, 4)).toEqual(ELF.subarray(0, 4))
    expect(statSync(executable!).mode & 0o111).toBe(0o111)
  })

  test('installs the files of a Debian package', async () => {
    const source = join(folder, 'package')
    mkdirSync(join(source, 'DEBIAN'), { recursive: true })
    mkdirSync(join(source, 'opt'))
    writeFileSync(
      join(source, 'DEBIAN', 'control'),
      'Package: mygame\nVersion: 1\nArchitecture: all\nMaintainer: a <a@a>\nDescription: a\n'
    )
    writeFileSync(join(source, 'opt', 'mygame'), ELF, { mode: 0o755 })
    execFileSync('dpkg-deb', ['-b', source, `${source}.deb`])
    await offer('game.deb', readFileSync(`${source}.deb`))
    await refreshLibrary()
    expect(await game().install(args('linux'))).toEqual({ status: 'done' })
    expect(getInstalled('game')!.executable).toBe(join(path(), 'opt', 'mygame'))
  })

  test.each([
    ['game.rpm', /RPM packages are not supported/],
    ['game.xyz', /Unsupported Humble download type: .xyz/],
    ['game.zip', /./],
    ['game.sh', /exited with code 4/]
  ])('reports that %s can not be installed', async (file, error) => {
    await offer(file, file.endsWith('.sh') ? '#!/bin/sh\nexit 4' : 'broken')
    await refreshLibrary()
    expect(await game().install(args('linux'))).toEqual({
      status: 'error',
      error: expect.stringMatching(error) as string
    })
    expect(getInstalled('game')).toBeUndefined()
  })

  test.each([
    [
      'game.exe',
      'Program Files',
      /game\.exe \/SILENT \/DIR=Z:\\\S+ \/NOICONS$/
    ],
    ['game.msi', 'Program Files (x86)', /^msiexec \/i Z:\\\S+\.msi \/passive/]
  ])(
    'moves the game if %s puts it into another folder',
    async (file, programs, command) => {
      await offer(file, 'installer')
      const target = `${folder}/prefix/drive_c/${programs}/My Game`
      fakeWine(
        `printf '%s' "$*" > '${folder}/arguments'; mkdir -p '${target}'; touch '${target}/mygame.exe'`
      )
      mkdirSync(join(target, '..', 'Older'), { recursive: true })
      jest.mocked(humbleApi.fetchItemDownloads).mockResolvedValue(
        (await humbleApi.fetchItemDownloads('id')).map((item) => ({
          ...item,
          platform: 'windows' as const
        }))
      )
      await refreshLibrary()

      expect(await game().install(args('Windows'))).toEqual({ status: 'done' })

      expect(readFileSync(join(folder, 'arguments'), 'utf-8')).toMatch(command)
      expect(getInstalled('game')!.executable).toBe(join(path(), 'mygame.exe'))
      expect(existsSync(target)).toBe(false)
      expect(existsSync(join(target, '..', 'Older'))).toBe(true)
    }
  )

  test('an installer that installs nothing has failed', async () => {
    await offer('game.exe', 'installer')
    fakeWine('')
    expect((await game().install(args('Windows'))).status).toBe('error')
    expect(getInstalled('game')).toBeUndefined()
  })

  test('a failed update keeps the old game', async () => {
    fakeWine(`echo old > '${folder}/game/mygame.exe'`)
    expect(await game().install(args('Windows'))).toEqual({ status: 'done' })
    const before = getInstalled('game')

    await offer('game.exe', 'version 2')
    fakeWine(`echo new > '${folder}/game/mygame.exe'; exit 5`)
    expect((await game().update()).status).toBe('error')

    expect(readFileSync(join(path(), 'mygame.exe'), 'utf-8')).toBe('old\n')
    expect(getInstalled('game')).toEqual(before)
    expect(existsSync(`${path()}.old`)).toBe(false)
  })

  test('can be canceled', async () => {
    await offer('game.exe', 'content')
    answer = stall(() => setTimeout(() => callAbortController('game'), 50))
    expect(await game().install(args('Windows'))).toEqual({ status: 'abort' })
    expect(getInstalled('game')).toBeUndefined()
    expect(existsSync(join(folder, '.zero-downloads'))).toBe(false)
  })
})
