import React, { PureComponent } from 'react'

import {
  GameInfo,
  GameStatus,
  HiddenGame,
  InstalledInfo,
  RefreshOptions,
  Runner,
  LibraryTopSectionOptions,
  ExperimentalFeatures,
  Status
} from 'common/types'
import {
  ContextType,
  DialogModalOptions,
  HelpItem,
  StoresFilters
} from 'frontend/types'
import { withTranslation, WithTranslation } from 'react-i18next'
import { shallow } from 'zustand/shallow'
import { getGameInfo } from '../helpers'
import { shouldCloseStopInstallationDialog } from '../helpers/stopInstallation'
import { t } from 'i18next'

import { gamePaths } from 'common/utils'
import { GameCheckResult } from 'frontend/components/UI/GameCheck'
import ContextProvider from './ContextProvider'
import { openInstallGameModal } from './InstallGameModal'
import { clearInstallProgress } from './InstallProgress'

import {
  configStore,
  gogConfigStore,
  gogInstalledGamesStore,
  gogLibraryStore,
  humbleBundleLibraryStore,
  eaLibraryStore,
  ubisoftLibraryStore,
  humbleBundleConfigStore,
  libraryStore,
  nileConfigStore,
  nileLibraryStore,
  itchioConfigStore,
  itchioLibraryStore,
  sideloadLibrary,
  zoomConfigStore,
  zoomInstalledGamesStore,
  zoomLibraryStore,
  steamConfigStore,
  steamInstalledGamesStore,
  steamLibraryStore
} from '../helpers/electronStores'
import { DEFAULT_THEME, isBuiltinTheme, migrateTheme } from '../helpers/themes'
import { withStoreEnabled, attachGameOverrides } from '../helpers/games'
import { NileRegisterData } from 'common/types/nile'
import { ItchioOAuthCodeData, ItchioRegisterData } from 'common/types/itchio'
import { SteamLoginData } from 'common/types/steam'
import useGlobalState from './GlobalStateV2'

const storage: Storage = window.localStorage
const globalSettings = configStore.get_nodefault('settings')

const RTL_LANGUAGES = ['fa', 'ar', 'he']

function isSteamEnabled(features?: ExperimentalFeatures) {
  return (
    window.platform !== 'darwin' || features?.steamExperimentalSupport === true
  )
}

interface Props extends WithTranslation {
  children: React.ReactNode
}

// The fields of a store, without its actions
type Fields<T> = {
  [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K]
}

type StateProps = { [K in StoreKey]: Fields<ContextType[K]> } & Pick<
  ContextType,
  | 'gameUpdates'
  | 'language'
  | 'libraryStatus'
  | 'libraryTopSection'
  | 'platform'
  | 'isIntelMac'
  | 'isLinuxArm'
  | 'refreshing'
  | 'refreshingInTheBackground'
  | 'isCheckingGames'
  | 'currentCustomCategories'
  | 'theme'
  | 'isFullscreen'
  | 'isFrameless'
  | 'zoomPercent'
  | 'allTilesInColor'
  | 'titlesAlwaysVisible'
  | 'activeController'
  | 'connectivity'
  | 'dialogModalOptions'
  | 'hideChangelogsOnStartup'
  | 'disableDiscounts'
  | 'lastChangelogShown'
  | 'experimentalFeatures'
  | 'disableDialogBackdropClose'
  | 'disableAnimations'
> & {
    hiddenGames: HiddenGame[]
    shownGames: HiddenGame[]
    favouriteGames: HiddenGame[]
    customCategories: Record<string, string[]>
    primaryFontFamily: string
    secondaryFontFamily: string
    sideloadedLibrary: GameInfo[]
    helpItems: ContextType['help']['items']
  }

// function to load the new key or fallback to the old one
const loadCurrentCategories = () => {
  const current = storage.getItem('current_custom_categories')
  if (current) return JSON.parse(current) as string[]
  const single = storage.getItem('current_custom_category')
  return single ? [single] : []
}

type GameOverride = NonNullable<GameInfo['overrides']>

const currentOverrides = () => useGlobalState.getState().gameOverrides

const applyGameOverrides = (
  lib: GameInfo[],
  overrides: Record<string, GameOverride> = currentOverrides()
) => attachGameOverrides(lib, overrides)

function withInstalled(games: GameInfo[], installed: InstalledInfo[]) {
  const byName = new Map(installed.map((info) => [info.appName, info]))
  for (const game of games) {
    const info = byName.get(game.app_name)
    if (info) {
      game.install = info
      game.is_installed = true
    }
  }
  return games
}

type StoreKey =
  | 'epic'
  | 'gog'
  | 'amazon'
  | 'zoom'
  | 'itchio'
  | 'steam'
  | 'humbleBundle'
  | 'ea'
  | 'ubisoft'

