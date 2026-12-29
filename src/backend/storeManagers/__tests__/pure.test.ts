import {
  installLanguageArgs as gogLanguageArgs,
  clientIdFromManifest,
  parseGOGCloudStorage,
  productToGameInfo
} from '../gog/metadata'
import { type GOGClientsResponse, ProductsEndpointData } from 'common/types/gog'
import {
  decodeFlightHtml,
  extractChunkUrls,
  extractJsonAfter,
  parseActionId,
  parseFlightPayload
} from '../humble_bundle/flight'
import {
  pickLaunchCandidate,
  type ButlerdVerdictCandidate
} from '../itchio/executables'
import { extractItchioScreenshots } from '../itchio/screenshots'
import { formatEpicTags } from '../legendary/thirdParty'
import {
  dlcSelectionArgs,
  dryRunDlcs,
  dryRunLanguages,
  installLanguageArgs,
  toSteamApiLanguage,
  syncDirectionFromArg
} from '../steam/helpers'
import { quoteWord } from 'backend/utils/arguments'
import {
  aureliaPrefixArgs,
  buildAureliaLaunchOptions,
  steamToolPrefix,
  isGptkRunner,
  selectSteamRuntimeRunner
} from '../steam/launch_options'
import { type WineInstallation, Runner, canUpdateAndRepair } from 'common/types'
import {
  MAX_SCREENSHOTS,
  buildScreenshots,
  getEpicScreenshots,
  getGogScreenshots,
  getSteamScreenshots,
  getUrlScreenshots,
  isSafeImageUrl
} from '../storeManagerCommon/screenshots'
import {
  carryZoomSelection,
  hasSelectedGameFile,
  isInstallableZoomFile,
  selectedZoomFileGroups,
  shouldShowZoomCollections,
  zoomFilesBytes,
  zoomSelectionDefaults
} from 'common/zoomFiles'
import {
  resolveZoomInstallSelection,
  installerLookupError,
  missingInstallersError,
  remapInstallPath,
  withInstallPath
} from '../zoom/helpers'
import { ZoomDownloadFile } from 'common/types/zoom'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'graceful-fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { findStartScript, resolveStartScript } from '../zoom/install'
import { extractZoomScreenshots } from '../zoom/screenshots'

describe('gogLanguageArgs', () => {
  it('passes a GOG language code', () => {
    expect(gogLanguageArgs('en-US')).toEqual(['--lang', 'en-US'])
    expect(gogLanguageArgs('pl-PL')).toEqual(['--lang', 'pl-PL'])
  })

  it.each([undefined, ''])('skips %p', (value) => {
    expect(gogLanguageArgs(value)).toEqual([])
  })
})

const response = {
  content: {
    Windows: {
      overlay: { supported: true },
      cloudStorage: {
        enabled: true,
        locations: [{ name: 'main', location: '<?INSTALL?>/Saves' }]
      }
    },
    MacOS: {
      overlay: { supported: false },
      cloudStorage: { enabled: false, locations: [] }
    },
    cloudStorage: { quota: 0 },
    bases: []
  }
} as unknown as GOGClientsResponse

describe('parseGOGCloudStorage', () => {
  test('reads the locations for the given platform', () => {
    expect(parseGOGCloudStorage(response, 'Windows')).toEqual({
      enabled: true,
      locations: [{ name: 'main', location: '<?INSTALL?>/Saves' }]
    })
    expect(parseGOGCloudStorage(response, 'MacOS')).toEqual({
      enabled: false,
      locations: []
    })
  })

  test('returns undefined for malformed responses', () => {
    expect(parseGOGCloudStorage(undefined, 'Windows')).toBeUndefined()
    expect(
      parseGOGCloudStorage({ content: {} } as GOGClientsResponse, 'Windows')
    ).toBeUndefined()
  })
})

describe('clientIdFromManifest', () => {
  test('only accepts gogdl v2 manifests', () => {
    expect(clientIdFromManifest({ version: 2, clientId: 'abc' })).toBe('abc')
    expect(
      clientIdFromManifest({ version: 1, clientId: 'abc' })
    ).toBeUndefined()
    expect(clientIdFromManifest({ version: 2 })).toBeUndefined()
  })
})

describe('productToGameInfo', () => {
  it('maps product API metadata into a usable GOG library entry', () => {
    const product = {
      id: 1971477531,
      title: '  GWENT: The Witcher Card Game  ',
      game_type: 'game',
      is_installable: true,
      images: {
        background: '//images.example/background.jpg',
        logo: '//images.example/logo.jpg',
        icon: '//images.example/icon.png',
        sidebarIcon: '//images.example/sidebar.png'
      },
      content_system_compatibility: {
        windows: true,
        osx: false,
        linux: true
      },
      description: {
        lead: 'Short description',
        full: 'Full description',
        whats_cool_about_it: ''
      }
    } as ProductsEndpointData

    expect(productToGameInfo(product, '1971477531')).toMatchObject({
      runner: 'gog',
      app_name: '1971477531',
      title: 'GWENT: The Witcher Card Game',
      art_cover: 'https://images.example/logo.jpg',
      art_square: 'https://images.example/icon.png',
      art_background: 'https://images.example/background.jpg',
      art_icon: 'https://images.example/icon.png',
      installable: true,
      is_mac_native: false,
      is_linux_native: true,
      availablePlatforms: ['linux', 'Windows'],
      extra: {
        about: {
          description: 'Full description',
          shortDescription: 'Short description'
        }
      }
    })
  })

  it('marks non-game products as DLC and keeps absolute image URLs', () => {
    const product = {
      id: 42,
      title: 'Expansion',
      game_type: 'dlc',
      is_installable: false,
      images: {
        background: 'https://images.example/background.jpg',
        logo: 'https://images.example/logo.jpg',
        icon: 'https://images.example/icon.png',
        sidebarIcon: 'https://images.example/sidebar.png'
      },
      content_system_compatibility: {
        windows: true,
        osx: true,
        linux: false
      }
    } as ProductsEndpointData

    expect(productToGameInfo(product)).toMatchObject({
      app_name: '42',
      title: 'Expansion',
      art_cover: 'https://images.example/logo.jpg',
      art_square: 'https://images.example/icon.png',
      install: { is_dlc: true },
      installable: false,
      is_mac_native: true,
      is_linux_native: false,
      availablePlatforms: ['Mac', 'Windows']
    })
  })
})

