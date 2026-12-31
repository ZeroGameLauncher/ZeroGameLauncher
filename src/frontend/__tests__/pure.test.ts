import {
  isLogTooLarge,
  scrubSensitive
} from '../components/UI/AppErrorPanel/report'
import { resolveThumbnailSource } from '../components/UI/Carousel'
import {
  ValidGamepadAction,
  type GameInfo,
  InstallInfo,
  WineInstallation
} from 'common/types'
import {
  ButtonMapping,
  DEFAULT_GAMEPAD_BUTTONS,
  getMappedButtonFrom,
  readGamepad
} from '../helpers/gamepadLayouts'
import {
  isGameHidden,
  showsLogo,
  defaultStoresFilters,
  normalizeStoresFilters,
  withStoreEnabled,
  formatReleaseDate,
  getReleaseDate
} from '../helpers/games'
import { mibPerSecondFromKbit } from 'common/format'
import {
  PRESETS_KBIT,
  equivalentText,
  getProgressSummary,
  rateText,
  rowAmountUnits
} from '../screens/DownloadManager/format'
import { isGoodieInstallInfo } from '../screens/Game/GamePage/installInfo'
import {
  DESCRIPTION_PREVIEW_LENGTH,
  truncateDescription
} from '../screens/Game/GamePage/components/Description'
import {
  isItchioBundleGame,
  isItchioSoftwareGame,
  matchesItchioFilters
} from '../screens/Library/itchioFilters'
import {
  getDlcMasterState,
  getVisibleInstallTabs,
  selectedInstallSize,
  toggleAllDlcs
} from '../screens/Library/components/InstallModal/DownloadDialog/installTabs'
import {
  isWineVersionListed,
  repickWineVersion,
  selectDefaultWineVersion
} from '../screens/Library/components/InstallModal/wineVersions'
import { translation as en } from '../../../public/locales/en.json'
import {
  resolveSettingsSearchEntries,
  searchSettings
} from '../screens/Settings/search'
import { useDisplayUnits } from '../state/DisplayUnits'
import { getFirstLetter } from '../screens/Library/components/AlphabetFilter'

const makeLines = (count: number) =>
  Array.from({ length: count }, (_, index) => `line ${index}`).join('\n')

describe('isLogTooLarge', () => {
  it('switches to download after 500 lines', () => {
    expect(isLogTooLarge(makeLines(499))).toBe(false)
    expect(isLogTooLarge(makeLines(500))).toBe(false)
    expect(isLogTooLarge(makeLines(501))).toBe(true)
    expect(isLogTooLarge(`${makeLines(500)}\n`)).toBe(false)
    expect(isLogTooLarge(`${makeLines(501)}\n`)).toBe(true)
  })

  it('switches to download above one million characters', () => {
    expect(isLogTooLarge('a'.repeat(999_999))).toBe(false)
    expect(isLogTooLarge('a'.repeat(1_000_000))).toBe(false)
    expect(isLogTooLarge('a'.repeat(1_000_001))).toBe(true)
  })

  it('keeps an empty log in copy mode', () => {
    expect(isLogTooLarge('')).toBe(false)
  })
})