const stores: Record<StoreKey, { runner: Runner; read: () => GameInfo[] }> = {
  epic: { runner: 'legendary', read: () => libraryStore.get('library', []) },
  gog: {
    runner: 'gog',
    read: () =>
      withInstalled(
        gogLibraryStore.get('games', []),
        gogInstalledGamesStore.get('installed', [])
      )
  },
  amazon: { runner: 'nile', read: () => nileLibraryStore.get('library', []) },
  zoom: {
    runner: 'zoom',
    read: () =>
      withInstalled(
        zoomLibraryStore.get('games', []),
        zoomInstalledGamesStore.get('installed', [])
      )
  },
  itchio: {
    runner: 'itchio',
    read: () => itchioLibraryStore.get('library', [])
  },
  steam: {
    runner: 'steam',
    read: () =>
      steamConfigStore.get_nodefault('username')
        ? withInstalled(
            steamLibraryStore.get('games', []),
            steamInstalledGamesStore.get('installed', [])
          )
        : []
  },
  humbleBundle: {
    runner: 'humble-bundle',
    read: () => humbleBundleLibraryStore.get('games', [])
  },
  ea: { runner: 'ea', read: () => eaLibraryStore.get('games', []) },
  ubisoft: {
    runner: 'ubisoft',
    read: () => ubisoftLibraryStore.get('games', [])
  }
}
const storeKeys = Object.keys(stores) as StoreKey[]

const loadLibrary = (
  store: StoreKey,
  overrides?: Record<string, GameOverride>
) => applyGameOverrides(stores[store].read(), overrides)

const loadSideloaded = (overrides?: Record<string, GameOverride>) =>
  applyGameOverrides(sideloadLibrary.get('games', []), overrides)

/** Games in these states keep the computer awake */
const PENDING: Status[] = [
  'installing',
  'updating',
  'launching',
  'playing',
  'redist',
  'winetricks',
  'extracting',
  'repairing',
  'moving',
  'syncing-saves',
  'uninstalling'
]

const NO_GAMES: GameInfo[] = []

class GlobalState extends PureComponent<Props> {
  state: StateProps = {
    epic: {
      library: loadLibrary('epic'),
      username: configStore.get_nodefault('userInfo.displayName')
    },
    gog: {
      library: loadLibrary('gog'),
      username: gogConfigStore.get_nodefault('userData.username')
    },
    amazon: {
      library: loadLibrary('amazon'),
      user_id: nileConfigStore.get_nodefault('userData.user_id'),
      username: nileConfigStore.get_nodefault('userData.name')
    },
    zoom: {
      library: loadLibrary('zoom'),
      username: zoomConfigStore.get_nodefault('username')
    },
    itchio: {
      library: loadLibrary('itchio'),
      username: itchioConfigStore.get_nodefault('userData.username')
    },
    steam: {
      // Logged out: no list or search
      library: loadLibrary('steam'),
      username: steamConfigStore.get_nodefault('username'),
      // On macOS the backend confirms that the Aurelia helper exists.
      enabled: isSteamEnabled(globalSettings?.experimentalFeatures),
      users: []
    },
    humbleBundle: {
      library: loadLibrary('humbleBundle'),
      email: humbleBundleConfigStore.get_nodefault('userData.email')
    },
    ea: { library: loadLibrary('ea') },
    ubisoft: { library: loadLibrary('ubisoft') },
    gameUpdates: JSON.parse(storage.getItem('updates') || '[]'),
    language: this.props.i18n.language,
    libraryStatus: [],
    libraryTopSection: globalSettings?.libraryTopSection || 'disabled',
    platform: window.platform,
    isIntelMac: false,
    isLinuxArm: false,
    refreshing: false,
    refreshingInTheBackground: true,
    hiddenGames: configStore.get('games.hidden', []),
    shownGames: configStore.get('games.shown', []),
    currentCustomCategories: loadCurrentCategories(),
    favouriteGames: configStore.get('games.favourites', []),
    customCategories: configStore.get('games.customCategories', {}),
    theme: migrateTheme(configStore.get('theme', DEFAULT_THEME)),
    isFullscreen: false,
    isFrameless: false,
    zoomPercent: configStore.get('zoomPercent', 100),
    secondaryFontFamily:
      configStore.get_nodefault('contentFontFamily') ||
      getComputedStyle(document.documentElement).getPropertyValue(
        '--default-secondary-font-family'
      ),
    primaryFontFamily:
      configStore.get_nodefault('actionsFontFamily') ||
      getComputedStyle(document.documentElement).getPropertyValue(
        '--default-primary-font-family'
      ),
    allTilesInColor: configStore.get('allTilesInColor', false),
    titlesAlwaysVisible: configStore.get('titlesAlwaysVisible', false),
    activeController: '',
    connectivity: { status: 'offline', retryIn: 0 },
    sideloadedLibrary: loadSideloaded(),
    dialogModalOptions: { showDialog: false },
    isCheckingGames: false,
    hideChangelogsOnStartup: globalSettings?.hideChangelogsOnStartup || false,
    disableDiscounts: globalSettings?.disableDiscounts || false,
    lastChangelogShown: JSON.parse(storage.getItem('last_changelog') || 'null'),
    helpItems: {},
    experimentalFeatures: {
      enableHelp: false,
      cometSupport: true,
      ...(globalSettings?.experimentalFeatures || {})
    },
    disableDialogBackdropClose: configStore.get(
      'disableDialogBackdropClose',
      false
    ),
    disableAnimations: configStore.get('disableAnimations', false)
  }