const LIST_RESPONSE = [
  '0:{"a":"$@1","q":"","i":false,"b":"build"}',
  '1:{"results":[{"id":"ent-1","contentId":"creatorcrate","title":"CreatorCrate","type":"download_drm_free","deliveryMethods":["download"]}],"pagination":{"page":1,"totalPages":1,"totalDocs":1},"success":true}',
  ''
].join('\n')

describe('humble flight parsing', () => {
  test('parses the first payload line of a server action response', () => {
    const payload = parseFlightPayload(LIST_RESPONSE) as {
      results: Array<{ contentId: string }>
    }
    expect(payload.results[0].contentId).toBe('creatorcrate')
  })

  test('returns undefined when there is no payload line', () => {
    expect(parseFlightPayload('0:{"a":1}\n')).toBeUndefined()
  })

  test('decodes the RSC push chunks embedded in the HTML', () => {
    const html =
      '<script>self.__next_f.push([1,"{\\"userLibraryItem\\":{\\"id\\":\\"ent-1\\"}}"])</script>'
    expect(decodeFlightHtml(html)).toBe('{"userLibraryItem":{"id":"ent-1"}}')
  })

  test('extracts a nested JSON object after a key', () => {
    const flight =
      'prefix "userLibraryItem":{"id":"ent-1","entitlements":{"downloads":[{"downloads":[{"key":"creatorcrate_windows"}]}]}} suffix'
    const item = extractJsonAfter(flight, '"userLibraryItem":') as {
      entitlements: { downloads: Array<{ downloads: Array<{ key: string }> }> }
    }
    expect(item.entitlements.downloads[0].downloads[0].key).toBe(
      'creatorcrate_windows'
    )
  })

  test('handles braces and quotes inside JSON strings', () => {
    const flight =
      '"userLibraryItem":{"title":"Game {Deluxe} \\"Edition\\"","n":1}'
    expect(extractJsonAfter(flight, '"userLibraryItem":')).toEqual({
      title: 'Game {Deluxe} "Edition"',
      n: 1
    })
  })

  test('extracts unique Next.js chunk URLs from the HTML', () => {
    const html =
      '<script src="/_next/static/chunks/04sdu4-lyxis-.js"></script>' +
      '<script src="/_next/static/chunks/04sdu4-lyxis-.js"></script>' +
      '<script src="/_next/static/chunks/abc123.js"></script>'
    expect(extractChunkUrls(html)).toEqual([
      'https://www.humblebundle.com/_next/static/chunks/04sdu4-lyxis-.js',
      'https://www.humblebundle.com/_next/static/chunks/abc123.js'
    ])
  })

  test('reads the action id from a minified server reference', () => {
    const js =
      'let rE=(0,a0.createServerReference)("70f364767af6abd107c2d1235b65e1fbe110458dd3",a0.callServer,void 0,a0.findSourceMapURL,"getSignedUrlsForEntitlements");'
    expect(parseActionId(js, 'getSignedUrlsForEntitlements')).toBe(
      '70f364767af6abd107c2d1235b65e1fbe110458dd3'
    )
  })
})

function candidate(
  path: string,
  flavor: string | undefined,
  size = 100,
  depth = 0
): ButlerdVerdictCandidate {
  return { path, flavor, size, depth }
}

const bigData = candidate('game-data.pck', undefined, 5000)
const debugPlayer = {
  ...candidate('UnityPlayer_s.debug', 'linux', 41306552),
  linuxInfo: { symbols: true }
}