describe('scrubSensitive', () => {
  it('redacts Epic OAuth tokens', () => {
    const result = scrubSensitive(
      'Authorization: Bearer eg1~abcdef123456 and more text'
    )

    expect(result).not.toContain('abcdef123456')
    expect(result).toContain('[redacted]')
  })

  it('redacts JWT tokens', () => {
    const result = scrubSensitive(
      'token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123'
    )

    expect(result).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    expect(result).toContain('[redacted]')
  })

  it('redacts GOG credential key/value pairs', () => {
    const result = scrubSensitive(
      '{"access_token":"gog-access","refresh_token":"gog-refresh","account_id":"42"}'
    )

    expect(result).not.toContain('gog-access')
    expect(result).not.toContain('gog-refresh')
    expect(result).toContain('account_id')
    expect(result).toContain('[redacted]')
  })

  it('redacts auth headers, cookies and query tokens', () => {
    const result = scrubSensitive(
      'Authorization: Basic dXNlcjpwYXNz\nCookie: session=abc; other=1\nhttps://x.test/?token=secret&foo=bar'
    )

    expect(result).not.toContain('dXNlcjpwYXNz')
    expect(result).not.toContain('session=abc')
    expect(result).not.toContain('token=secret')
    expect(result).toContain('foo=bar')
  })

  it('redacts env-style secrets', () => {
    const result = scrubSensitive(
      'EPIC_ACCESS_TOKEN=epic-secret GOGDL_REFRESH_TOKEN=gog-secret NORMAL=value'
    )

    expect(result).not.toContain('epic-secret')
    expect(result).not.toContain('gog-secret')
    expect(result).toContain('NORMAL=value')
  })

  it('keeps normal error text untouched', () => {
    const result = scrubSensitive(
      'Cannot get game info for Doom + Doom II on gog'
    )

    expect(result).toBe('Cannot get game info for Doom + Doom II on gog')
  })
})

const failed = (...sources: string[]) => new Set(sources)

describe('resolveThumbnailSource', () => {
  const image = {
    src: 'https://cdn.example.com/shot-full.jpg',
    thumbnail: 'https://cdn.example.com/shot-thumb.jpg'
  }

  it('uses the thumbnail when it is available', () => {
    expect(resolveThumbnailSource(image, failed())).toBe(image.thumbnail)
  })

  it('uses the full screenshot when the store sends no thumbnail', () => {
    expect(resolveThumbnailSource({ src: image.src }, failed())).toBe(image.src)
  })

  it('falls back to the full screenshot when the thumbnail failed', () => {
    expect(resolveThumbnailSource(image, failed(image.thumbnail))).toBe(
      image.src
    )
  })

  it('keeps the full screenshot when both sources failed', () => {
    // The placeholder is decided by the carousel, not here.
    expect(
      resolveThumbnailSource(image, failed(image.src, image.thumbnail))
    ).toBe(image.src)
  })
})

const buttonsWith = (pressed: number[]) =>
  Array.from(
    { length: 17 },
    (_, index) =>
      ({
        pressed: pressed.includes(index),
        value: pressed.includes(index) ? 1 : 0
      }) as GamepadButton
  )

const collect = (pressed: number[], overrides: ButtonMapping = {}) => {
  const actions: ValidGamepadAction[] = []
  readGamepad(
    'standard',
    buttonsWith(pressed),
    [],
    (action, isPressed) => {
      if (isPressed) actions.push(action)
    },
    overrides
  )
  return actions
}

describe('standard gamepad tab triggers', () => {
  it('uses L2/R2 when there are no overrides', () => {
    expect(collect([6])).toContain('prevTab')
    expect(collect([7])).toContain('nextTab')
  })

  it('respects an explicit override', () => {
    expect(collect([7], { prevTab: 7, nextTab: null })).toContain('prevTab')
    expect(collect([6], { prevTab: null, nextTab: null })).not.toContain(
      'prevTab'
    )
  })
})

describe('gamepad tab mapping', () => {
  it('defaults to L2/R2 and respects saved overrides', () => {
    expect(DEFAULT_GAMEPAD_BUTTONS.prevTab).toBe(6)
    expect(DEFAULT_GAMEPAD_BUTTONS.nextTab).toBe(7)
    expect(getMappedButtonFrom({}, 'prevTab')).toBe(6)
    expect(getMappedButtonFrom({ prevTab: 3 }, 'prevTab')).toBe(3)
    expect(getMappedButtonFrom({ prevTab: null }, 'prevTab')).toBeNull()
  })
})

const game = (extra: Partial<GameInfo> = {}) =>
  ({ app_name: '570', title: 'Dota 2', ...extra }) as GameInfo
const entry = { appName: '570', title: 'Dota 2' }
const none = { list: [], shown: [] }