  setCurrentCustomCategories = (newCustomCategories: string[]) => {
    storage.setItem(
      'current_custom_categories',
      JSON.stringify(newCustomCategories)
    )
    this.setState({ currentCustomCategories: newCustomCategories })
  }

  setLanguage = (newLanguage: string) => {
    this.setState({ language: newLanguage })
    document.querySelector('html')?.setAttribute('lang', newLanguage)
  }

  setTheme = (newThemeName: string) => {
    configStore.set('theme', newThemeName)
    this.setState({ theme: newThemeName })
    void window.setTheme(newThemeName).then((theme) => {
      if (theme !== newThemeName) {
        configStore.set('theme', theme)
        this.setState({ theme })
      }
    })
  }

  zoomTimer: NodeJS.Timeout | undefined = undefined
  setZoomPercent = (newZoomPercent: number) => {
    if (this.zoomTimer) clearTimeout(this.zoomTimer)

    configStore.set('zoomPercent', newZoomPercent)
    this.setState({ zoomPercent: newZoomPercent })

    this.zoomTimer = setTimeout(() => {
      window.api.setZoomFactor((newZoomPercent / 100).toString())
    }, 500)
  }

  setPrimaryFontFamily = (newFontFamily: string, saveToFile = true) => {
    if (saveToFile) configStore.set('actionsFontFamily', newFontFamily)
    document.documentElement.style.setProperty(
      '--primary-font-family',
      newFontFamily
    )
  }

  setSecondaryFontFamily = (newFontFamily: string, saveToFile = true) => {
    if (saveToFile) configStore.set('contentFontFamily', newFontFamily)
    document.documentElement.style.setProperty(
      '--secondary-font-family',
      newFontFamily
    )
  }

  private storedFlag =
    (
      key:
        | 'allTilesInColor'
        | 'titlesAlwaysVisible'
        | 'disableDialogBackdropClose'
        | 'disableAnimations'
    ) =>
    (value: boolean) => {
      configStore.set(key, value)
      this.setState({ [key]: value })
    }

  setAllTilesInColor = this.storedFlag('allTilesInColor')
  setTitlesAlwaysVisible = this.storedFlag('titlesAlwaysVisible')
  setDisableDialogBackdropClose = this.storedFlag('disableDialogBackdropClose')
  setDisableAnimations = this.storedFlag('disableAnimations')

  setHideChangelogsOnStartup = (value: boolean) => {
    this.setState({ hideChangelogsOnStartup: value })
  }

  setDisableDiscounts = (value: boolean) => {
    this.setState({ disableDiscounts: value })
  }

  setLastChangelogShown = (value: string) => {
    this.setState({ lastChangelogShown: value })
  }

  hideGame = (appNameToHide: string, appTitle: string) => {
    const newHiddenGames = [
      ...this.state.hiddenGames,
      { appName: appNameToHide, title: appTitle }
    ]
    this.setShownGames(
      this.state.shownGames.filter(({ appName }) => appName !== appNameToHide)
    )

    this.setState({
      hiddenGames: newHiddenGames
    })
    configStore.set('games.hidden', newHiddenGames)
  }

  // Title keeps a default-hidden game shown
  unhideGame = (appNameToUnhide: string, appTitle?: string) => {
    const newHiddenGames = this.state.hiddenGames.filter(
      ({ appName }) => appName !== appNameToUnhide
    )
    if (appTitle !== undefined) {
      this.setShownGames([
        ...this.state.shownGames.filter(
          ({ appName }) => appName !== appNameToUnhide
        ),
        { appName: appNameToUnhide, title: appTitle }
      ])
    }

    this.setState({
      hiddenGames: newHiddenGames
    })
    configStore.set('games.hidden', newHiddenGames)
  }

  setShownGames = (shownGames: HiddenGame[]) => {
    this.setState({ shownGames })
    configStore.set('games.shown', shownGames)
  }

  addGameToFavourites = (appNameToAdd: string, appTitle: string) => {
    const newFavouriteGames = [
      ...this.state.favouriteGames.filter(
        (fav) => fav.appName !== appNameToAdd
      ),
      { appName: appNameToAdd, title: appTitle }
    ]

    this.setState({
      favouriteGames: newFavouriteGames
    })
    configStore.set('games.favourites', newFavouriteGames)
  }

  removeGameFromFavourites = (appNameToRemove: string) => {
    const newFavouriteGames = this.state.favouriteGames.filter(
      ({ appName }) => appName !== appNameToRemove
    )

    this.setState({
      favouriteGames: newFavouriteGames
    })
    configStore.set('games.favourites', newFavouriteGames)
  }

  getCustomCategories = () => Object.keys(this.state.customCategories).sort()

  private storeCustomCategories = (categories: Record<string, string[]>) => {
    this.setState({ customCategories: categories })
    configStore.set('games.customCategories', categories)
  }

  setCustomCategory = (newCategory: string) => {
    const { customCategories, currentCustomCategories } = this.state
    // Adding it again must not empty it
    if (customCategories[newCategory]) return

    // when adding a new category, if there are categories selected, select the new
    // one too so the game doesn't disappear form the library
    if (currentCustomCategories.length > 0) {
      this.setCurrentCustomCategories([...currentCustomCategories, newCategory])
    }
    this.storeCustomCategories({ ...customCategories, [newCategory]: [] })
  }