describe('pickLaunchCandidate', () => {
  type Case = [
    string,
    'linux' | 'osx' | 'windows',
    string | undefined,
    ButlerdVerdictCandidate[]
  ]

  it.each<Case>([
    [
      'the native binary over larger data files',
      'linux',
      'game',
      [bigData, candidate('game', 'linux', 1200)]
    ],
    [
      'a script over larger data and html',
      'linux',
      'start.sh',
      [
        candidate('index.html', 'html', 9000),
        bigData,
        candidate('start.sh', 'script', 200, 0),
        candidate('tools/build.sh', 'script', 900, 2)
      ]
    ],
    [
      'a script reported through scriptInfo',
      'linux',
      'start',
      [
        bigData,
        {
          ...candidate('start', 'script', 200),
          scriptInfo: { interpreter: 'sh' }
        }
      ]
    ],
    [
      'a native binary over a script',
      'linux',
      'game',
      [candidate('start.sh', 'script', 2000), candidate('game', 'linux', 1000)]
    ],
    [
      'the game over the Unity debug players',
      'linux',
      'Game.x86_64',
      [debugPlayer, candidate('Game.x86_64', 'linux', 14744)]
    ],
    [
      'the game over debug files without the symbols flag',
      'linux',
      'game',
      [
        candidate('UnityPlayer_s.debug', 'linux', 41306552),
        candidate('game', 'linux', 14744)
      ]
    ],
    [
      'a jar over a script without .sh or scriptInfo',
      'linux',
      'game.jar',
      [candidate('launcher', 'script', 1000), candidate('game.jar', 'jar', 500)]
    ],
    [
      'a jar over larger data',
      'linux',
      'game.jar',
      [candidate('game.jar', 'jar', 4000), bigData]
    ],
    [
      'a love bundle over larger data',
      'linux',
      'game.love',
      [bigData, candidate('game.love', 'love', 4000)]
    ],
    ['nothing from debug players', 'linux', undefined, [debugPlayer]],
    [
      'nothing from files of other systems',
      'linux',
      undefined,
      [
        candidate('index.html', 'html', 9000),
        bigData,
        candidate('setup.exe', 'windows', 1000),
        candidate('Game.app', 'app-macos', 8000)
      ]
    ],
    [
      'nothing from a script without .sh or scriptInfo',
      'linux',
      undefined,
      [candidate('launcher', 'script', 1000), bigData]
    ],
    ['nothing from an empty verdict', 'linux', undefined, []],
    [
      'the game over a crash handler on Windows',
      'windows',
      'Game.exe',
      [
        candidate('UnityCrashHandler64.exe', 'windows', 9000),
        candidate('Game.exe', 'windows', 1000),
        candidate('readme.txt', undefined, 5000)
      ]
    ],
    [
      'the native binary on macOS',
      'osx',
      'Game',
      [
        candidate('Game.app', 'app-macos', 9000),
        candidate('Game', 'macos', 1000)
      ]
    ]
  ])('picks %s', (_name, platform, path, candidates) => {
    expect(pickLaunchCandidate({ candidates }, platform)?.path).toBe(path)
  })

  it('picks nothing without a verdict', () => {
    expect(pickLaunchCandidate(undefined, 'linux')).toBeUndefined()
  })
})

const IMG = 'https://img.itch.zone/aW1hZ2UvNTExMzA0LzI5MTIwOTQucG5n'

describe('extractItchioScreenshots', () => {
  it('reads the gallery anchors and derives the thumbnails', () => {
    const html = `
      <div class="formatted_description">
        <p>About the game</p>
        <div class="screenshot_list">
          <a href="${IMG}/original/uI3Z5J.png" data-image_lightbox="true" target="_blank">
            <img src="${IMG}/347x500/uI3Z5J.png" />
          </a>
          <a href="${IMG}2/original/wmjUTW.jpg" data-image_lightbox="true">
            <img src="${IMG}2/347x500/wmjUTW.jpg" />
          </a>
        </div>
        <p>More text</p>
      </div>
    `

    expect(extractItchioScreenshots(html)).toEqual([
      {
        full: `${IMG}/original/uI3Z5J.png`,
        thumbnail: `${IMG}/347x500/uI3Z5J.png`
      },
      {
        full: `${IMG}2/original/wmjUTW.jpg`,
        thumbnail: `${IMG}2/347x500/wmjUTW.jpg`
      }
    ])
  })

  it('returns an empty gallery when the game has no screenshots', () => {
    expect(
      extractItchioScreenshots('<div class="formatted_description">…</div>')
    ).toEqual([])
  })

  it('keeps only https images and drops duplicates', () => {
    const html = `<div class="screenshot_list">
      <a href="http://img.itch.zone/insecure.png"></a>
      <a href="https://img.itch.zone/same.png"></a>
      <a href="https://img.itch.zone/same.png"></a>
    </div>`

    expect(extractItchioScreenshots(html)).toEqual([
      { full: 'https://img.itch.zone/same.png' }
    ])
  })

  it('decodes html entities in the image urls', () => {
    const html =
      '<div class="screenshot_list"><a href="https://img.itch.zone/a.png?x=1&amp;y=2"></a></div>'

    expect(extractItchioScreenshots(html)).toEqual([
      { full: 'https://img.itch.zone/a.png?x=1&y=2' }
    ])
  })
})

describe('formatEpicTags', () => {
  test('turns Epic tag codes into sentence case', () => {
    expect(formatEpicTags(['PUZZLE', 'INDIE'])).toEqual(['Puzzle', 'Indie'])
  })

  test('joins multi-word codes with spaces', () => {
    expect(formatEpicTags(['SINGLE_PLAYER', 'ROGUE_LITE'])).toEqual([
      'Single player',
      'Rogue lite'
    ])
  })

  test('keeps known acronyms in upper case', () => {
    expect(formatEpicTags(['RPG', 'ACTION_RPG', 'FPS'])).toEqual([
      'RPG',
      'Action RPG',
      'FPS'
    ])
  })

  test('drops duplicates, empty values and non-string entries', () => {
    expect(formatEpicTags(['ACTION', 'action', '', '  ', 42, null])).toEqual([
      'Action'
    ])
  })

  test('returns an empty list when tags are missing or not an array', () => {
    expect(formatEpicTags(undefined)).toEqual([])
    expect(formatEpicTags('ACTION')).toEqual([])
  })
})

