import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'graceful-fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import {
  SIDELOAD_PRESETS,
  getPresetInstallerArgs,
  getSideloadPreset,
  getSideloadPresetAppName,
  getSideloadPresetLaunchArgs,
  getSideloadPresetLaunchEnv,
  getSideloadPresetPlatform
} from 'common/sideload_presets'
import {
  getPresetCandidatePaths,
  getPresetSearchRoots,
  getPresetWinePrefix
} from 'backend/storeManagers/sideload/presets'
import {
  macRootOf,
  replacePathPrefix,
  rootOf,
  sortHeroicFolder
} from '../constants/portable'
import {
  httpStatus,
  summarizeError,
  normalizeTitle,
  pickBestTitleMatch
} from '../utils/text'
import { withTimeout } from '../utils/with_timeout'

const publicPresetsFolder = resolve(__dirname, '../../..', 'public', 'presets')

function normalize(path: string) {
  return path.replaceAll('\\', '/')
}

describe('rootOf', () => {
  it.each([
    ['/Zero/zero_files', '/Zero'],
    ['/Zero', '/Zero'],
    ['/zero_files/Zero', '/zero_files/Zero']
  ])('finds the folder of the data for %s', (program, root) => {
    expect(rootOf(program)).toBe(root)
  })

  it.each([
    ['/Volumes/USB/Zero/Zero.app/Contents/MacOS', '/Volumes/USB/Zero'],
    ['/Applications/Zero.app/Contents/MacOS', '/Users/me/data/Zero']
  ])('finds the folder of the data on macOS for %s', (program, root) => {
    expect(macRootOf(program, '/Users/me/data')).toBe(root)
  })
})