  removeCustomCategory = (category: string) => {
    if (!this.state.customCategories[category]) return

    const others = { ...this.state.customCategories }
    delete others[category]
    this.storeCustomCategories(others)
    this.setCurrentCustomCategories(
      this.state.currentCustomCategories.filter((cat) => cat !== category)
    )
  }

  renameCustomCategory = (oldName: string, newName: string) => {
    const { [oldName]: games, ...others } = this.state.customCategories
    if (!games) return

    // Renaming to a category which exists puts the games of both together
    this.storeCustomCategories({
      ...others,
      [newName]: Array.from(new Set([...(others[newName] ?? []), ...games]))
    })
    this.setCurrentCustomCategories(
      this.state.currentCustomCategories.map((cat) =>
        cat === oldName ? newName : cat
      )
    )
  }

  addGameToCustomCategory = (category: string, appName: string) => {
    const { customCategories } = this.state
    this.storeCustomCategories({
      ...customCategories,
      [category]: Array.from(
        new Set([...(customCategories[category] ?? []), appName])
      )
    })
  }

  removeGameFromCustomCategory = (category: string, appName: string) => {
    const { customCategories } = this.state
    if (!customCategories[category]) return

    this.storeCustomCategories({
      ...customCategories,
      [category]: customCategories[category].filter((game) => game !== appName)
    })
  }

  handleShowDialogModal = ({
    showDialog = true,
    ...options
  }: DialogModalOptions) => {
    this.setState({
      dialogModalOptions: { showDialog, ...options }
    })
  }

  showResetDialog = () => {
    this.handleShowDialogModal({
      title: t('box.reset-app.question.title'),
      message: t('box.reset-app.question.message'),
      buttons: [
        {
          text: t('box.yes'),
          variant: 'dangerSubtle',
          onClick: window.api.resetApp
        },
        { text: t('box.no') }
      ]
    })
  }

  handleLibraryTopSection = (value: LibraryTopSectionOptions) => {
    this.setState({ libraryTopSection: value })
  }

  /**
   * The experimental Steam integration can be turned on after the app started,
   * so an existing session was never refreshed while it was disabled. Refresh
   * it now, otherwise already logged in users see an empty library.
   */
  private refreshSteamAfterEnable = async () => {
    // The backend also confirms the macOS helper is available.
    const supported = await window.api.isSteamSupported().catch(() => false)
    if (!supported) {
      this.updateSteam({ enabled: false })
      return
    }

    await this.loadSteamUsers()

    if (!steamConfigStore.get('isLoggedIn', false)) return

    this.updateSteam({ username: steamConfigStore.get_nodefault('username') })
    await this.refreshLibrary({ library: 'steam' })
  }

  handleExperimentalFeatures = (value: ExperimentalFeatures) => {
    const steamEnabled = isSteamEnabled(value)
    const steamWasEnabled = this.state.steam.enabled
    this.setState({
      experimentalFeatures: value,
      steam: { ...this.state.steam, enabled: steamEnabled }
    })

    if (steamEnabled && !steamWasEnabled) {
      void this.refreshSteamAfterEnable()
    }
  }

  enableStoreFilter = (runner: Runner) => {
    let storedFilters: Partial<StoresFilters> | null = null
    try {
      const stored = storage.getItem('storesFilters')
      storedFilters = stored
        ? (JSON.parse(stored) as Partial<StoresFilters>)
        : null
    } catch {
      storedFilters = null
    }
    storage.setItem(
      'storesFilters',
      JSON.stringify(withStoreEnabled(storedFilters, runner))
    )
  }

  handleSuccessfulLogin = (runner: Runner) => {
    this.enableStoreFilter(runner)
    this.refreshLibrary({
      runInBackground: false,
      library: runner
    })
  }

  /** Signs in to a store, then loads its games */
  private login = async <R extends { status: string }>(
    store: StoreKey,
    request: Promise<R>,
    account: (response: R) => object
  ) => {
    const response = await request
    if (response.status === 'done') {
      this.setState((prev) => ({
        [store]: {
          ...(prev as StateProps)[store],
          library: [],
          ...account(response)
        }
      }))
      this.handleSuccessfulLogin(stores[store].runner)
    }
    return response.status
  }

  /** The page starts again without the account and its games */
  private logout = async (request: unknown) => {
    this.setState({ refreshing: true })
    try {
      await request
    } finally {
      this.setState({ refreshing: false })
    }
    window.location.reload()
  }

  epicLogin = async (sid: string) =>
    this.login('epic', window.api.login(sid), ({ data }) => ({
      username: data?.displayName
    }))

  epicLogout = async () => this.logout(window.api.logoutLegendary())

  humbleLogin = async () =>
    this.login('humbleBundle', window.api.authHumbleBundle(), ({ data }) => ({
      ...data
    }))

  humbleLogout = async () => this.logout(window.api.logoutHumble())

  gogLogin = async (token: string) =>
    this.login('gog', window.api.authGOG(token), ({ data }) => ({
      username: data?.username
    }))

  gogLogout = async () => this.logout(window.api.logoutGOG())