describe('dryRunDlcs', () => {
  it('is empty for older Aurelia', () => {
    expect(dryRunDlcs({})).toEqual([])
  })

  it('keeps owned and unknown DLCs with their sizes', () => {
    expect(
      dryRunDlcs({
        dlcs: [
          {
            app_id: 2,
            name: 'Expansion',
            download_size: 3,
            disk_size: 4,
            owned: true
          },
          {
            app_id: 5,
            name: null,
            download_size: 1,
            disk_size: 1,
            owned: null
          },
          {
            app_id: 6,
            name: 'Not owned',
            download_size: 1,
            disk_size: 1,
            owned: false
          }
        ]
      })
    ).toEqual([
      { app_name: '2', title: 'Expansion', download_size: 3, disk_size: 4 },
      { app_name: '5', title: '5', download_size: 1, disk_size: 1 }
    ])
  })
})

describe('dlcSelectionArgs', () => {
  it('passes nothing when no DLC is skipped', () => {
    expect(dlcSelectionArgs(['2', '5'])).toEqual([])
    expect(dlcSelectionArgs([], [])).toEqual([])
  })

  it('lists the kept DLCs', () => {
    expect(dlcSelectionArgs(['2', '5'], ['6'])).toEqual(['--dlcs', '2,5'])
  })

  it('skips all DLCs when none are kept', () => {
    expect(dlcSelectionArgs([], ['2', '5'])).toEqual(['--skip-dlcs'])
  })
})

describe('toSteamApiLanguage', () => {
  it.each([
    ['en-US', 'english'],
    ['de', 'german'],
    ['pt_BR', 'brazilian'],
    ['pt-PT', 'portuguese'],
    ['zh-CN', 'schinese'],
    ['zh_Hant', 'tchinese'],
    ['es-419', 'latam'],
    ['es', 'spanish'],
    ['ko', 'koreana'],
    ['nb-NO', 'norwegian'],
    ['xx', 'english']
  ])('maps %s to %s', (code, steam) => {
    expect(toSteamApiLanguage(code)).toBe(steam)
  })
})

describe('dryRunLanguages', () => {
  it('is empty without a language list', () => {
    expect(dryRunLanguages({})).toBeUndefined()
    expect(dryRunLanguages({ languages: [] })).toBeUndefined()
  })

  it('sorts the list and adds display locales', () => {
    expect(
      dryRunLanguages({
        languages: ['schinese', 'english', 'german', 'latam', 'klingon'],
        default_language: 'english',
        installed_language: null
      })
    ).toEqual({
      languages: ['english', 'german', 'klingon', 'latam', 'schinese'],
      default_language: 'english',
      installed_language: undefined,
      language_locales: {
        english: 'en',
        german: 'de',
        klingon: 'klingon',
        latam: 'es-419',
        schinese: 'zh-Hans'
      }
    })
  })

  it('drops a default or current language not in the list', () => {
    const result = dryRunLanguages({
      languages: ['english', 'french'],
      default_language: 'german',
      installed_language: 'french'
    })
    expect(result?.default_language).toBeUndefined()
    expect(result?.installed_language).toBe('french')
  })
})

describe('installLanguageArgs', () => {
  it('passes a Steam language name', () => {
    expect(installLanguageArgs('german')).toEqual(['--language', 'german'])
    expect(installLanguageArgs('thai')).toEqual(['--language', 'thai'])
  })

  it.each([undefined, '', 'en-US', 'de', 'pt_BR', 'English'])(
    'skips %p',
    (value) => {
      expect(installLanguageArgs(value)).toEqual([])
    }
  )
})

describe('quoteWord', () => {
  it('leaves plain words alone', () => {
    expect(quoteWord('-windowed')).toBe('-windowed')
    expect(quoteWord('/usr/bin/gamemoderun')).toBe('/usr/bin/gamemoderun')
  })

  it('quotes spaces, quotes and empty words', () => {
    expect(quoteWord('two words')).toBe("'two words'")
    expect(quoteWord("it's")).toBe("'it'\\''s'")
    expect(quoteWord('')).toBe("''")
    expect(quoteWord('$HOME')).toBe("'$HOME'")
  })
})