describe('sideload preset catalog', () => {
  it('has unique ids', () => {
    const ids = SIDELOAD_PRESETS.map((preset) => preset.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('ships the bundled artwork for every preset', () => {
    for (const preset of SIDELOAD_PRESETS) {
      expect(existsSync(join(publicPresetsFolder, preset.artwork.square))).toBe(
        true
      )
      expect(existsSync(join(publicPresetsFolder, preset.artwork.hero))).toBe(
        true
      )
    }
  })

  it('only points launcher installers to HTTPS and executable files', () => {
    for (const preset of SIDELOAD_PRESETS) {
      if (!preset.launcher) {
        continue
      }
      expect(preset.launcher.installer.url).toMatch(/^https:\/\//)
      expect(preset.launcher.installer.fileName).toMatch(/\.exe$/)
      expect(preset.launcher.exeCandidates.length).toBeGreaterThan(0)
    }
  })

  it('only gives web presets a browser URL', () => {
    for (const preset of SIDELOAD_PRESETS) {
      if (preset.kind === 'web') {
        expect(preset.web?.url).toMatch(/^https:\/\//)
        expect(preset.launcher).toBeUndefined()
      } else {
        expect(preset.launcher).toBeDefined()
        expect(preset.web).toBeUndefined()
      }
    }
  })

  it('only advertises silent installs where the vendor supports them', () => {
    const ea = getSideloadPreset('ea-app')
    const ubisoft = getSideloadPreset('ubisoft-connect')
    const battlenet = getSideloadPreset('battlenet')

    expect(ea?.launcher?.installer.silentArgs).toBeUndefined()
    expect(ubisoft?.launcher?.installer.silentArgs).toEqual(['/S'])
    expect(battlenet?.launcher?.installer.silentArgs).toBeUndefined()
    expect(battlenet?.launcher?.installer.env?.WINE_SIMULATE_WRITECOPY).toBe(
      '1'
    )
  })

  it('uses silent args only when the preset supports them', () => {
    const ubisoft = getSideloadPreset('ubisoft-connect')!
    const ea = getSideloadPreset('ea-app')!

    expect(getPresetInstallerArgs(ubisoft, true)).toEqual(['/S'])
    expect(getPresetInstallerArgs(ubisoft, false)).toEqual([])
    expect(getPresetInstallerArgs(ea, true)).toEqual([
      'EAX_LAUNCH_CLIENT=0',
      'IGNORE_INSTALLED=1'
    ])
  })

  it('applies the Battle.net window fixes when launching on macOS', () => {
    const battlenet = getSideloadPreset('battlenet')!
    const launchArgs = getSideloadPresetLaunchArgs(battlenet, 'darwin')

    expect(launchArgs).toContain('--use-gl=swiftshader')
    expect(launchArgs).toContain('--in-process-gpu')
    expect(launchArgs).toContain('--disable-gpu-compositing')
    expect(getSideloadPresetLaunchArgs(battlenet, 'linux')).toEqual([])
    expect(getSideloadPresetLaunchEnv(battlenet)).toEqual({
      WINE_SIMULATE_WRITECOPY: '1'
    })
    expect(battlenet.launcher?.exeCandidates[0]).toBe(
      'Program Files (x86)/Battle.net/Battle.net.exe'
    )
    expect(battlenet.launcher?.preferredWineType?.darwin).toBe('wine')
    expect(battlenet.launcher?.preferredWineType?.linux).toBeUndefined()
    expect(battlenet.installerOpensApp).toEqual(['darwin'])
  })

  it('points macOS users to CrossOver for Ubisoft Connect', () => {
    const ubisoft = getSideloadPreset('ubisoft-connect')!

    expect(ubisoft.requiresCrossover).toEqual(['darwin'])
  })

  it('uses stable app names and the right install platform', () => {
    const battlenet = getSideloadPreset('battlenet')
    const xbox = getSideloadPreset('xbox-cloud')

    expect(battlenet).toBeDefined()
    expect(xbox).toBeDefined()
    expect(getSideloadPresetAppName(battlenet!)).toBe('preset-battlenet')
    expect(getSideloadPresetPlatform(battlenet!)).toBe('Windows')
    expect(getSideloadPresetPlatform(xbox!)).toBe('Browser')
  })
})

describe('getPresetCandidatePaths', () => {
  it('checks both plain Wine and Proton prefix layouts', () => {
    const preset = getSideloadPreset('battlenet')!
    const candidates = getPresetCandidatePaths(preset, {
      isWindows: false,
      winePrefix: '/prefixes/battlenet'
    })

    expect(candidates.map(normalize)).toContain(
      '/prefixes/battlenet/drive_c/Program Files (x86)/Battle.net/Battle.net Launcher.exe'
    )
    expect(candidates.map(normalize)).toContain(
      '/prefixes/battlenet/pfx/drive_c/Program Files (x86)/Battle.net/Battle.net.exe'
    )
  })

  it('resolves Windows Program Files folders', () => {
    const preset = getSideloadPreset('ea-app')!
    const candidates = getPresetCandidatePaths(preset, {
      isWindows: true,
      programFiles: 'C:\\Program Files',
      programFilesX86: 'C:\\Program Files (x86)'
    })

    expect(candidates.map(normalize)).toContain(
      'C:/Program Files/Electronic Arts/EA Desktop/EA Desktop/EALauncher.exe'
    )
  })

  it('returns no executable candidates for web presets', () => {
    const preset = getSideloadPreset('xbox-cloud')!
    expect(
      getPresetCandidatePaths(preset, {
        isWindows: false,
        winePrefix: '/prefixes/xbox'
      })
    ).toEqual([])
  })

  it('resolves versioned install roots for the EA app', () => {
    const preset = getSideloadPreset('ea-app')!
    const roots = getPresetSearchRoots(preset, {
      isWindows: false,
      winePrefix: '/prefixes/ea'
    })

    expect(roots.map(normalize)).toEqual([
      '/prefixes/ea/pfx/drive_c/Program Files/Electronic Arts/EA Desktop',
      '/prefixes/ea/drive_c/Program Files/Electronic Arts/EA Desktop'
    ])
  })

  it('returns no candidates without a prefix', () => {
    const preset = getSideloadPreset('ubisoft-connect')!
    expect(
      getPresetCandidatePaths(preset, { isWindows: false, winePrefix: '' })
    ).toEqual([])
  })

  it('normalizes Windows separators before joining', () => {
    const preset = getSideloadPreset('battlenet')!
    const windowsStyle = {
      ...preset,
      launcher: {
        ...preset.launcher!,
        exeCandidates: ['Program Files\\Battle.net\\Battle.net.exe']
      }
    }

    expect(
      getPresetCandidatePaths(windowsStyle, {
        isWindows: false,
        winePrefix: '/prefixes/battlenet'
      }).map(normalize)
    ).toContain(
      '/prefixes/battlenet/drive_c/Program Files/Battle.net/Battle.net.exe'
    )
  })
})

describe('getPresetWinePrefix', () => {
  it('does not fall back to the shared default prefix', () => {
    expect(getPresetWinePrefix({ version: 'v0.1' }, 'preset-ea-app')).toBe(
      undefined
    )
    expect(
      getPresetWinePrefix(
        { version: 'v0.1', 'preset-ea-app': {} },
        'preset-ea-app'
      )
    ).toBe(undefined)
  })

  it('reads the prefix stored in the preset config', () => {
    expect(
      getPresetWinePrefix(
        { 'preset-ea-app': { winePrefix: '/prefixes/ea' } },
        'preset-ea-app'
      )
    ).toBe('/prefixes/ea')
  })
})

describe('sortHeroicFolder', () => {
  let root: string
  const at = (...parts: string[]) => join(root, ...parts)
  const write = (path: string, content: unknown = '') => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), JSON.stringify(content))
  }
  const read = (path: string) => JSON.parse(readFileSync(at(path), 'utf-8'))
  const backup = () =>
    readdirSync(root).find((name) => name.startsWith('data.backup-'))!

  beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'zero-sort-'))))
  afterEach(() => rmSync(root, { recursive: true }))

  const setUp = () => {
    write('data/heroic/config.json', {
      bin: at('data/heroic/tools/wine/a'),
      icon: at('data/heroic/icons/a.png')
    })
    write('data/heroic/store/config.json', 'own')
    write('data/heroic/tools/wine/a')
    write('data/heroic/gog_store/auth.json', 'login')
    write('data/heroic/GamesConfig/a.json', at('data/heroic/gog_store/x'))
    write('data/heroic/store_cache/gog_playtime_sync_queue.json', 'queue')
    write('data/heroic/store_cache/gog_library.json', at('data/heroic/icons/b'))
    write('data/heroic/Partitions/gog/Network/Cookies', 'cookies')
    write('data/heroic/images-cache/1/cover')
    write('data/heroic/GrShaderCache/index')
    write('data/heroic/.updaterId')
    write('data/logs/zero.log')
  }

  it('puts everything at its place, with the stored paths', () => {
    setUp()
    expect(sortHeroicFolder(root)).toBe(true)
    expect(readdirSync(at('data')).sort()).toEqual([
      'browser',
      'config.json',
      'images-cache',
      'settings',
      'stores'
    ])
    expect(read('data/config.json')).toEqual({
      bin: at('tools/wine/a'),
      icon: at('data/icons/a.png')
    })
    expect(read('data/settings/config.json')).toBe('own')
    expect(read('data/settings/gog_playtime_sync_queue.json')).toBe('queue')
    expect(read('data/settings/GamesConfig/a.json')).toBe(
      at('data/stores/gog_store/x')
    )
    expect(read('data/stores/gog_store/auth.json')).toBe('login')
    expect(read('data/browser/Partitions/gog/Network/Cookies')).toBe('cookies')
    expect(read('tools/store_cache/gog_library.json')).toBe(at('data/icons/b'))
    expect(existsSync(at('tools/wine/a'))).toBe(true)
    expect(sortHeroicFolder(root)).toBe(false)
  })

  it('keeps a copy without what can be downloaded', () => {
    setUp()
    sortHeroicFolder(root)
    const copy = at(backup(), 'heroic')
    expect(existsSync(join(copy, 'gog_store', 'auth.json'))).toBe(true)
    expect(
      existsSync(join(copy, 'Partitions', 'gog', 'Network', 'Cookies'))
    ).toBe(true)
    expect(existsSync(join(copy, 'images-cache'))).toBe(false)
    expect(existsSync(join(copy, 'tools'))).toBe(false)
  })

  it('does not take a first start for an import', () => {
    write('data/settings/location.txt', root)
    setUp()
    sortHeroicFolder(root)
    expect(read('data/settings/config.json')).toBe('own')
    expect(existsSync(at(backup(), 'heroic'))).toBe(true)
    expect(existsSync(at(backup(), 'settings'))).toBe(false)
  })

  it('replaces sorted data by an import and keeps both tools', () => {
    write('data/settings/config.json', 'before')
    write('tools/logs/zero.log')
    write('tools/wine/b')
    write('tools/electron/Local Storage/old')
    write('data/heroic/Local Storage/new')
    setUp()
    sortHeroicFolder(root)
    expect(read('data/settings/config.json')).toBe('own')
    expect(read(`${backup()}/settings/config.json`)).toBe('before')
    expect(existsSync(at('tools/logs/zero.log'))).toBe(true)
    expect(readdirSync(at('tools/wine')).sort()).toEqual(['a', 'b'])
    expect(readdirSync(at('tools/electron/Local Storage'))).toEqual(['new'])
  })

  it('finishes after a power cut', () => {
    setUp()
    write('data/settings/config.json', 'own')
    rmSync(at('data/heroic/store'), { recursive: true })
    write('data/heroic.unfinished')
    sortHeroicFolder(root)
    expect(read('data/settings/config.json')).toBe('own')
    expect(read('data/stores/gog_store/auth.json')).toBe('login')
    expect(backup()).toBeUndefined()
  })

  it('puts everything back when something fails', () => {
    setUp()
    // Not a folder, so the caches cannot move into it
    write('tools')
    rmSync(at('data/heroic/tools'), { recursive: true })
    expect(() => sortHeroicFolder(root)).toThrow()
    expect(read('data/heroic/store_cache/gog_playtime_sync_queue.json')).toBe(
      'queue'
    )
    expect(read('data/heroic/store/config.json')).toBe('own')
    expect(existsSync(at('data/heroic.unfinished'))).toBe(false)
  })
})

