export type SettingsSearchTab =
  | 'general'
  | 'accessibility'
  | 'gamepad'
  | 'runners'
  | 'advanced'
  | 'games_settings'

type GamesSettingsPanel =
  | 'wine'
  | 'other'
  | 'advanced'
  | 'saves'
  | 'gamescope'
  | 'legacy'

interface SettingsSearchEntry {
  /** The control's htmlId, used to scroll to and focus it. */
  id?: string
  tab: SettingsSearchTab
  /** SettingsCard title key, shown as the result context. */
  sectionKey: string
  /** Setting title key. Only this text is searched. */
  titleKey: string
  /** Hide entries that do not exist on the current platform. */
  platforms?: NodeJS.Platform[]
  /** Inner GamesSettings tab to open before scrolling. */
  panel?: GamesSettingsPanel
}

export interface ResolvedSettingsSearchEntry extends SettingsSearchEntry {
  title: string
  section: string
  /** Extra terms that should find this entry, such as its tab or panel name. */
  aliases: string[]
}

type Row = [title: string, id?: string, ...platforms: NodeJS.Platform[]]

const section = (
  tab: SettingsSearchTab,
  sectionKey: string,
  panel: SettingsSearchEntry['panel'],
  ...rows: Row[]
): SettingsSearchEntry[] =>
  rows.map(([titleKey, id, ...platforms]) => ({
    id,
    tab,
    panel,
    sectionKey,
    titleKey,
    platforms: platforms.length ? platforms : undefined
  }))