describe('buildAureliaLaunchOptions', () => {
  type Case = [
    string,
    Record<string, string>,
    string[],
    string | undefined,
    string
  ]

  it.each<Case>([
    ['is empty without settings', {}, [], undefined, ''],
    [
      'passes plain game arguments without a marker',
      {},
      [],
      '-novid -name "Big Bob"',
      "-novid -name 'Big Bob'"
    ],
    [
      'puts env and wrappers before the marker, arguments after',
      { DXVK_HUD: 'fps', PATH_EXTRA: '/a b' },
      ['gamescope', '-w', '1280', '--', '/usr/bin/gamemoderun'],
      '-dev',
      "DXVK_HUD=fps PATH_EXTRA='/a b' gamescope -w 1280 -- /usr/bin/gamemoderun %command% -dev"
    ],
    [
      'keeps a Steam-style line from the arguments field',
      { A: '1' },
      ['mangohud'],
      'strace -f %command% +map test',
      'A=1 mangohud strace -f %command% +map test'
    ],
    [
      'puts plain arguments after Zero wrappers',
      {},
      ['/usr/bin/gamemoderun'],
      '-novid +fps_max 144',
      '/usr/bin/gamemoderun %command% -novid +fps_max 144'
    ],
    [
      'moves leading user env in front of gamescope',
      { DXVK_HUD: 'fps' },
      ['gamescope', '-f', '--'],
      'PROTON_LOG=1 %command%',
      'DXVK_HUD=fps PROTON_LOG=1 gamescope -f -- %command%'
    ],
    [
      'keeps user wrappers and arguments in order',
      { A: '1', PROTON_LOG: '0' },
      ['gamescope', '--', '/usr/bin/gamemoderun'],
      'PROTON_LOG=1 B=2 strace -f %command% -dev +map test',
      'A=1 PROTON_LOG=1 B=2 gamescope -- /usr/bin/gamemoderun strace -f %command% -dev +map test'
    ],
    [
      'keeps an assignment after a user wrapper as its argument',
      {},
      ['mangohud'],
      'env X=1 %command%',
      'mangohud env X=1 %command%'
    ],
    [
      'requotes user values with spaces',
      { HEROIC: 'a b' },
      ['gamescope', '--'],
      'MY_VAR="two words" "OTHER=it\'s" "/opt/my tools/wrap" %command% -name \'Big Bob\'',
      "HEROIC='a b' MY_VAR='two words' OTHER='it'\\''s' gamescope -- '/opt/my tools/wrap' %command% -name 'Big Bob'"
    ],
    [
      'joins Zero and user DLL overrides',
      { WINEDLLOVERRIDES: 'winmm=n,b' },
      [],
      'WINEDLLOVERRIDES="dinput8=n,b" %command%',
      "WINEDLLOVERRIDES='winmm=n,b;dinput8=n,b' %command%"
    ],
    [
      'passes a lone user marker through',
      {},
      [],
      'FOO=1 %command%',
      'FOO=1 %command%'
    ]
  ])('%s', (_name, env, wrappers, launcherArgs, line) => {
    expect(buildAureliaLaunchOptions({ env, wrappers, launcherArgs })).toEqual({
      line,
      skippedEnv: []
    })
  })

  it('keeps the folders of games which run with Proton', () => {
    expect(
      buildAureliaLaunchOptions({
        env: {},
        wrappers: [],
        launcherArgs: "A=1 %command% -dir Z:\\my\\games -n it's",
        isNative: false
      }).line
    ).toBe("A=1 %command% -dir 'Z:\\my\\games' -n 'it'\\''s'")
  })

  it('skips environment names Aurelia would not accept', () => {
    expect(
      buildAureliaLaunchOptions({
        env: { 'BAD-NAME': 'x', GOOD: 'y' },
        wrappers: []
      })
    ).toEqual({ line: 'GOOD=y %command%', skippedEnv: ['BAD-NAME'] })
  })
})

describe('aureliaPrefixArgs', () => {
  it('clears the prefix when empty', () => {
    expect(aureliaPrefixArgs(undefined, '/home/u')).toEqual(['--no-prefix'])
    expect(aureliaPrefixArgs('  ', '/home/u')).toEqual(['--no-prefix'])
  })

  it('expands a leading tilde only', () => {
    expect(aureliaPrefixArgs(' ~/Games/Elden ', '/home/u')).toEqual([
      '--prefix',
      '/home/u/Games/Elden'
    ])
    expect(aureliaPrefixArgs('~', '/home/u')).toEqual(['--prefix', '/home/u'])
    expect(aureliaPrefixArgs('/g/~x', '/home/u')).toEqual(['--prefix', '/g/~x'])
    expect(aureliaPrefixArgs('~bob/x', '/home/u')).toEqual([
      '--prefix',
      '~bob/x'
    ])
  })
})

describe('steamToolPrefix', () => {
  const proton = {
    bin: '/p/proton',
    name: 'GE-Proton10',
    type: 'proton' as const
  }
  const wine = { bin: '/usr/bin/wine', name: 'Wine', type: 'wine' as const }
  const install = '/lib/steamapps/common/Game'
  const compatdata = '/lib/steamapps/compatdata/10'

  it.each([
    [
      'uses compatdata for Proton',
      { wineVersion: proton },
      install,
      compatdata
    ],
    [
      'points plain Wine at pfx',
      { wineVersion: wine },
      install,
      `${compatdata}/pfx`
    ],
    [
      'prefers the custom prefix',
      { wineVersion: proton, steamPrefix: '~/pfx/game' },
      install,
      '/home/u/pfx/game'
    ],
    [
      'gives up without a Steam library path',
      { wineVersion: proton },
      '/games/Game',
      undefined
    ]
  ])('%s', (_name, settings, path, prefix) => {
    expect(steamToolPrefix(settings, path, '10', '/home/u')).toBe(prefix)
  })
})

function wine(
  name: string,
  type: WineInstallation['type'],
  bin = `/wines/${name}/bin/wine`
): WineInstallation {
  return { name, type, bin }
}