describe('replacePathPrefix', () => {
  const json = (path: string) => JSON.stringify({ path })

  it('moves paths below the folder', () => {
    expect(
      replacePathPrefix(json('E:\\Heroic\\Games\\A'), 'E:\\Heroic', 'F:\\H')
    ).toBe(json('F:\\H\\Games\\A'))
    expect(
      replacePathPrefix(json('E:/Heroic/Games/A'), 'E:\\Heroic', 'F:\\H')
    ).toBe(json('F:/H/Games/A'))
  })

  it('moves the addresses of pictures', () => {
    expect(
      replacePathPrefix(
        json('file:///E:/My%20Zero/data/a.png'),
        'E:\\My Zero',
        'F:\\C#'
      )
    ).toBe(json('file:///F:/C%23/data/a.png'))
  })

  it('moves into a folder inside the old one', () => {
    expect(
      replacePathPrefix(json('E:\\Games\\A'), 'E:\\Games', 'E:\\Games\\Zero')
    ).toBe(json('E:\\Games\\Zero\\A'))
  })

  it('moves paths on Linux', () => {
    expect(
      replacePathPrefix(json('/home/zoé/Zero/A'), '/home/zoé', '/mnt/usb')
    ).toBe(json('/mnt/usb/Zero/A'))
    expect(
      replacePathPrefix('"/home/zo\\u00e9/Zero/A"', '/home/zoé', '/mnt/usb')
    ).toBe('"/mnt/usb/Zero/A"')
    expect(
      replacePathPrefix(json('file:///home/a/b.png'), '/home/a', '/mnt')
    ).toBe(json('file:///mnt/b.png'))
  })

  it('leaves similar folders alone', () => {
    const other = json('E:\\Heroic Games\\A')
    expect(replacePathPrefix(other, 'E:\\Heroic', 'F:\\H')).toBe(other)
  })

  it('moves a whole drive', () => {
    expect(replacePathPrefix(json('E:\\Games\\A'), 'E:\\', 'F:\\')).toBe(
      json('F:\\Games\\A')
    )
  })
})