  amazonLogin = async (data: NileRegisterData) =>
    this.login('amazon', window.api.authAmazon(data), ({ user }) => ({
      user_id: user?.user_id,
      username: user?.name
    }))

  amazonLogout = async () => this.logout(window.api.logoutAmazon())

  itchioLogin = async (data: ItchioRegisterData) =>
    this.login('itchio', window.api.authItchio(data), ({ user }) => ({
      username: user?.username
    }))

  itchioOAuthLogin = async (data: ItchioOAuthCodeData) =>
    this.login('itchio', window.api.authItchioOAuth(data), ({ user }) => ({
      username: user?.username
    }))

  itchioLogout = async () => this.logout(window.api.logoutItchio())

  private authZoom = async (url: string) => {
    const { status } = await window.api.authZoom(url)
    const user =
      status === 'done' ? await window.api.getZoomUserInfo() : undefined
    return { status, username: user?.username }
  }

  zoomLogin = async (url: string) =>
    this.login('zoom', this.authZoom(url), ({ username }) => ({ username }))

  zoomLogout = async () => this.logout(window.api.logoutZoom())

  // Shared post-login handling for both the credentials and QR Steam flows.
  private finishSteamLogin = async (
    response: {
      status: 'done' | 'error'
      error?: string
    },
    onAuthenticated?: () => void
  ) => {
    if (response.status === 'done') {
      onAuthenticated?.()
      const userInfo = await window.api.getSteamUserInfo()
      this.updateSteam({
        library: [],
        username: userInfo?.username,
        enabled: true
      })

      await this.loadSteamUsers()
      this.handleSuccessfulLogin('steam')
    }

    return response
  }

  steamLogin = async (
    credentials: SteamLoginData,
    onAuthenticated?: () => void
  ) => {
    const response = await window.api.loginSteam(credentials)
    return this.finishSteamLogin(response, onAuthenticated)
  }

  steamLoginQr = async (onAuthenticated?: () => void) => {
    const response = await window.api.loginSteamQr()
    return this.finishSteamLogin(response, onAuthenticated)
  }

  loadSteamUsers = async () => {
    const users = await window.api.getSteamUsers()
    // Updater: batched with username refresh
    this.updateSteam({ users })
  }

  logoutSteamUser = async (steamId: string) => {
    await window.api.logoutSteamAccount()
    this.setState((prev) => {
      const { steam } = prev as StateProps
      const users = steam.users.filter((user) => user.steamId !== steamId)
      const username = users.length ? steam.username : undefined
      return { steam: { ...steam, users, username } }
    })
    void this.refreshLibrary({ runInBackground: true })
  }

  updateGameOverrides = (overrides: Record<string, GameOverride>) => {
    useGlobalState.getState().setGameOverrides(overrides)
    this.updateLibraries(overrides)
  }

  /** Reads the games of all stores from their files again */
  private updateLibraries = (
    overrides?: Record<string, GameOverride>,
    changes: object = {}
  ) =>
    this.setState((prev) => ({
      ...Object.fromEntries(
        storeKeys.map((store) => [
          store,
          {
            ...(prev as StateProps)[store],
            library: loadLibrary(store, overrides)
          }
        ])
      ),
      sideloadedLibrary: loadSideloaded(overrides),
      ...changes
    }))

  private hasAccount(store: StoreKey) {
    const { epic, gog, amazon, zoom, itchio, steam, humbleBundle } = this.state
    return !!{
      epic: epic.username,
      gog: gog.username,
      amazon: amazon.user_id,
      zoom: zoom.username,
      itchio: itchio.username,
      steam: steam.enabled && steam.username,
      humbleBundle: humbleBundle.email,
      ea: false,
      ubisoft: false
    }[store]
  }

  private refreshTask?: Promise<void>
  private nextRefresh?: RefreshOptions

  refreshLibrary = async (options: RefreshOptions): Promise<void> => {
    if (this.refreshTask) {
      // The running refresh may miss what just changed, so another one follows
      const next = this.nextRefresh ?? options
      this.nextRefresh = {
        library: next.library === options.library ? next.library : 'all',
        checkForUpdates: next.checkForUpdates || options.checkForUpdates,
        runInBackground: true
      }
      return this.refreshTask
    }
    this.refreshTask = this.runRefreshes(options)
    try {
      await this.refreshTask
    } finally {
      this.refreshTask = undefined
    }
  }

  checkGames = async (game?: GameInfo) => {
    this.setState({ isCheckingGames: true })
    try {
      // Only these can say that a game was moved. Links can lead to a game of
      // Steam, so they come after it.
      for (const runner of ['steam', 'ea', 'ubisoft', 'sideload'] as const) {
        await window.api
          .refreshLibrary(runner)
          .catch((error) => window.api.logError(String(error)))
      }
      this.updateLibraries()

      const installed = [
        ...storeKeys.flatMap((store) => loadLibrary(store)),
        ...loadSideloaded()
      ].filter(
        ({ is_installed, install, thirdPartyManagedApp }) =>
          is_installed &&
          !install.is_dlc &&
          !thirdPartyManagedApp &&
          install.platform !== 'Browser'
      )
      const games = game
        ? [
            installed.find(
              ({ app_name, runner }) =>
                app_name === game.app_name && runner === game.runner
            ) ?? game
          ]
        : installed
      const missing = await window.api.findMissingPaths(
        games.flatMap(gamePaths)
      )
      this.handleShowDialogModal({
        title: t('settings.advanced.title.refreshGames'),
        message: <GameCheckResult games={games} missing={missing} />,
        buttons: [{ text: t('box.ok') }]
      })
    } finally {
      this.setState({ isCheckingGames: false })
    }
  }