describe('Steam runtime runner', () => {
  it('prefers a DXMT Wine over other builds', () => {
    const candidate = selectSteamRuntimeRunner([
      wine('Wine - 11.1', 'wine'),
      wine('Wine - 11.5-DXMT', 'wine'),
      wine('CrossOver - 26.3', 'crossover')
    ])
    expect(candidate?.name).toBe('Wine - 11.5-DXMT')
  })

  it('falls back to CrossOver when there is no DXMT build', () => {
    const candidate = selectSteamRuntimeRunner([
      wine('Wine - 11.5', 'wine'),
      wine('CrossOver - 26.3', 'crossover')
    ])
    expect(candidate?.name).toBe('CrossOver - 26.3')
  })

  it('never selects GPTK', () => {
    const candidate = selectSteamRuntimeRunner([
      wine('Game-Porting-Toolkit - 4.0', 'toolkit'),
      wine('Wine - 11.5', 'wine')
    ])
    expect(candidate?.name).toBe('Wine - 11.5')
    expect(
      selectSteamRuntimeRunner([wine('Game-Porting-Toolkit - 4.0', 'toolkit')])
    ).toBeUndefined()
  })

  it('recognises a GPTK runner path', () => {
    expect(
      isGptkRunner('/heroic/tools/game-porting-toolkit/GPTK-4.0/bin/wine')
    ).toBe(true)
    expect(isGptkRunner('/heroic/tools/wine/Wine-11.5-DXMT/bin/wine')).toBe(
      false
    )
  })
})

describe('syncDirectionFromArg', () => {
  it('maps Zero sync commands to the right direction', () => {
    expect(syncDirectionFromArg('--skip-upload')).toBe('down')
    expect(syncDirectionFromArg('--force-download')).toBe('down')
    expect(syncDirectionFromArg('--skip-download')).toBe('up')
    expect(syncDirectionFromArg('--force-upload')).toBe('up')
  })

  it('keeps plain directions and both-ways syncs', () => {
    expect(syncDirectionFromArg('download')).toBe('down')
    expect(syncDirectionFromArg('upload')).toBe('up')
    expect(syncDirectionFromArg('')).toBeUndefined()
  })
})

describe('isSafeImageUrl', () => {
  it('accepts https URLs only', () => {
    expect(isSafeImageUrl('https://cdn.example.com/a.jpg')).toBe(true)
    expect(isSafeImageUrl('http://cdn.example.com/a.jpg')).toBe(false)
    expect(isSafeImageUrl('file:///etc/passwd')).toBe(false)
    expect(isSafeImageUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeImageUrl('not a url')).toBe(false)
    expect(isSafeImageUrl(undefined)).toBe(false)
    expect(isSafeImageUrl(42)).toBe(false)
  })
})

describe('buildScreenshots', () => {
  it('drops unsafe and duplicated entries and keeps safe thumbnails', () => {
    expect(
      buildScreenshots([
        { full: 'https://a/1.jpg', thumbnail: 'https://a/1-small.jpg' },
        { full: 'https://a/1.jpg' },
        { full: 'file:///secret.jpg' },
        { full: 'https://a/2.jpg', thumbnail: 'javascript:alert(1)' }
      ])
    ).toEqual([
      { full: 'https://a/1.jpg', thumbnail: 'https://a/1-small.jpg' },
      { full: 'https://a/2.jpg' }
    ])
  })

  it(`keeps at most ${MAX_SCREENSHOTS} screenshots`, () => {
    const candidates = Array.from({ length: 30 }, (_, index) => ({
      full: `https://a/${index}.jpg`
    }))
    expect(buildScreenshots(candidates)).toHaveLength(MAX_SCREENSHOTS)
  })
})

describe('getGogScreenshots', () => {
  it('fills the formatter template with full and thumbnail sizes', () => {
    const gamesData = {
      _embedded: {
        screenshots: [
          {
            _links: {
              self: {
                href: 'https://images.gog-statics.com/abc_{formatter}.jpg'
              }
            }
          },
          { _links: { self: { href: 'https://images.gog-statics.com/x.jpg' } } }
        ]
      }
    }

    expect(getGogScreenshots(gamesData)).toEqual([
      {
        full: 'https://images.gog-statics.com/abc_1600.jpg',
        thumbnail:
          'https://images.gog-statics.com/abc_product_card_screenshot_748.jpg'
      }
    ])
  })

  it('returns an empty list for missing or malformed data', () => {
    expect(getGogScreenshots(null)).toEqual([])
    expect(getGogScreenshots({ _embedded: { screenshots: 'oops' } })).toEqual(
      []
    )
  })
})

describe('getEpicScreenshots', () => {
  it('prefers still images over trailer thumbnails', () => {
    const carousel = {
      items: [
        { image: {}, video: { recipes: '{}' } },
        {
          image: { src: 'https://cdn2.unrealengine.com/trailer.jpg' },
          video: { recipes: '{}' }
        },
        { image: { src: 'https://cdn2.unrealengine.com/still.jpg' } }
      ]
    }

    expect(getEpicScreenshots(carousel)).toEqual([
      { full: 'https://cdn2.unrealengine.com/still.jpg' }
    ])
  })

  it('falls back to trailer thumbnails when there are no stills', () => {
    const carousel = {
      items: [
        {
          image: { src: 'https://cdn2.unrealengine.com/trailer.jpg' },
          video: { recipes: '{}' }
        }
      ]
    }

    expect(getEpicScreenshots(carousel)).toEqual([
      { full: 'https://cdn2.unrealengine.com/trailer.jpg' }
    ])
  })

  it('returns an empty list without a carousel', () => {
    expect(getEpicScreenshots(undefined)).toEqual([])
  })
})