describe('showsLogo', () => {
  const art_logo = 'logo.png'
  it.each([
    ['cover of the store', { art_logo }, true],
    ['own cover', { art_logo, overrides: { art_square: 'own' } }, false],
    ['own wide cover', { art_logo, overrides: { art_cover: 'own' } }, true],
    [
      'own cover, logo wanted',
      { art_logo, overrides: { art_square: 'own', show_logo: true } },
      true
    ],
    [
      'logo not wanted',
      { art_logo, overrides: { art_square: '', show_logo: false } },
      false
    ],
    ['no logo', { overrides: { show_logo: true } }, false],
    ['Amazon', { art_logo, runner: 'nile' as const }, false]
  ])('%s', (_name, extra: Partial<GameInfo>, shown) => {
    expect(showsLogo(game({ runner: 'legendary', ...extra }))).toBe(shown)
  })
})

describe('isGameHidden', () => {
  it('shows a plain game', () => {
    expect(isGameHidden(game(), none)).toBe(false)
  })

  it('hides a game the user hid', () => {
    expect(isGameHidden(game(), { list: [entry], shown: [] })).toBe(true)
  })

  it.each([{ licenseOnly: true }, { storeStatus: 'removed' as const }])(
    'hides %o by default',
    (extra) => {
      expect(isGameHidden(game(extra), none)).toBe(true)
    }
  )

  it('keeps delisted games visible', () => {
    expect(isGameHidden(game({ storeStatus: 'delisted' }), none)).toBe(false)
  })

  it('shows a default-hidden game once unhidden', () => {
    const removed = game({ storeStatus: 'removed' })
    expect(isGameHidden(removed, { list: [], shown: [entry] })).toBe(false)
  })

  it('hides again when the user hides it', () => {
    const removed = game({ licenseOnly: true })
    expect(isGameHidden(removed, { list: [entry], shown: [entry] })).toBe(true)
  })
})

describe('normalizeStoresFilters', () => {
  it('defaults every store to enabled when nothing was stored', () => {
    expect(normalizeStoresFilters(null)).toEqual(defaultStoresFilters)
    expect(normalizeStoresFilters(undefined)).toEqual(defaultStoresFilters)
  })

  it('keeps stored choices and defaults stores missing from the stored filters', () => {
    expect(
      normalizeStoresFilters({ legendary: true, gog: false, steam: false })
    ).toEqual({ ...defaultStoresFilters, gog: false, steam: false })
  })
})

describe('withStoreEnabled', () => {
  it('enables the store that was just logged into', () => {
    const filters = withStoreEnabled({ gog: false, legendary: false }, 'gog')

    expect(filters.gog).toBe(true)
  })

  it('keeps the other stored choices intact', () => {
    const filters = withStoreEnabled(
      { gog: false, legendary: false },
      'legendary'
    )

    expect(filters).toEqual({
      ...defaultStoresFilters,
      legendary: true,
      gog: false
    })
  })

  it('defaults every store to enabled when nothing was stored', () => {
    expect(withStoreEnabled(null, 'steam')).toEqual(defaultStoresFilters)
  })
})

describe('getProgressSummary', () => {
  it('renders the downloaded amount and percent in MiB', () => {
    expect(
      getProgressSummary({ bytes: 512.3, percent: 45, eta: '' }, 'mib')
    ).toBe('(512.3\u00A0MiB · 45%)')
  })

  it('converts the amount when decimal units are selected', () => {
    expect(
      getProgressSummary({ bytes: 512.3, percent: 45, eta: '' }, 'mb')
    ).toBe('(537.2\u00A0MB · 45%)')
  })

  it('re-formats an already completed row when the units change', () => {
    const completed = { bytes: 512.3, percent: 100, eta: '' }

    expect(getProgressSummary(completed, 'mib')).toBe('(512.3\u00A0MiB · 100%)')
    expect(getProgressSummary(completed, 'mb')).toBe('(537.2\u00A0MB · 100%)')
  })

  it('drops the value segment when the runner reported no bytes', () => {
    expect(getProgressSummary({ percent: 45, eta: '' }, 'mib')).toBe('(45%)')
  })

  it('still shows a percent when none was reported', () => {
    expect(getProgressSummary({ eta: '' }, 'mib')).toBe('(0%)')
  })
})