  private runRefreshes = async (first: RefreshOptions) => {
    let options: RefreshOptions | undefined = first
    while (options) {
      await this.runRefresh(options)
      options = this.nextRefresh
      this.nextRefresh = undefined
    }
  }

  private runRefresh = async ({
    checkForUpdates,
    runInBackground = true,
    library = 'all'
  }: RefreshOptions) => {
    this.setState({
      refreshing: true,
      refreshingInTheBackground: runInBackground
    })
    window.api.logInfo(`Refreshing ${library} Library`)
    const finished = { refreshing: false, refreshingInTheBackground: true }
    try {
      const runners = [library]
      if (library !== 'all') {
        // Stores with an account but without games did not load yet
        for (const store of storeKeys) {
          const { runner, read } = stores[store]
          if (runner !== library && this.hasAccount(store) && !read().length) {
            runners.push(runner)
          }
        }
      }
      await Promise.all(runners.map((it) => window.api.refreshLibrary(it)))
    } catch (error) {
      window.api.logError(`Library refresh failed: ${String(error)}`)
      this.setState(finished)
      return
    }

    let gameUpdates: string[] | undefined
    if (checkForUpdates) {
      try {
        gameUpdates = await window.api.checkGameUpdates()
      } catch (error) {
        window.api.logError(`Game update check failed: ${String(error)}`)
      }
    }
    this.updateLibraries(undefined, {
      ...finished,
      ...(gameUpdates && { gameUpdates })
    })
  }

  // A library refresh sends its games one by one. Applying them together saves
  // filtering, sorting and rendering the whole library for each of them.
  pushedGames = new Map<string, GameInfo>()
  pushTimer?: ReturnType<typeof setTimeout>

  applyPushedGames = () => {
    // They come without the name and covers the user chose
    const games = applyGameOverrides([...this.pushedGames.values()])
    this.pushedGames.clear()
    this.pushTimer = undefined

    this.setState((prev) => {
      // `prev` is typed via the component's (empty) State generic
      const state = prev as StateProps
      const changes: Partial<Record<StoreKey, object>> = {}
      for (const store of ['gog', 'zoom', 'steam', 'itchio'] as const) {
        const pushed = new Map(
          games
            .filter((game) => game.runner === stores[store].runner)
            .map((game) => [game.app_name, game])
        )
        if (!pushed.size) continue
        const updated = state[store].library.map((game) => {
          const update = pushed.get(game.app_name)
          pushed.delete(game.app_name)
          return update ?? game
        })
        changes[store] = {
          ...state[store],
          library: [...updated, ...pushed.values()]
        }
      }
      return changes
    })
  }

  // Several updates can arrive before the state has the first one of them
  private statuses: GameStatus[] = []

  handleGameStatus = (update: GameStatus) => {
    const { appName, status, context, runner } = update
    const current = this.statuses.find((game) => game.appName === appName)
    const others = this.statuses.filter((game) => game !== current)

    if (status !== 'done' && status !== 'error') {
      if (current?.status === status && current.context === context) return
      this.statuses = [...others, update]
      this.setState({ libraryStatus: this.statuses })
      return
    }

    clearInstallProgress(appName, current?.runner ?? runner)
    if (!current) return

    this.statuses = others
    // GOG updates end with a redist setup step
    const wasUpdating = ['updating', 'redist'].includes(current.status)
    this.setState((prev) => {
      const { gameUpdates, dialogModalOptions } = prev as StateProps
      return {
        libraryStatus: others,
        gameUpdates: wasUpdating
          ? gameUpdates.filter((game) => game !== appName)
          : gameUpdates,
        dialogModalOptions: shouldCloseStopInstallationDialog(
          dialogModalOptions,
          appName,
          status
        )
          ? { showDialog: false }
          : dialogModalOptions
      }
    })
    void this.refreshLibrary({
      checkForUpdates: wasUpdating,
      runInBackground: true,
      library: runner
    })
  }

  private updateSteam = (changes: Partial<StateProps['steam']>) =>
    this.setState((prev) => ({
      steam: { ...(prev as StateProps).steam, ...changes }
    }))

  /** Checks one account. A failing check must not stop the start. */
  private checkAccount = async (check: () => Promise<unknown>) => {
    try {
      await check()
    } catch (error) {
      window.api.logError(`Account check failed: ${String(error)}`)
    }
  }

  private checkWindow = async () => {
    const { platform } = this.state
    const [isFullscreen, isFrameless, isIntelMac, isLinuxArm] =
      await Promise.all([
        window.api.isFullscreen(),
        window.api.isFrameless(),
        platform === 'darwin' && window.api.isIntelMac(),
        platform === 'linux' && window.api.isLinuxArm()
      ])
    this.setState({ isFullscreen, isFrameless, isIntelMac, isLinuxArm })
  }