describe('getSteamScreenshots', () => {
  it('maps full and thumbnail paths', () => {
    expect(
      getSteamScreenshots([
        {
          id: 0,
          path_thumbnail: 'https://shared.steamstatic.com/ss.600x338.jpg',
          path_full: 'https://shared.steamstatic.com/ss.1920x1080.jpg'
        }
      ])
    ).toEqual([
      {
        full: 'https://shared.steamstatic.com/ss.1920x1080.jpg',
        thumbnail: 'https://shared.steamstatic.com/ss.600x338.jpg'
      }
    ])
  })
})

describe('getUrlScreenshots', () => {
  it('maps plain URL lists', () => {
    expect(
      getUrlScreenshots(['https://m.media-amazon.com/a.jpg', 'bad'])
    ).toEqual([{ full: 'https://m.media-amazon.com/a.jpg' }])
  })

  it('returns an empty list for non arrays', () => {
    expect(getUrlScreenshots(undefined)).toEqual([])
  })
})

it('updates and repairs only in the stores that implement it', () => {
  for (const runner of ['legendary', 'gog', 'nile', 'steam', 'itchio']) {
    expect(canUpdateAndRepair(runner as Runner)).toBe(true)
  }
  expect(canUpdateAndRepair('zoom')).toBe(false)
  expect(canUpdateAndRepair('sideload')).toBe(false)
  expect(canUpdateAndRepair('ea')).toBe(false)
})

const file = (id: string, extra = false): ZoomDownloadFile => ({
  id,
  name: extra ? `extra-${id}` : `game-${id}`,
  filename: extra ? `extra-${id}.zip` : `game-${id}.tar.xz`,
  size: '1 GB',
  total_size: 1024
})

const oneBuild = { game: [file('a')], extras: [] }
const buildWithExtras = { game: [file('a')], extras: [file('x', true)] }
const twoBuilds = { game: [file('a'), file('b')], extras: [file('x', true)] }

describe('zoom file selection', () => {
  it('skips the step only for a single game file without extras', () => {
    expect(shouldShowZoomCollections(oneBuild)).toBe(false)
    expect(shouldShowZoomCollections(buildWithExtras)).toBe(true)
    expect(shouldShowZoomCollections(twoBuilds)).toBe(true)
    // No files still shows the step so it can explain the empty product
    expect(shouldShowZoomCollections({ game: [], extras: [] })).toBe(true)
  })

  it('only offers files the platform install loop can apply', () => {
    expect(isInstallableZoomFile('setup.exe', 'windows')).toBe(true)
    expect(isInstallableZoomFile('manual.pdf', 'windows')).toBe(false)

    expect(isInstallableZoomFile('game.tar.xz', 'linux')).toBe(true)
    expect(isInstallableZoomFile('install.sh', 'linux')).toBe(true)
    expect(isInstallableZoomFile('installer.run', 'linux')).toBe(true)
    expect(isInstallableZoomFile('setup.exe', 'linux')).toBe(false)
    expect(isInstallableZoomFile('soundtrack.zip', 'linux')).toBe(false)
  })

  it('preselects every game file and leaves extras unchecked by default', () => {
    expect(zoomSelectionDefaults(twoBuilds)).toEqual(['a', 'b'])
    expect(
      zoomSelectionDefaults({ game: [], extras: twoBuilds.extras })
    ).toEqual([])
  })

  it('keeps stored ids, dropping files that disappeared', () => {
    expect(zoomSelectionDefaults(twoBuilds, ['a', 'gone'])).toEqual(['a'])
    expect(zoomSelectionDefaults(buildWithExtras, ['a', 'x'])).toEqual([
      'a',
      'x'
    ])
  })

  it('falls back to defaults when no stored game file exists', () => {
    expect(zoomSelectionDefaults(twoBuilds, ['x', 'gone'])).toEqual(['a', 'b'])
    expect(zoomSelectionDefaults(oneBuild, [])).toEqual(['a'])
  })

  it('counts only selected files and knows whether a game file is in', () => {
    expect(zoomFilesBytes([file('a'), file('x', true)])).toBe(2048)
    expect(hasSelectedGameFile(twoBuilds, ['x'])).toBe(false)
    expect(hasSelectedGameFile(twoBuilds, ['b'])).toBe(true)
    expect(selectedZoomFileGroups(twoBuilds, ['a']).extras).toEqual([])
  })

  it('keeps only ids that exist when the platform changes', () => {
    expect(carryZoomSelection(twoBuilds, ['a', 'x'])).toEqual(['a', 'x'])
    expect(carryZoomSelection(twoBuilds, ['a', 'gone'])).toEqual(['a'])
  })

  it('falls back to the new platform defaults when no game id survives', () => {
    const otherPlatform = {
      game: [file('b'), file('c')],
      extras: [file('x', true)]
    }

    expect(carryZoomSelection(otherPlatform, ['a', 'x'])).toEqual(['b', 'c'])
    expect(carryZoomSelection(otherPlatform, [])).toEqual(['b', 'c'])
  })

  it('rejects an install without a game file', () => {
    const result = resolveZoomInstallSelection(buildWithExtras, ['x'], 'pick')
    expect(result).toEqual({ error: 'pick' })
  })

  it('defaults to all game files when no selection is sent', () => {
    const result = resolveZoomInstallSelection(twoBuilds, undefined, 'pick')

    expect('selection' in result && result.selection.game).toHaveLength(2)
    expect('selection' in result && result.ids).toEqual(['a', 'b'])
  })

  it('keeps the selected game files and extras', () => {
    const result = resolveZoomInstallSelection(twoBuilds, ['b', 'x'], 'pick')

    expect('ids' in result && result.ids).toEqual(['b', 'x'])
    expect('selection' in result && result.selection.game).toEqual([file('b')])
  })
})