describe('rowAmountUnits', () => {
  it('follows the setting while the row has a numeric size', () => {
    expect(rowAmountUnits(true, 'mb')).toBe('mb')
    expect(rowAmountUnits(true, 'mib')).toBe('mib')
  })

  it('forces the binary family for legacy rows with a preformatted total', () => {
    expect(rowAmountUnits(false, 'mb')).toBe('mib')
  })
})

describe('limit text', () => {
  it('converts kbit to MiB/s', () => {
    expect(mibPerSecondFromKbit(400000)).toBeCloseTo(47.6837, 4)
    expect(mibPerSecondFromKbit(1000000)).toBeCloseTo(119.2093, 4)
    expect(mibPerSecondFromKbit(10000)).toBeCloseTo(1.1921, 4)
  })

  it('renders the rate with the Mbit/s constant', () => {
    expect(rateText(10000)).toBe('10\u00A0Mbit/s')
    expect(rateText(8000)).toBe('8\u00A0Mbit/s')
    expect(rateText(12345)).toBe('12.3\u00A0Mbit/s')
    expect(rateText(1000000)).toBe('1000\u00A0Mbit/s')
  })

  it('renders the equivalent in the selected units', () => {
    expect(equivalentText(400000, 'mib')).toBe('47.7\u00A0MiB/s')
    expect(equivalentText(400000, 'mb')).toBe('50\u00A0MB/s')
    expect(equivalentText(1000000, 'mb')).toBe('125\u00A0MB/s')
    expect(equivalentText(10000, 'mb')).toBe('1.3\u00A0MB/s')
    expect(equivalentText(10000, 'mib')).toBe('1.2\u00A0MiB/s')
  })

  it('keeps the documented preset list in kbit', () => {
    expect(PRESETS_KBIT).toEqual([
      10000, 25000, 50000, 100000, 250000, 500000, 1000000
    ])
  })
})

describe('isGoodieInstallInfo', () => {
  it('detects the zero-size goodie manifest', () => {
    expect(
      isGoodieInstallInfo({
        manifest: { disk_size: 0, download_size: 0 }
      } as InstallInfo)
    ).toBe(true)
  })

  it('keeps a normal manifest installable', () => {
    expect(
      isGoodieInstallInfo({
        manifest: { disk_size: 100, download_size: 50 }
      } as InstallInfo)
    ).toBe(false)
    expect(isGoodieInstallInfo({} as InstallInfo)).toBe(false)
  })
})

describe('truncateDescription', () => {
  it('keeps short descriptions untouched', () => {
    expect(truncateDescription('A short description.')).toBe(
      'A short description.'
    )
  })

  it('cuts long descriptions and marks the cut', () => {
    const text = 'word '.repeat(200).trim()
    const result = truncateDescription(text)

    expect(result.length).toBeLessThanOrEqual(DESCRIPTION_PREVIEW_LENGTH + 1)
    expect(result.endsWith('…')).toBe(true)
  })

  it('cuts at a word boundary', () => {
    const text = `${'a'.repeat(50)} ${'b'.repeat(50)} ${'c'.repeat(600)}`
    const result = truncateDescription(text, 120)

    expect(result).toBe(`${'a'.repeat(50)} ${'b'.repeat(50)}…`)
  })

  it('handles a long text without spaces', () => {
    const text = 'x'.repeat(700)
    const result = truncateDescription(text, 100)

    expect(result).toBe(`${'x'.repeat(100)}…`)
  })
})

function itchioGame(
  source?: GameInfo['itchio_source'],
  classification?: GameInfo['itchio_classification']
): GameInfo {
  return {
    itchio_source: source,
    itchio_classification: classification
  } as GameInfo
}