const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
  ...section(
    'general',
    'settings.section.appearance',
    undefined,
    ['setting.select_theme', 'theme_selector'],
    ['setting.logo.title', 'logo_selector'],
    ['setting.program-icon.title', 'programIconColor', 'linux', 'win32'],
    ['setting.program-icon.light', 'lightIcon', 'linux', 'win32'],
    ['setting.custom_themes_path', 'custom_themes_path'],
    ['setting.frameless-window.description', 'framelessWindow'],
    ['setting.library_top_section', 'library_top_section_selector']
  ),
  ...section('general', 'settings.section.language', undefined, [
    'setting.language',
    'languageSelector'
  ]),
  ...section(
    'general',
    'settings.section.locations',
    undefined,
    ['setting.default-install-path', 'default_install_path'],
    ['setting.defaultWinePrefix', 'selectDefaultWinePrefix', 'linux', 'darwin']
  ),
  ...section(
    'general',
    'settings.section.downloads',
    undefined,
    ['setting.autoUpdateGames', 'autoUpdateGames'],
    ['setting.maxworkers', 'max_workers'],
    [
      'setting.steamPlatformSwitchInstall',
      'steamPlatformSwitchInstall',
      'linux'
    ],
    ['setting.units', 'units_selector']
  ),
  ...section(
    'general',
    'settings.section.gameplay',
    undefined,
    ['setting.minimize-on-launch', 'minimizeOnLaunch'],
    ['setting.black-screen', 'blackScreen', 'win32'],
    ['setting.launch-delay.label', 'launchDelay'],
    ['setting.start-steam', 'startSteam', 'win32'],
    ['setting.disable-tracking', 'disableGameTracking', 'win32'],
    ['setting.disablePlaytimeSync', 'disablePlaytimeSync'],
    ['setting.backupSaves', 'backupSaves'],
    ['setting.adddesktopshortcuts', 'shortcutsToDesktop', 'linux', 'win32'],
    ['setting.addgamestostartmenu', 'shortcutsToMenu', 'linux', 'win32'],
    ['setting.addgamestoapplications', 'shortcutsToMenu', 'darwin'],
    ['setting.addgamestosteam', 'shortcutsToSteam']
  ),
  ...section(
    'general',
    'settings.section.system',
    undefined,
    ['setting.no-tray-icon', 'noTrayIcon'],
    ['setting.exit-to-tray', 'exitToTray'],
    ['setting.start-in-tray', 'startInTray'],
    ['setting.start-in-console-mode', 'startInConsoleMode'],
    ['setting.remember-console-mode', 'rememberConsoleMode'],
    ['setting.check-for-app-updates', 'checkForAppUpdates'],
    ['setting.hideChangelogsOnStartup', 'hideChangelogsOnStartup'],
    ['setting.free-games.title', 'freeGameNotifications']
  ),
  ...section('accessibility', 'accessibility.section.appearance', undefined, [
    'accessibility.zoom',
    'zoomLevel'
  ]),
  ...section('accessibility', 'accessibility.title', undefined, [
    'accessibility.fonts',
    'content-font-family'
  ]),
  ...section(
    'accessibility',
    'accessibility.section.library',
    undefined,
    ['accessibility.all_tiles_in_color', 'setAllTitlesInColor'],
    ['accessibility.titles_always_visible', 'setTitlesAlwaysVisible']
  ),
  ...section(
    'accessibility',
    'accessibility.section.motion',
    undefined,
    ['accessibility.disable_animations', 'disableAnimations'],
    ['accessibility.disable_smooth_scrolling', 'disableSmoothScrolling'],
    [
      'accessibility.disable_dialog_backdrop_close',
      'disableDialogBackdropClose'
    ]
  ),
  ...section('general', 'settings.section.privacy', undefined, [
    'setting.discordRPC',
    'discordRPC'
  ]),
  ...section(
    'gamepad',
    'settings.section.controller',
    undefined,
    ['setting.disable_controller', 'disableController'],
    [
      'setting.enable-controller-in-console-mode',
      'enableControllerInConsoleMode'
    ],
    ['setting.gamepad-deadzone', 'gamepadDeadzone'],
    ['setting.disable_guide_button', 'disableGuideButton'],
    ['setting.gamepad-initial-repeat-delay', 'gamePadDelayRepeat'],
    ['setting.gamepad-repeat-frequency', 'gamePadRepeatRate']
  ),
  ...section(
    'gamepad',
    'settings.gamepad.buttonMapping.title',
    undefined,
    ['settings.gamepad.button.main', 'gamepad-binding-mainAction'],
    ['settings.gamepad.button.back', 'gamepad-binding-back'],
    ['settings.gamepad.button.alt', 'gamepad-binding-altAction'],
    ['settings.gamepad.button.context', 'gamepad-binding-rightClick'],
    ['settings.gamepad.button.prevPage', 'gamepad-binding-prevPage'],
    ['settings.gamepad.button.nextPage', 'gamepad-binding-nextPage'],
    ['settings.gamepad.button.prevTab', 'gamepad-binding-prevTab'],
    ['settings.gamepad.button.nextTab', 'gamepad-binding-nextTab'],
    ['settings.gamepad.button.enter', 'gamepad-binding-enter'],
    ['settings.gamepad.button.guide', 'gamepad-binding-guide']
  ),
  ...section(
    'runners',
    'settings.section.epic',
    undefined,
    ['setting.alt-legendary-bin', 'setting-alt-legendary'],
    ['setting.legendary-api-timeout', 'setting-legendary-api-timeout'],
    ['setting.egs-sync', 'syncToggle', 'win32'],
    ['setting.egs-sync', 'set_epic_sync_path', 'linux', 'darwin']
  ),
  ...section(
    'runners',
    'settings.section.gog',
    undefined,
    ['setting.alt-gogdl-bin', 'setting-alt-gogdl'],
    ['setting.disable_gog_presence', 'disableGOGPresence']
  ),
  ...section('runners', 'settings.section.amazon', undefined, [
    'setting.alt-nile-bin',
    'setting-alt-nile'
  ]),
  ...section(
    'runners',
    'settings.section.steam',
    undefined,
    ['setting.alt-aurelia-bin', 'setting-alt-aurelia'],
    ['setting.default-steam-path', 'default_steam_path'],
    ['setting.show_valve_proton.label', 'showValveProton', 'linux'],
    ['setting.steam_linux_runtime.enabled', 'steamLinuxRuntime', 'linux'],
    [
      'setting.steam_linux_runtime.auto-install',
      'steamLinuxRuntimeAutoInstall',
      'linux'
    ],
    ['setting.aurelia-idle-timeout', 'setting-aurelia-idle-timeout']
  ),
  ...section('runners', 'settings.section.itchio', undefined, [
    'setting.itchio-collections.label',
    'itchioCollections'
  ]),
  ...section('advanced', 'settings.section.integrations', undefined, [
    'settings.steamgriddb.apikey.title',
    'steamgriddb-api-key'
  ]),
  ...section(
    'advanced',
    'settings.section.behaviour',
    undefined,
    ['setting.download-no-https', 'downloadNoHttps'],
    ['setting.disable_logs', 'disableLogs'],
    ['setting.disableDiscounts', 'disableDiscounts'],
    [
      'setting.allow_installation_broken_anticheat.label',
      'disableAnticheatCheck'
    ],
    ['setting.hide-window-on-protocol-launch', 'hideWindowOnProtocolLaunch']
  ),
  ...section(
    'advanced',
    'settings.section.experimental',
    undefined,
    ['setting.experimental_features.enableHelp', 'enableHelp'],
    ['setting.experimental_features.cometSupport', 'cometSupport'],
    [
      'setting.experimental_features.steamExperimentalSupport',
      'steamExperimentalSupport',
      'darwin'
    ]
  ),
  ...section('advanced', 'settings.section.eosOverlay', undefined, [
    'settings.section.eosOverlay'
  ]),
  ...section(
    'advanced',
    'settings.section.maintenance',
    undefined,
    ['settings.custom_css.title', 'customCSSArea'],
    ['settings.advanced.title.refreshGames'],
    ['settings.advanced.title.clearCache'],
    ['settings.advanced.title.clearImagesCache'],
    ['settings.advanced.title.resetApp']
  ),
  ...section(
    'games_settings',
    'settings.section.wineVersion',
    'wine',
    ['setting.wineversion', 'setWineVersion', 'linux'],
    ['setting.crossover-version', 'setWineVersion', 'darwin'],
    ['setting.wineprefix', 'selectWinePrefix', 'linux', 'darwin'],
    ['setting.winecrossoverbottle', 'crossoverBottle', 'darwin']
  ),
  ...section(
    'games_settings',
    'settings.section.graphics',
    'wine',
    ['setting.autodxvk', 'autodxvk', 'linux', 'darwin'],
    ['setting.autodxvknvapi', 'autodxvknvapi', 'linux'],
    ['setting.autovkd3d', 'autovkd3d', 'linux'],
    ['setting.nvapiMode.label', 'nvapiMode', 'linux'],
    ['setting.fsr4Upgrade', 'fsr4Upgrade', 'linux'],
    ['setting.dlssUpgrade', 'dlssUpgrade', 'linux'],
    ['setting.useOptiScaler', 'useOptiScaler', 'linux'],
    ['setting.hdrMode.label', 'hdrMode', 'linux'],
    ['setting.dxfpslimit', 'enableDXVKFpsLimit', 'darwin']
  ),
  ...section(
    'games_settings',
    'settings.section.winePerformance',
    'wine',
    ['setting.fsync', 'fsyncToggle', 'linux'],
    ['setting.disableNTSync', 'disableNTSync', 'linux'],
    ['setting.wineWayland', 'wineWaylandToggle', 'linux'],
    ['setting.WoW64', 'WoW64Toggle', 'linux'],
    ['setting.msync', 'msyncToggle', 'darwin'],
    ['setting.advertiseAvxForRosetta', 'advertiseAvxForRosettaToggle', 'darwin']
  ),
  ...section(
    'games_settings',
    'settings.section.performance',
    'other',
    ['setting.showfps', 'showFPS', 'linux'],
    ['setting.showMetalOverlay', 'showFPS', 'darwin'],
    ['setting.mangohud', 'mongohud', 'linux'],
    ['setting.gamemode', 'gamemode', 'linux'],
    ['setting.nvidiaprime.description', 'nvidiaPrime', 'linux']
  ),
  ...section(
    'games_settings',
    'settings.section.runtimes',
    'other',
    ['setting.preferSystemLibs', 'systemLibsToggle', 'linux'],
    ['setting.steamRuntime.defaultLabel', 'steamruntime', 'linux']
  ),
  ...section('games_settings', 'settings.section.launch', 'advanced', [
    'setting.verboseLogs.description',
    'verboseLogs',
    'linux',
    'darwin'
  ]),
  ...section(
    'games_settings',
    'setting.scripts',
    'advanced',
    [
      'setting.before-launch-script-path',
      'before-launch-script-path',
      'linux',
      'darwin'
    ],
    [
      'setting.after-launch-script-path',
      'after-launch-script-path',
      'linux',
      'darwin'
    ]
  ),
  ...section(
    'games_settings',
    'settings.section.environment',
    'advanced',
    ['options.wrapper.title', undefined, 'linux', 'darwin'],
    ['options.advanced.title', 'new-env-key', 'linux', 'darwin']
  ),
  ...section(
    'games_settings',
    'settings.section.umu',
    'advanced',
    ['setting.umuGameId', 'umuGameId', 'linux'],
    ['setting.disableProtonFixes', 'disableProtonFixes', 'linux']
  ),
  ...section('games_settings', 'settings.section.language', 'advanced', [
    'setting.prefered_language',
    'prefered-language',
    'linux',
    'darwin'
  ]),
  ...section(
    'games_settings',
    'settings.section.gamescopeUpscaling',
    'gamescope',
    ['setting.gamescope.enableUpscaling', 'gamescopeUpscaleToggle', 'linux'],
    ['options.gamescope.upscaleMethod', 'upscaleMethod', 'linux'],
    ['options.gamescope.gameWidth', 'gameWidth', 'linux'],
    ['options.gamescope.gameHeight', 'gameHeight', 'linux'],
    ['options.gamescope.upscaleWidth', 'upscaleWidth', 'linux'],
    ['options.gamescope.upscaleHeight', 'upscaleHeight', 'linux'],
    ['options.gamescope.windowType', 'windowType', 'linux']
  ),
  ...section(
    'games_settings',
    'settings.section.gamescopeLimiter',
    'gamescope',
    ['setting.gamescope.enableLimiter', 'gamescopeLimiterToggle', 'linux'],
    ['options.gamescope.fpsLimiter', 'fpsLimiter', 'linux'],
    ['options.gamescope.fpsLimiterNoFocus', 'fpsLimiterNoFocus', 'linux']
  ),
  ...section(
    'games_settings',
    'settings.section.gamescopeDisplay',
    'gamescope',
    [
      'setting.gamescope.enableForceGrabCursor',
      'gamescopeForceGrabCursorToggle',
      'linux'
    ],
    ['setting.gamescope.enableHDR', 'gamescopeHDRToggle', 'linux'],
    [
      'setting.gamescope.enableAdaptiveSync',
      'gamescopeAdaptiveSyncToggle',
      'linux'
    ]
  ),
  ...section(
    'games_settings',
    'settings.section.gamescopeAdditionalOptions',
    'gamescope',
    ['options.gamescope.additionalOptions', 'additionalOptions', 'linux']
  ),
  ...section('games_settings', 'settings.section.legacySync', 'legacy', [
    'setting.esync',
    'esyncToggle',
    'linux'
  ]),
  ...section(
    'games_settings',
    'settings.section.legacyGraphics',
    'legacy',
    ['setting.enableFSRHack', 'enableFSR', 'linux'],
    ['setting.dxfpslimit', 'enableDXVKFpsLimit', 'linux']
  ),
  ...section(
    'games_settings',
    'settings.section.anticheat',
    'legacy',
    ['settings.eacRuntime.name', 'eacRuntime', 'linux'],
    ['settings.battlEyeRuntime.name', 'battlEyeRuntime', 'linux']
  )
]