describe('zoom installer errors', () => {
  it('reports the HTTP status when the API answered', () => {
    expect(installerLookupError(404)).toBe(
      'Zoom installer lookup failed (HTTP 404)'
    )
  })

  it('does not invent a status when the request never got one', () => {
    expect(installerLookupError()).toBe(
      'Zoom installer lookup failed (network or auth error)'
    )
  })

  it('names the platform when no installer is listed', () => {
    expect(missingInstallersError('linux')).toBe(
      'No installers available for linux on this product'
    )
  })
})

describe('zoom linux install paths', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zoom-install-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('finds start.sh in the extracted game folder', () => {
    const gamePath = join(root, 'game')
    mkdirSync(gamePath)
    writeFileSync(join(gamePath, 'start.sh'), '')

    expect(resolveStartScript(gamePath)).toBe(join(gamePath, 'start.sh'))
  })

  it('finds start.sh inside a single extracted folder', () => {
    const gamePath = join(root, 'Game')
    mkdirSync(gamePath)
    writeFileSync(join(gamePath, 'start.sh'), '')

    expect(findStartScript(root)).toBe(join(gamePath, 'start.sh'))
  })

  it('ignores the extras folder when looking for the game', () => {
    mkdirSync(join(root, 'extras'))
    writeFileSync(join(root, 'start.sh'), '')

    expect(findStartScript(root)).toBe(join(root, 'start.sh'))
  })

  it('does not guess between several top-level folders', () => {
    mkdirSync(join(root, 'one'))
    mkdirSync(join(root, 'two'))

    expect(findStartScript(root)).toBeUndefined()
  })

  it('returns undefined when start.sh is missing', () => {
    expect(resolveStartScript(root)).toBeUndefined()
  })
})

const installed = [
  { appName: 'zoom-1', install_path: '/games/one' },
  { appName: 'zoom-2', install_path: '/games/two' }
]

describe('withInstallPath', () => {
  it('rewrites only the moved game', () => {
    const updated = withInstallPath(installed, 'zoom-2', '/new/two')

    expect(updated).toEqual([
      { appName: 'zoom-1', install_path: '/games/one' },
      { appName: 'zoom-2', install_path: '/new/two' }
    ])
  })

  it('does not mutate the stored list', () => {
    withInstallPath(installed, 'zoom-1', '/new/one')

    expect(installed[0].install_path).toBe('/games/one')
  })

  it('returns undefined for an unknown game', () => {
    expect(withInstallPath(installed, 'zoom-3', '/new/three')).toBeUndefined()
  })
})

describe('remapInstallPath', () => {
  it.each([
    ['moves a path inside the folder', '/old/start.sh', '/new/start.sh'],
    ['moves the folder itself', '/old', '/new'],
    ['leaves other paths alone', '/other/start.sh', '/other/start.sh'],
    ['leaves a longer name alone', '/old2/start.sh', '/old2/start.sh'],
    ['handles a missing value', undefined, undefined]
  ])('%s', (_name, value, expected) => {
    expect(remapInstallPath(value, '/old', '/new')).toBe(expected)
  })
})

describe('extractZoomScreenshots', () => {
  it('reads a screenshots array of plain urls', () => {
    const payload = {
      id: 'abc',
      title: 'Dead Synchronicity',
      screenshots: [
        'https://cdn.zoom-platform.com/games/1/shot-1.jpg',
        'https://cdn.zoom-platform.com/games/1/shot-2.png'
      ]
    }

    expect(extractZoomScreenshots(payload)).toEqual([
      { full: 'https://cdn.zoom-platform.com/games/1/shot-1.jpg' },
      { full: 'https://cdn.zoom-platform.com/games/1/shot-2.png' }
    ])
  })

  it('reads a gallery of objects and is case insensitive', () => {
    const payload = {
      Gallery: [
        { url: 'https://cdn.zoom-platform.com/a.webp' },
        { src: 'https://cdn.zoom-platform.com/b.jpeg' }
      ]
    }

    expect(extractZoomScreenshots(payload).map((shot) => shot.full)).toEqual([
      'https://cdn.zoom-platform.com/a.webp',
      'https://cdn.zoom-platform.com/b.jpeg'
    ])
  })

  it('never returns the poster, cover or logo', () => {
    const payload = {
      poster_url: 'https://cdn.zoom-platform.com/poster.jpg',
      cover: { url: 'https://cdn.zoom-platform.com/cover.jpg' },
      logo: 'https://cdn.zoom-platform.com/logo.png'
    }

    expect(extractZoomScreenshots(payload)).toEqual([])
  })

  it('ignores non https and non image urls', () => {
    const payload = {
      screenshots: [
        'http://cdn.zoom-platform.com/insecure.jpg',
        'https://cdn.zoom-platform.com/page.html',
        'https://cdn.zoom-platform.com/ok.png'
      ]
    }

    expect(extractZoomScreenshots(payload)).toEqual([
      { full: 'https://cdn.zoom-platform.com/ok.png' }
    ])
  })

  it('survives unexpected payloads', () => {
    expect(extractZoomScreenshots(null)).toEqual([])
    expect(extractZoomScreenshots('nope')).toEqual([])
  })
})