  // Re-apply the theme with the same fallback used on startup, so a stale
  // theme value ends up as the default theme in the selector as well.
  private checkTheme = async () => {
    const { theme } = this.state
    if (isBuiltinTheme(theme)) return
    const appliedTheme = await window.setTheme(theme)
    if (appliedTheme !== theme) {
      configStore.set('theme', appliedTheme)
      this.setState({ theme: appliedTheme })
    }
  }

  private listen() {
    window.api.handleInstallGame(async (e, appName, runner) => {
      const isInstalling = this.state.libraryStatus.some(
        (game) => game.appName === appName && game.status === 'installing'
      )
      if (isInstalling) return
      const gameInfo = await getGameInfo(appName, runner)
      if (!gameInfo || gameInfo.runner === 'sideload') return
      await openInstallGameModal({ appName, runner, gameInfo })
    })
    window.api.handleGameStatus((e, args) => {
      this.handleGameStatus(args)
    })
    window.api.handleRefreshLibrary((e, runner) => {
      this.refreshLibrary({
        checkForUpdates: false,
        runInBackground: true,
        library: runner
      })
    })
    window.api.handleMetadataChanged((e, overrides) => {
      this.updateGameOverrides(overrides)
    })
    window.api.handleGamePush((e, game) => {
      if (!game.app_name) return
      this.pushedGames.set(`${game.runner}_${game.app_name}`, game)
      this.pushTimer ??= setTimeout(this.applyPushedGames, 100)
    })
    window.api.handleFullscreen((e, isFullscreen) => {
      this.setState({ isFullscreen })
    })
    window.api.onConnectivityChanged((_, connectivity) => {
      this.setState({ connectivity })
    })
    window.addEventListener(
      'controller-changed',
      ({ detail: { controllerId } }: CustomEvent<{ controllerId: string }>) => {
        this.setState({ activeController: controllerId })
      }
    )
  }

  async componentDidMount() {
    this.listen()
    this.setPrimaryFontFamily(this.state.primaryFontFamily, false)
    this.setSecondaryFontFamily(this.state.secondaryFontFamily, false)
    window.api
      .getConnectivityStatus()
      .then((connectivity) => this.setState({ connectivity }))

    const [steamSupported] = await Promise.all([
      window.api.isSteamSupported().catch(() => false),
      this.checkTheme(),
      this.checkWindow()
    ])
    if (steamSupported !== this.state.steam.enabled) {
      this.updateSteam({ enabled: steamSupported })
    }
    if (steamSupported) {
      void this.loadSteamUsers()
    }

    // Accounts which are logged in, and how to refresh what is known of them
    const checks: (() => Promise<unknown>)[] = []
    if (humbleBundleConfigStore.has('userData')) {
      checks.push(window.api.getHumbleBundleUserInfo)
    }
    if (configStore.has('userInfo')) checks.push(window.api.getUserInfo)
    if (gogConfigStore.has('userData')) checks.push(async () => undefined)
    if (nileConfigStore.has('userData')) {
      checks.push(window.api.getAmazonUserInfo)
    }
    if (zoomConfigStore.get('isLoggedIn', false)) {
      checks.push(window.api.getZoomUserInfo)
    }
    if (itchioConfigStore.has('userData')) {
      // Re-establish butlerd session and refresh cached profile data
      checks.push(window.api.getItchioUserInfo)
    }
    if (steamSupported && steamConfigStore.get('isLoggedIn', false)) {
      checks.push(async () => {
        const user = await window.api.getSteamUserInfo()
        this.updateSteam({ username: user?.username })
      })
    }
    await Promise.all(checks.map(this.checkAccount))

    // Not when the window comes back, only the interface was ended meanwhile
    if (checks.length && !sessionStorage.getItem('refreshed')) {
      void this.refreshLibrary({
        checkForUpdates: true,
        // The library stays covered otherwise
        runInBackground:
          this.state.sideloadedLibrary.length > 0 ||
          storeKeys.some((store) => this.state[store].library.length)
      }).then(() => sessionStorage.setItem('refreshed', 'true'))
    }

    window.api.frontendReady()
  }

  private awake?: 'no' | 'pending' | 'playing'

  componentDidUpdate(_: Props, previous: StateProps) {
    const { gameUpdates, libraryStatus, lastChangelogShown, language } =
      this.state

    document.body.classList.toggle('isRTL', RTL_LANGUAGES.includes(language))

    if (gameUpdates !== previous.gameUpdates) {
      storage.setItem('updates', JSON.stringify(gameUpdates))
    }
    if (lastChangelogShown !== previous.lastChangelogShown) {
      storage.setItem('last_changelog', JSON.stringify(lastChangelogShown))
    }

    const awake = libraryStatus.some(({ status }) => status === 'playing')
      ? 'playing'
      : libraryStatus.some(({ status }) => PENDING.includes(status))
        ? 'pending'
        : 'no'
    if (awake === this.awake) return
    this.awake = awake
    if (awake === 'no') window.api.unlock()
    else window.api.lock(awake === 'playing')
  }

  addHelpItem = (helpItemId: string, helpItem: HelpItem) => {
    this.setState((previous: StateProps) => {
      const newItems = { ...previous.helpItems }
      newItems[helpItemId] = helpItem
      return { helpItems: newItems }
    })
  }