describe('itch.io filters', () => {
  it('identifies bundle games by their source', () => {
    expect(isItchioBundleGame(itchioGame('bundle'))).toBe(true)
    expect(isItchioBundleGame(itchioGame('owned'))).toBe(false)
    expect(isItchioBundleGame(itchioGame('collection'))).toBe(false)
    expect(isItchioBundleGame(itchioGame(undefined))).toBe(false)
  })

  it('identifies software by tool and asset classifications', () => {
    expect(isItchioSoftwareGame(itchioGame('owned', 'tool'))).toBe(true)
    expect(isItchioSoftwareGame(itchioGame('owned', 'assets'))).toBe(true)

    for (const classification of [
      'game',
      'game_mod',
      'physical_game',
      'soundtrack',
      'comic',
      'book',
      'other',
      undefined
    ] as const) {
      expect(isItchioSoftwareGame(itchioGame('owned', classification))).toBe(
        false
      )
    }
  })

  it('hides bundles and software by default', () => {
    expect(
      matchesItchioFilters(itchioGame('owned', 'game'), false, false)
    ).toBe(true)
    expect(matchesItchioFilters(itchioGame(undefined), false, false)).toBe(true)
    expect(matchesItchioFilters(itchioGame('bundle'), false, false)).toBe(false)
    expect(
      matchesItchioFilters(itchioGame('owned', 'tool'), false, false)
    ).toBe(false)
  })

  it('shows only bundles when the bundle filter is on', () => {
    expect(matchesItchioFilters(itchioGame('bundle'), true, false)).toBe(true)
    expect(matchesItchioFilters(itchioGame('owned', 'game'), true, false)).toBe(
      false
    )
    expect(
      matchesItchioFilters(itchioGame('bundle', 'tool'), true, false)
    ).toBe(false)
  })

  it('shows only software when the software filter is on', () => {
    expect(
      matchesItchioFilters(itchioGame('owned', 'assets'), false, true)
    ).toBe(true)
    expect(matchesItchioFilters(itchioGame('owned', 'game'), false, true)).toBe(
      false
    )
  })

  it('intersects both filters', () => {
    expect(matchesItchioFilters(itchioGame('bundle', 'tool'), true, true)).toBe(
      true
    )
    expect(matchesItchioFilters(itchioGame('bundle'), true, true)).toBe(false)
    expect(matchesItchioFilters(itchioGame('owned', 'tool'), true, true)).toBe(
      false
    )
  })
})

describe('getVisibleInstallTabs', () => {
  it('always starts with installation', () => {
    expect(
      getVisibleInstallTabs({
        hasComponents: false,
        hasDlcs: false,
        hasWine: false
      })
    ).toEqual(['installation'])
  })

  it.each`
    components | dlcs     | wine     | expected
    ${true}    | ${false} | ${false} | ${['installation', 'components']}
    ${false}   | ${true}  | ${false} | ${['installation', 'dlcs']}
    ${false}   | ${false} | ${true}  | ${['installation', 'wine']}
    ${true}    | ${true}  | ${true}  | ${['installation', 'components', 'dlcs', 'wine']}
  `(
    'components=$components dlcs=$dlcs wine=$wine',
    ({ components, dlcs, wine, expected }) => {
      expect(
        getVisibleInstallTabs({
          hasComponents: components,
          hasDlcs: dlcs,
          hasWine: wine
        })
      ).toEqual(expected)
    }
  )
})

describe('DLC master state', () => {
  const all = ['a', 'b', 'c']

  it('is none when nothing is selected', () => {
    expect(getDlcMasterState([], all)).toBe('none')
  })

  it('is partial when some are selected', () => {
    expect(getDlcMasterState(['a'], all)).toBe('partial')
  })

  it('is all when everything is selected', () => {
    expect(getDlcMasterState(all, all)).toBe('all')
  })

  it('ignores ids that are not in the list', () => {
    expect(getDlcMasterState(['a', 'z'], all)).toBe('partial')
  })

  it('selects everything from none or partial', () => {
    expect(toggleAllDlcs('none', all)).toEqual(all)
    expect(toggleAllDlcs('partial', all)).toEqual(all)
  })

  it('clears the selection when everything is selected', () => {
    expect(toggleAllDlcs('all', all)).toEqual([])
  })
})