function axiosError(status?: number, url = 'https://example.com/api') {
  return {
    isAxiosError: true,
    message: 'Request failed with status code 403',
    code: status ? undefined : 'ECONNABORTED',
    config: { url },
    response: status ? { status } : undefined
  }
}

describe('summarizeError', () => {
  it('reports the HTTP status and the url', () => {
    expect(summarizeError(axiosError(403))).toBe(
      'HTTP 403 (https://example.com/api)'
    )
  })

  it('reports the axios code when there is no response', () => {
    expect(summarizeError(axiosError())).toBe(
      'ECONNABORTED (https://example.com/api)'
    )
  })

  it('falls back to the message of a regular error', () => {
    expect(summarizeError(new Error('Failed'))).toBe('Failed')
  })

  it('never throws on unexpected values', () => {
    expect(summarizeError(undefined)).toBe('unknown error')
    expect(summarizeError('oops')).toBe('oops')
  })
})

describe('httpStatus', () => {
  it('reads the status of an axios error', () => {
    expect(httpStatus(axiosError(429))).toBe(429)
  })

  it('returns nothing for other values', () => {
    expect(httpStatus(new Error('Failed'))).toBeUndefined()
    expect(httpStatus(null)).toBeUndefined()
  })
})

describe('normalizeTitle', () => {
  it('lowercases, strips accents and punctuation', () => {
    expect(normalizeTitle('Baldur’s Gate 3™')).toBe('baldur s gate 3')
    expect(normalizeTitle('Pokémon  Écarlate')).toBe('pokemon ecarlate')
  })

  it('spells & as "and"', () => {
    expect(normalizeTitle('Dead Cells & Co')).toBe('dead cells and co')
  })
})