type Translate = (key: string) => string

const GAMES_PANEL_LABEL_KEYS: Record<string, string> = {
  wine: 'settings.section.wineVersion',
  other: 'settings.navbar.other',
  advanced: 'settings.navbar.advanced',
  saves: 'settings.navbar.sync',
  gamescope: 'settings.navbar.gamescope',
  legacy: 'settings.navbar.legacy'
}

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()

export const resolveSettingsSearchEntries = (
  platform: NodeJS.Platform,
  t: Translate
): ResolvedSettingsSearchEntry[] =>
  SETTINGS_SEARCH_ENTRIES.filter(
    (entry) => !entry.platforms || entry.platforms.includes(platform)
  ).map((entry) => ({
    ...entry,
    title: t(entry.titleKey),
    section: t(entry.sectionKey),
    aliases:
      entry.tab === 'games_settings' && entry.panel
        ? [t(GAMES_PANEL_LABEL_KEYS[entry.panel])]
        : []
  }))

export const searchSettings = (
  entries: ResolvedSettingsSearchEntry[],
  query: string
): ResolvedSettingsSearchEntry[] => {
  const normalizedQuery = normalize(query)
  if (!normalizedQuery) return []

  const tokens = normalizedQuery.split(' ')
  const matches: Array<{
    entry: ResolvedSettingsSearchEntry
    score: number
  }> = []

  for (const entry of entries) {
    const title = normalize(entry.title)
    const aliases = entry.aliases.map(normalize)
    let score: number | null = null

    if (title === normalizedQuery) {
      score = 0
    } else if (title.startsWith(normalizedQuery)) {
      score = 1
    } else if (title.includes(normalizedQuery)) {
      score = 2
    } else if (aliases.includes(normalizedQuery)) {
      score = 2
    } else if (aliases.some((alias) => alias.includes(normalizedQuery))) {
      score = 3
    } else if (
      tokens.every(
        (token) =>
          title.includes(token) ||
          aliases.some((alias) => alias.includes(token))
      )
    ) {
      score = 4
    }

    if (score !== null) {
      matches.push({ entry, score })
    }
  }

  return matches
    .sort(
      (a, b) => a.score - b.score || a.entry.title.localeCompare(b.entry.title)
    )
    .slice(0, 12)
    .map(({ entry }) => entry)
}