describe('selectedInstallSize', () => {
  const base = { download_size: 10, disk_size: 20 }
  const dlcs = [
    { app_name: '2', title: 'B', download_size: 1, disk_size: 2 },
    { app_name: '3', title: 'C', download_size: 4, disk_size: 8 },
    { app_name: '4', title: 'D' }
  ]

  it('adds only the picked DLCs', () => {
    expect(selectedInstallSize(base, dlcs, ['3', '4'])).toEqual({
      download_size: 14,
      disk_size: 28
    })
  })

  it('is the base size with no DLCs', () => {
    expect(selectedInstallSize(base, dlcs, [])).toEqual(base)
  })
})

const wine = (
  bin: string,
  name: string,
  type: WineInstallation['type'] = 'proton'
): WineInstallation => ({ bin, name, type })

describe('selectDefaultWineVersion', () => {
  it('returns the configured version when it is installed', () => {
    const configured = wine('/proton/GE-Proton11-14/proton', 'GE-Proton11-14')
    const list = [
      wine('/proton/GE-Proton-latest/proton', 'GE-Proton-latest'),
      wine('/proton/GE-Proton11-14/proton', 'GE-Proton11-14')
    ]

    expect(selectDefaultWineVersion(configured, list)).toEqual({
      bin: '/proton/GE-Proton11-14/proton',
      name: 'GE-Proton11-14',
      type: 'proton'
    })
  })

  it('falls back to the first entry when the configured version is missing', () => {
    const configured = wine('/proton/GE-Proton10-1/proton', 'GE-Proton10-1')
    const list = [
      wine('/proton/GE-Proton-latest/proton', 'GE-Proton-latest'),
      wine('/proton/GE-Proton11-14/proton', 'GE-Proton11-14')
    ]

    expect(selectDefaultWineVersion(configured, list)?.bin).toBe(
      '/proton/GE-Proton-latest/proton'
    )
    expect(selectDefaultWineVersion(undefined, list)?.bin).toBe(
      '/proton/GE-Proton-latest/proton'
    )
    expect(selectDefaultWineVersion(null, list)?.bin).toBe(
      '/proton/GE-Proton-latest/proton'
    )
  })

  it('returns undefined for an empty list', () => {
    const configured = wine('/proton/GE-Proton11-14/proton', 'GE-Proton11-14')

    expect(selectDefaultWineVersion(configured, [])).toBeUndefined()
    expect(selectDefaultWineVersion(undefined, [])).toBeUndefined()
  })

  it('matches by binary path when display names are duplicated', () => {
    const configured = wine('/custom/wine/bin/wine', 'wine-ge-custom')
    const list = [
      wine('/lutris/wine-ge-custom/bin/wine', 'wine-ge-custom', 'wine'),
      wine('/custom/wine/bin/wine', 'wine-ge-custom', 'wine')
    ]

    expect(selectDefaultWineVersion(configured, list)?.bin).toBe(
      '/custom/wine/bin/wine'
    )
  })

  it('matches crossover entries by binary path as well', () => {
    const configured = wine(
      '/Applications/CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine',
      'CrossOver',
      'crossover'
    )
    const list = [
      wine('/Users/me/wine/bin/wine', 'wine-8.0', 'wine'),
      wine(
        '/Applications/CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine',
        'CrossOver',
        'crossover'
      )
    ]

    expect(selectDefaultWineVersion(configured, list)?.bin).toBe(
      '/Applications/CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine'
    )
  })
})