  removeHelpItem = (helpItemId: string) => {
    this.setState((previous: StateProps) => {
      const helpItems = { ...previous.helpItems }
      delete helpItems[helpItemId]
      return { helpItems }
    })
  }

  private kept: Record<string, object> = {}

  // The last value for as long as its fields are the same, so that screens only
  // redo work for what did change
  keep = <T extends object>(name: string, next: T): T => {
    const last = this.kept[name] as T | undefined
    return last && shallow(last, next) ? last : (this.kept[name] = next)
  }

  private allGames: { libraries: GameInfo[][]; games: GameInfo[] } = {
    libraries: [],
    games: []
  }

  getAllGames = (...libraries: GameInfo[][]) => {
    if (!shallow(this.allGames.libraries, libraries)) {
      this.allGames = { libraries, games: libraries.flat() }
    }
    return this.allGames.games
  }

  render() {
    const {
      language,
      epic,
      gog,
      amazon,
      zoom,
      itchio,
      steam,
      humbleBundle,
      favouriteGames,
      customCategories,
      hiddenGames,
      shownGames,
      libraryStatus
    } = this.state
    const isRTL = RTL_LANGUAGES.includes(language)

    const installingEpicGame = libraryStatus.some(
      (game) => game.status === 'installing' && game.runner === 'legendary'
    )

    const stores = {
      epic: this.keep('epic', {
        ...epic,
        login: this.epicLogin,
        logout: this.epicLogout
      }),
      gog: this.keep('gog', {
        ...gog,
        login: this.gogLogin,
        logout: this.gogLogout
      }),
      amazon: this.keep('amazon', {
        ...amazon,
        login: this.amazonLogin,
        logout: this.amazonLogout
      }),
      zoom: this.keep('zoom', {
        ...zoom,
        login: this.zoomLogin,
        logout: this.zoomLogout
      }),
      itchio: this.keep('itchio', {
        ...itchio,
        login: this.itchioLogin,
        loginWithOAuthCode: this.itchioOAuthLogin,
        logout: this.itchioLogout
      }),
      steam: this.keep('steam', {
        ...(steam.enabled
          ? steam
          : { library: NO_GAMES, enabled: false, users: steam.users }),
        login: this.steamLogin,
        loginQr: this.steamLoginQr,
        logoutUser: this.logoutSteamUser
      }),
      humbleBundle: this.keep('humbleBundle', {
        ...humbleBundle,
        login: this.humbleLogin,
        logout: this.humbleLogout
      })
    }

    return (
      <ContextProvider.Provider
        value={{
          ...this.state,
          ...stores,
          allGames: this.getAllGames(
            this.state.sideloadedLibrary,
            stores.epic.library,
            stores.gog.library,
            stores.amazon.library,
            stores.zoom.library,
            stores.itchio.library,
            stores.steam.library,
            stores.humbleBundle.library,
            this.state.ea.library,
            this.state.ubisoft.library
          ),
          installingEpicGame,
          setLanguage: this.setLanguage,
          isRTL,
          refreshLibrary: this.refreshLibrary,
          checkGames: this.checkGames,
          hiddenGames: this.keep('hiddenGames', {
            list: hiddenGames,
            shown: shownGames,
            add: this.hideGame,
            remove: this.unhideGame
          }),
          favouriteGames: this.keep('favouriteGames', {
            list: favouriteGames,
            add: this.addGameToFavourites,
            remove: this.removeGameFromFavourites
          }),
          customCategories: this.keep('customCategories', {
            list: customCategories,
            listCategories: this.getCustomCategories,
            addToGame: this.addGameToCustomCategory,
            removeFromGame: this.removeGameFromCustomCategory,
            addCategory: this.setCustomCategory,
            removeCategory: this.removeCustomCategory,
            renameCategory: this.renameCustomCategory
          }),
          handleLibraryTopSection: this.handleLibraryTopSection,
          handleExperimentalFeatures: this.handleExperimentalFeatures,
          setTheme: this.setTheme,
          setZoomPercent: this.setZoomPercent,
          setAllTilesInColor: this.setAllTilesInColor,
          setTitlesAlwaysVisible: this.setTitlesAlwaysVisible,
          setPrimaryFontFamily: this.setPrimaryFontFamily,
          setSecondaryFontFamily: this.setSecondaryFontFamily,
          showDialogModal: this.handleShowDialogModal,
          showResetDialog: this.showResetDialog,
          setHideChangelogsOnStartup: this.setHideChangelogsOnStartup,
          setDisableDiscounts: this.setDisableDiscounts,
          setLastChangelogShown: this.setLastChangelogShown,
          setCurrentCustomCategories: this.setCurrentCustomCategories,
          help: this.keep('help', {
            items: this.state.helpItems,
            addHelpItem: this.addHelpItem,
            removeHelpItem: this.removeHelpItem
          }),
          setDisableDialogBackdropClose: this.setDisableDialogBackdropClose,
          setDisableAnimations: this.setDisableAnimations
        }}
      >
        {this.props.children}
      </ContextProvider.Provider>
    )
  }
}

export default withTranslation()(GlobalState)