describe('pickBestTitleMatch', () => {
  const candidates = [
    { id: 1, name: 'GRIME II' },
    { id: 2, name: 'GRIME' },
    { id: 3, name: 'Hades II' }
  ]

  it('prefers the exact title', () => {
    expect(pickBestTitleMatch(candidates, 'GRIME')?.id).toBe(2)
  })

  it('does not confuse a sequel with the original', () => {
    expect(pickBestTitleMatch(candidates, 'Hades')).toBeUndefined()
  })

  it('accepts an edition of the requested title', () => {
    const editions = [
      { id: 10, name: 'Disco Elysium - The Final Cut' },
      { id: 11, name: 'Disco Elysium: Game of the Year Edition' }
    ]

    expect(
      pickBestTitleMatch(
        [{ id: 9, name: 'Disco Elysium' }, ...editions],
        'Disco Elysium'
      )?.id
    ).toBe(9)
  })

  it('falls back to an edition when the base game is missing', () => {
    expect(
      pickBestTitleMatch(
        [{ id: 12, name: 'Hades - Game of the Year Edition' }],
        'Hades'
      )?.id
    ).toBe(12)
  })

  it('accepts a year suffix', () => {
    expect(
      pickBestTitleMatch([{ id: 13, name: 'Prey (2017)' }], 'Prey')?.id
    ).toBe(13)
  })

  it('returns nothing for an empty title', () => {
    expect(pickBestTitleMatch(candidates, '   ')).toBeUndefined()
  })
})

describe('withTimeout', () => {
  it('returns the value when the promise is fast enough', async () => {
    await expect(
      withTimeout(Promise.resolve('done'), 100, 'fallback')
    ).resolves.toBe('done')
  })

  it('returns the fallback when the promise takes too long', async () => {
    await expect(
      withTimeout(new Promise(() => undefined), 20, 'fallback')
    ).resolves.toBe('fallback')
  })

  it('returns the fallback when the promise rejects', async () => {
    await expect(
      withTimeout(Promise.reject(new Error('nope')), 100, 'fallback')
    ).resolves.toBe('fallback')
  })
})