describe('repickWineVersion', () => {
  const configured = wine('/proton/GE-Proton11-14/proton', 'GE-Proton11-14')
  const alias = wine('/proton/GE-Proton-latest/proton', 'GE-Proton-latest')

  it('re-applies the configured default after a parent reset', () => {
    expect(
      repickWineVersion(undefined, configured, [alias, configured], false)?.bin
    ).toBe(configured.bin)
  })

  it('falls back to the first entry when the configured version is gone', () => {
    expect(repickWineVersion(undefined, configured, [alias], false)?.bin).toBe(
      alias.bin
    )
  })

  it('never replaces a user pick on a refetch', () => {
    const picked = wine('/wine/8.0/bin/wine', 'wine-8.0', 'wine')

    expect(
      repickWineVersion(picked, configured, [picked, alias, configured], true)
        ?.bin
    ).toBe(picked.bin)
  })

  it('returns the list entry, not the caller object, when the name changed', () => {
    const stale = wine('/opt/wine/bin/wine', 'wine-8.0', 'wine')
    const renamed = wine('/opt/wine/bin/wine', 'wine-9.0', 'wine')

    const result = repickWineVersion(stale, undefined, [renamed], true)

    expect(result).toBe(renamed)
    expect(result?.name).toBe('wine-9.0')
  })

  it('clears a dropped user pick instead of swapping to the default', () => {
    const picked = wine('/gone/wine/bin/wine', 'wine-9', 'wine')

    expect(repickWineVersion(picked, configured, [alias], true)).toBeUndefined()
  })

  it('reports a dropped selection as unlisted so install can be blocked', () => {
    const picked = wine('/gone/wine/bin/wine', 'wine-9', 'wine')

    expect(isWineVersionListed(picked, [alias])).toBe(false)
    expect(isWineVersionListed(alias, [alias])).toBe(true)
    expect(isWineVersionListed(undefined, [alias])).toBe(false)
  })

  it('re-picks the default for a dropped selection the user did not make', () => {
    const stale = wine('/gone/wine/bin/wine', 'wine-9', 'wine')

    expect(
      repickWineVersion(stale, configured, [alias, configured], false)?.bin
    ).toBe(configured.bin)
  })
})

const translate = (key: string) =>
  key.split('.').reduce<unknown>((value, part) => {
    if (value && typeof value === 'object') {
      return (value as Record<string, unknown>)[part]
    }
    return undefined
  }, en) as string

const linuxEntries = resolveSettingsSearchEntries('linux', translate)
const macEntries = resolveSettingsSearchEntries('darwin', translate)
const winEntries = resolveSettingsSearchEntries('win32', translate)

describe('games settings search entries', () => {
  it('indexes the linux game defaults', () => {
    expect(linuxEntries).toContainEqual(
      expect.objectContaining({
        id: 'setWineVersion',
        tab: 'games_settings',
        panel: 'wine',
        title: 'Wine version'
      })
    )
    expect(linuxEntries).toContainEqual(
      expect.objectContaining({
        id: 'hdrMode',
        tab: 'games_settings',
        panel: 'wine',
        title: 'HDR'
      })
    )
    expect(linuxEntries).toContainEqual(
      expect.objectContaining({
        id: 'enableHDR',
        tab: 'games_settings',
        panel: 'gamescope',
        title: 'Enable HDR'
      })
    )
    expect(linuxEntries).toContainEqual(
      expect.objectContaining({
        id: 'enableEsync',
        tab: 'games_settings',
        panel: 'legacy',
        title: 'Enable Esync (legacy)'
      })
    )
  })

  it('keeps mac-only rows out of the linux index', () => {
    expect(linuxEntries.some((entry) => entry.title === 'Enable Msync')).toBe(
      false
    )
    expect(
      linuxEntries.some((entry) => entry.title === 'Crossover/Wine version')
    ).toBe(false)
    expect(linuxEntries.some((entry) => entry.title === 'Enable HDR')).toBe(
      true
    )
  })

  it('indexes the mac game defaults', () => {
    expect(macEntries).toContainEqual(
      expect.objectContaining({
        id: 'setWineVersion',
        tab: 'games_settings',
        panel: 'wine',
        title: 'Crossover/Wine version'
      })
    )
    expect(macEntries).toContainEqual(
      expect.objectContaining({
        id: 'enableMsync',
        tab: 'games_settings',
        panel: 'wine',
        title: 'Enable Msync'
      })
    )
    expect(macEntries.some((entry) => entry.title === 'Wine version')).toBe(
      false
    )
    expect(
      macEntries.some((entry) => entry.title === 'Enable Esync (legacy)')
    ).toBe(false)
  })

  it('keeps game defaults out of the windows index', () => {
    expect(winEntries.some((entry) => entry.tab === 'games_settings')).toBe(
      false
    )
  })

  it('finds game settings by title and keeps the target panel', () => {
    expect(searchSettings(linuxEntries, 'wine version')[0]).toMatchObject({
      id: 'setWineVersion',
      tab: 'games_settings',
      panel: 'wine'
    })
    expect(searchSettings(linuxEntries, 'hdr')[0]).toMatchObject({
      id: 'hdrMode',
      panel: 'wine'
    })
    expect(searchSettings(linuxEntries, 'wrapper command')[0]).toMatchObject({
      tab: 'games_settings',
      panel: 'advanced',
      title: 'Wrapper command:'
    })
    expect(
      searchSettings(linuxEntries, 'environment variables')[0]
    ).toMatchObject({
      id: 'new-env-key',
      panel: 'advanced'
    })
  })
})

describe('game settings panel names', () => {
  it('finds the game defaults panels by their tab labels', () => {
    for (const [query, panel] of [
      ['advanced', 'advanced'],
      ['gamescope', 'gamescope'],
      ['wine', 'wine'],
      ['legacy', 'legacy']
    ]) {
      const results = searchSettings(linuxEntries, query)
      expect(results.length).toBeGreaterThan(0)
      expect(results.some((entry) => entry.panel === panel)).toBe(true)
    }
  })

  it('keeps the panel aliases platform-aware', () => {
    expect(
      searchSettings(macEntries, 'wine').some((entry) => entry.panel === 'wine')
    ).toBe(true)
    expect(
      searchSettings(macEntries, 'advanced').some(
        (entry) => entry.panel === 'advanced'
      )
    ).toBe(true)
    expect(searchSettings(macEntries, 'gamescope')).toHaveLength(0)
    expect(searchSettings(winEntries, 'advanced')).toHaveLength(0)
  })
})

describe('formatReleaseDate', () => {
  it('formats with the canonical locale for an underscored tag', () => {
    const expected = new Date(2024, 2, 5).toLocaleDateString('pt-BR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })

    expect(() => formatReleaseDate('2024-03-05', 'pt_BR')).not.toThrow()
    expect(formatReleaseDate('2024-03-05', 'pt_BR')).toBe(expected)
  })

  it('falls back to English for an invalid language tag', () => {
    const expected = new Date(2024, 2, 5).toLocaleDateString('en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })

    expect(formatReleaseDate('2024-03-05', 'not_a_tag')).toBe(expected)
  })

  it('returns non-ISO input unchanged', () => {
    expect(formatReleaseDate('March 2024', 'pt_BR')).toBe('March 2024')
    expect(formatReleaseDate('', 'pt_BR')).toBe('')
  })
})

describe('getReleaseDate', () => {
  it.each([
    '2021-05-04',
    '2021-05-04T00:00:00Z',
    '2021-05-04T23:00:00Z',
    'May 4, 2021'
  ])('keeps the day of %s in every time zone', (date) => {
    const native = {
      linux: false,
      linuxNative: false,
      mac: false,
      macNative: false
    }
    expect(getReleaseDate(undefined, date, native, 'en')).toBe('May 4, 2021')
  })
})

describe('getFirstLetter', () => {
  it.each([
    ['Doom', 'D'],
    ['The Witcher', 'W'],
    ['\u00c9lan', 'E'],
    ['7 Days', '#'],
    ['\u4ed9\u5251', undefined]
  ])('lists %s under %s', (title, letter) => {
    expect(getFirstLetter(game({ title }))).toBe(letter)
  })
})

describe('useDisplayUnits', () => {
  it('defaults to mib when no setting was loaded', () => {
    expect(useDisplayUnits.getState().units).toBe('mib')
  })

  it('updates readers when the setting flips', () => {
    useDisplayUnits.getState().setUnits('mb')
    expect(useDisplayUnits.getState().units).toBe('mb')

    useDisplayUnits.getState().setUnits('mib')
  })
})
