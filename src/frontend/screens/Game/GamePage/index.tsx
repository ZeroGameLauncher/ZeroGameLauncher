import './index.scss'

import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState
} from 'react'

import {
  getGameInfo,
  getInstallInfoResult,
  getStoreName,
  sendKill
} from 'frontend/helpers'
import { launch, updateGame, install } from 'frontend/helpers/library'
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  type Location
} from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  BackButton,
  CachedImage,
  Panel,
  TabPanel,
  Tabs,
  UpdateComponent
} from 'frontend/components/UI'
import type { TabItem } from 'frontend/components/UI/Tabs'
import { SteamDLCInfo } from 'common/types/steam'

import {
  ExtraInfo,
  GameInfo,
  GameSettings,
  Runner,
  WikiInfo,
  InstallInfo,
  GameAchievement,
  canUpdateAndRepair
} from 'common/types'
import { isExternal } from 'common/utils'

import { ErrorComponent } from 'frontend/components/UI/layout'
import Anticheat from 'frontend/components/UI/Anticheat'
import AppErrorPanel, {
  type AppErrorMenuAction
} from 'frontend/components/UI/AppErrorPanel'
import { ArrowLeft, Brush, RefreshCw, Trash2 } from 'lucide-react'

import { useProgress } from 'frontend/state/InstallProgress'
import {
  useAnticheatInfo,
  useGameStatus,
  useKnownFixes
} from 'frontend/hooks/game'
import { isGoodieInstallInfo } from './installInfo'
import GameContext from '../GameContext'
import { GameContextType } from 'frontend/types'
import {
  Achievements,
  CompatibilityInfo,
  DlcList,
  DownloadSizeInfo,
  HLTB,
  ReportIssue,
  Scores
} from './components/TabContents'
import Description from './components/Description'
import GameActions from './components/GameActions'
import GameBadges from './components/GameBadges'
import GameCover from './components/GameCover'
import GameDetails from './components/GameDetails'
import GameMedia from './components/GameMedia'
import GameStatus from './components/GameStatus'
import InstalledInfo from './components/InstalledInfo'
import WikiLink from './components/WikiLink'
import GameRequirements from '../GameRequirements'
import SteamLoginBanner, {
  useSteamDataFailures
} from './components/SteamLoginBanner'
import { useHelp } from 'frontend/hooks'
import { useSettingsContext } from 'frontend/hooks/useSettingsContext'
import { openInstallGameModal } from 'frontend/state/InstallGameModal'
import SettingsContext from 'frontend/screens/Settings/SettingsContext'
import useGlobalState from 'frontend/state/GlobalStateV2'
import { LaunchOptionSelector } from 'frontend/screens/Settings/components/launch'

type GameTab =
  | 'overview'
  | 'info'
  | 'dlcs'
  | 'achievements'
  | 'extra'
  | 'requirements'

type PageLocation = Omit<Location, 'state'> & {
  state: { fromDM?: boolean; gameInfo?: GameInfo } | null
}

const logRejection = (error: unknown) => window.api.logError(`${error}`)

export default React.memo(function GamePage() {
  const { appName, runner } = useParams() as { appName: string; runner: Runner }
  const { state } = useLocation() as PageLocation
  const { allGames } = useContext(ContextProvider)

  const gameInfo =
    state?.gameInfo ??
    allGames.find((game) => game.app_name === appName && game.runner === runner)
  if (!gameInfo) return <Navigate to="/library" replace />

  return (
    <GamePageContent
      key={`${runner}_${appName}`}
      appName={appName}
      runner={runner}
      initialInfo={gameInfo}
    />
  )
})

function GamePageContent({
  appName,
  runner,
  initialInfo
}: {
  appName: string
  runner: Runner
  initialInfo: GameInfo
}) {
  const location = useLocation() as PageLocation
  const navigate = useNavigate()
  const { t, i18n } = useTranslation('gamepage')
  const { t: tGlobal } = useTranslation()

  const [wikiInfo, setWikiInfo] = useState<WikiInfo | null>(null)

  const {
    allGames,
    gameUpdates,
    platform,
    refreshLibrary,
    showDialogModal,
    connectivity
  } = useContext(ContextProvider)

  const { settingsModalProps } = useGlobalState.keys('settingsModalProps')

  useHelp(
    'gamePage',
    t('help.title.gamePage'),
    <p>{t('help.content.gamePage')}</p>
  )

  const [gameInfo, setGameInfo] = useState(initialInfo)
  const [gameSettings, setGameSettings] = useState<GameSettings | null>(null)

  const { status, folder, statusContext } = useGameStatus(gameInfo)

  const progress = useProgress(appName, runner)
  const steamFailures = useSteamDataFailures(appName, runner)

  const [extraInfo, setExtraInfo] = useState<ExtraInfo | null>(
    gameInfo.extra || null
  )
  const [achievements, setAchievements] = useState<GameAchievement[]>([])
  const hasAchievements = achievements.length > 0
  const achievementPercentage = hasAchievements
    ? Math.round(
        (achievements.filter((x) => x.date_unlocked).length /
          achievements.length) *
          100
      )
    : 0

  const [notInstallable, setNotInstallable] = useState<boolean>(false)
  const [installInfoUnavailable, setInstallInfoUnavailable] =
    useState<boolean>(false)
  const [installInfoError, setInstallInfoError] = useState<string | null>(null)
  const [gameInstallInfo, setGameInstallInfo] = useState<InstallInfo | null>(
    null
  )

  const [error, setError] = useState<string>()
  const [playClicked, setPlayClicked] = useState(false)

  const anticheatInfo = useAnticheatInfo(gameInfo)

  const knownFixes = useKnownFixes(appName, runner)

  const isWin = platform === 'win32'
  const isLinux = platform === 'linux'
  const isMac = platform === 'darwin'

  const isInstalling = status === 'installing'
  const isPlaying = status === 'playing'
  const isUpdating = status === 'updating'
  const isQueued = status === 'queued'
  const isMoving = status === 'moving'
  const notAvailable = gameInfo.is_installed && status === 'notAvailable'
  const notSupportedGame =
    gameInfo.runner !== 'sideload' &&
    !!gameInfo.thirdPartyManagedApp &&
    !gameInfo.isEAManaged &&
    !gameInfo.isUbisoftManaged
  const isOffline = connectivity.status !== 'online'
  const notPlayableOffline = isOffline && !gameInfo.canRunOffline

  const backRoute = location.state?.fromDM ? '/download-manager' : '/library'

  const [currentTab, setCurrentTab] = useState<GameTab>('overview')

  // Hide a background that never loads
  const [backgroundFailed, setBackgroundFailed] = useState(false)

  const [dlcs, setDlcs] = useState<SteamDLCInfo[]>([])
  // Fresh on open, cached within the page
  const loadDlcs = useCallback(
    async (noCache = false) => {
      if (runner !== 'steam') {
        setDlcs([])
        return
      }
      try {
        setDlcs(await window.api.getSteamDlcInfo(appName, noCache))
      } catch {
        setDlcs([])
      }
    },
    [appName, runner]
  )

  // Opening, or returning from the store page
  useEffect(() => {
    void loadDlcs(true)
  }, [loadDlcs])

  const previousIsPlaying = useRef<boolean>(isPlaying)
  useEffect(() => {
    const updateAchievements = async () => {
      if (!isPlaying && previousIsPlaying.current)
        window.api.clearAchievementCache(appName)
      // Steam (Aurelia) and GOG localize achievements by the UI language
      setAchievements(
        await window.api.getAchievements(
          appName,
          runner,
          runner === 'steam' || runner === 'gog' ? i18n.language : undefined
        )
      )
    }

    updateAchievements().catch(logRejection)
    previousIsPlaying.current = isPlaying
  }, [isPlaying, appName, i18n.language])

  useEffect(() => {
    const updateGameInfo = async () => {
      if (status) {
        const newInfo = await getGameInfo(appName, runner)
        if (newInfo) {
          // The same one again would only load the install info twice
          setGameInfo((current) =>
            JSON.stringify(current) === JSON.stringify(newInfo)
              ? current
              : newInfo
          )
        }
        setExtraInfo(
          await window.api.getExtraInfo(
            appName,
            runner,
            runner === 'steam' ? i18n.language : undefined
          )
        )
      }
    }
    updateGameInfo().catch(logRejection)
  }, [status, allGames, isMoving, i18n.language])

  const loadInstallInfo = async () => {
    const { install, is_mac_native } = gameInfo
    let failure: string | undefined
    try {
      const { info, error } = await getInstallInfoResult(
        appName,
        runner,
        install.platform || (is_mac_native && isMac ? 'Mac' : 'Windows')
      )
      if (info) {
        // Zoom lists the available files in the install modal instead of
        // marking a zero-size manifest as a goodie.
        if (runner !== 'zoom' && isGoodieInstallInfo(info)) {
          setNotInstallable(true)
        } else {
          setGameInstallInfo(info)
        }
        setInstallInfoError(null)
        setInstallInfoUnavailable(false)
        return
      }
      failure = error
    } catch (error) {
      failure = `${error}`
    }

    window.api.logError(
      `Install info unavailable for ${appName} (${runner}): ${failure ?? 'no info'}`
    )
    // Steam fails when logged out, but can still install
    if (runner === 'steam') return
    setInstallInfoError(failure ?? null)
    setInstallInfoUnavailable(true)
  }

  useEffect(() => {
    if (!status) return

    if (
      runner !== 'sideload' &&
      !isExternal(runner) &&
      !notSupportedGame &&
      !notInstallable &&
      !gameInfo.thirdPartyManagedApp &&
      !isOffline
    ) {
      void loadInstallInfo()
    }

    window.api
      .requestGameSettings(appName)
      .then(setGameSettings)
      .catch((error) => {
        window.api.logError(`${error}`)
        setError(`${error}`)
      })
  }, [status, allGames, gameInfo, settingsModalProps.isOpen, isOffline])

  useEffect(() => {
    const loadWikiInfo = async () => {
      const info = await window.api.getWikiGameInfo(appName, runner)
      // Scores come from their own providers, so keep the wiki info even when
      // PCGamingWiki/AppleGamingWiki/HowLongToBeat have nothing for the game.
      const hasScores = Boolean(
        info?.scores?.metacritic?.score || info?.scores?.opencritic?.score
      )

      if (
        info &&
        (info.applegamingwiki ||
          info.howlongtobeat ||
          info.pcgamingwiki ||
          hasScores)
      ) {
        setWikiInfo(info)
      }
    }
    loadWikiInfo().catch(logRejection)
  }, [appName])

  useEffect(() => {
    // when the user clicks the Play button, we disable it so the user can't click it again
    // once we receive the "launching" status update we can safely unset this state
    if (status === 'launching') setPlayClicked(false)
  }, [status])

  function handleUpdate() {
    if (gameInfo.runner !== 'sideload')
      updateGame({ appName, runner, gameInfo })
  }

  // Refresh only the install info lookup; this must never start an install.
  const handleRefreshLibrary = async () => {
    await refreshLibrary({ checkForUpdates: true, runInBackground: false })
    void loadInstallInfo()
  }

  const handleClearCache = async () => {
    window.localStorage.removeItem('updates')
    window.api.clearCache(true)
    await refreshLibrary({ runInBackground: true })
    void loadInstallInfo()
  }

  const handleReset = () => {
    showDialogModal({
      title: tGlobal('translation:settings.advanced.title.resetApp'),
      message: tGlobal('translation:error.reset-app.message'),
      buttons: [
        {
          text: tGlobal('translation:box.yes'),
          variant: 'dangerSubtle',
          onClick: window.api.resetApp
        },
        { text: tGlobal('translation:box.no') }
      ]
    })
  }

  const settingsContextValues = useSettingsContext({
    appName,
    gameInfo,
    runner
  })

  if (!gameInfo.install || !settingsContextValues) return <UpdateComponent />

  const { art_background, is_installed } = gameInfo
  const installPlatform = gameInfo.install.platform
  const title = gameInfo.overrides?.title || gameInfo.title
  const art_cover = gameInfo.overrides?.art_cover || gameInfo.art_cover

  const hasUpdate =
    canUpdateAndRepair(runner) && is_installed && gameUpdates?.includes(appName)

  const installInfoStore = getStoreName(runner)
  const gameRoute = `${location.pathname}${location.search}${location.hash}`
  const showInstallInfoError = installInfoUnavailable && !is_installed

  const installInfoMenuBefore: AppErrorMenuAction[] = [
    {
      id: 'refresh-library',
      label: tGlobal('translation:generic.library.refresh'),
      icon: RefreshCw,
      onSelect: handleRefreshLibrary
    },
    {
      id: 'clear-cache',
      label: tGlobal('translation:settings.clear-cache'),
      icon: Brush,
      onSelect: handleClearCache
    }
  ]

  const installInfoMenuAfter: AppErrorMenuAction[] = [
    {
      id: 'back-to-library',
      label: tGlobal('translation:error.back-to-library'),
      icon: ArrowLeft,
      mirror: true,
      onSelect: () => navigate(backRoute)
    },
    {
      id: 'reset-app',
      label: tGlobal('translation:settings.reset-app'),
      icon: Trash2,
      onSelect: handleReset,
      danger: true
    }
  ]

  if (error) return <ErrorComponent message={error} />

  const isMacNative = ['osx', 'Mac'].includes(installPlatform ?? '')
  const isLinuxNative = ['linux', 'Linux'].includes(installPlatform ?? '')

  const contextValues: GameContextType = {
    appName,
    gameInfo,
    runner,
    gameSettings,
    gameInstallInfo,
    gameExtraInfo: extraInfo,
    is: {
      installing: isInstalling,
      importing: status === 'importing',
      installingWinetricksPackages: status === 'winetricks',
      installingRedist: status === 'redist',
      launching: status === 'launching' || playClicked,
      linux: isLinux,
      linuxNative: isLinuxNative,
      mac: isMac,
      macNative: isMacNative,
      moving: isMoving,
      native: isWin || isMacNative || isLinuxNative,
      notAvailable,
      notInstallable,
      notSupportedGame,
      playing: isPlaying,
      queued: isQueued,
      reparing: status === 'repairing',
      syncing: status === 'syncing-saves',
      uninstalling: status === 'uninstalling',
      updating: isUpdating,
      win: isWin
    },
    statusContext,
    wikiInfo
  }

  const hasExtraInfo =
    wikiInfo?.howlongtobeat || wikiInfo?.steamInfo?.compatibilityLevel

  const hasRequirements = extraInfo ? extraInfo.reqs.length > 0 : false

  const genres =
    [extraInfo?.genres, wikiInfo?.pcgamingwiki?.genres].find((list) =>
      list?.some((genre) => genre.trim() !== '')
    ) ?? []

  const allTabs: (TabItem<GameTab> & { show?: unknown })[] = [
    { value: 'overview', label: t('game.info') },
    { value: 'info', label: t('game.installation') },
    { value: 'dlcs', label: t('game.dlcs'), show: dlcs.length },
    {
      value: 'achievements',
      label: t('game.achievements'),
      show: hasAchievements
    },
    { value: 'extra', label: t('game.extra_info'), show: hasExtraInfo },
    {
      value: 'requirements',
      label: t('game.requirements'),
      show: hasRequirements
    }
  ]
  const tabs = allTabs.filter(({ show = true }) => show)

  const activeTab = tabs.some((tab) => tab.value === currentTab)
    ? currentTab
    : 'overview'

  return (
    <SettingsContext.Provider value={settingsContextValues}>
      <GameContext.Provider value={contextValues}>
        <div className="gameConfigContainer">
          {!!(extraInfo?.background || art_background || art_cover) &&
            !backgroundFailed && (
              <CachedImage
                src={extraInfo?.background || art_background || art_cover}
                // Missing hero: try the header
                fallback={art_cover}
                className="backgroundImage"
                onFinalError={() => setBackgroundFailed(true)}
              />
            )}
          <div className="gamePage__scrim" />

          <div className="gamePage__scroller">
            <BackButton
              className="gamePage__back"
              to={backRoute}
              label={t('button.backToLibrary')}
              iconOnly
            />

            <div className="gamePage__content">
              {runner === 'steam' && (
                <SteamLoginBanner appName={appName} failures={steamFailures} />
              )}
              <section className="gamePage__hero">
                <GameCover gameInfo={gameInfo} />
                <div className="gamePage__heroMain">
                  <h1 className="gamePage__title">{title}</h1>
                  <GameBadges
                    gameInfo={gameInfo}
                    genres={genres}
                    runner={runner}
                    extraInfo={extraInfo}
                  />
                  <Description />

                  {showInstallInfoError && (
                    <div className="gamePage__installError">
                      <AppErrorPanel
                        variant="inline"
                        title={tGlobal('translation:error.install-info.title')}
                        subtitle={tGlobal(
                          'translation:error.install-info.description',
                          {
                            game: title,
                            store: installInfoStore
                          }
                        )}
                        error={installInfoError || undefined}
                        route={gameRoute}
                        context={[
                          {
                            label: tGlobal('translation:error.context.game'),
                            value: title
                          },
                          {
                            label: tGlobal('translation:error.context.store'),
                            value: installInfoStore
                          },
                          {
                            label: tGlobal('translation:error.context.runner'),
                            value: runner
                          }
                        ]}
                        primaryAction={{
                          label: tGlobal(
                            'translation:error.install-info.try-again'
                          ),
                          icon: RefreshCw,
                          onClick: loadInstallInfo
                        }}
                        menuActionsBefore={installInfoMenuBefore}
                        menuActionsAfter={installInfoMenuAfter}
                      />
                    </div>
                  )}

                  <GameActions
                    gameInfo={gameInfo}
                    handlePlay={handlePlay}
                    handleInstall={handleInstall}
                    handleUpdate={handleUpdate}
                    hasUpdate={hasUpdate}
                    hideMainButton={showInstallInfoError}
                  />

                  {!showInstallInfoError && (
                    <GameStatus gameInfo={gameInfo} progress={progress} />
                  )}
                  <LaunchOptionSelector showTitle={false} />
                  {knownFixes?.wikiLink && (
                    <WikiLink wikiLink={knownFixes.wikiLink} />
                  )}
                </div>

                <GameMedia gameInfo={gameInfo} />
              </section>

              <Panel tone="glass" padding="lg" className="gamePage__tabs">
                <Tabs
                  items={tabs}
                  value={activeTab}
                  onChange={setCurrentTab}
                  aria-label={t('game.tabs')}
                  gamepadNavigation
                />

                <TabPanel
                  value={activeTab}
                  index="overview"
                  className="overviewTab"
                >
                  <div className="gamePage__infoColumns">
                    <GameDetails
                      gameInfo={gameInfo}
                      showPlayStats={!notInstallable}
                      achievementPercentage={
                        hasAchievements ? achievementPercentage : undefined
                      }
                    />
                    <Scores gameInfo={gameInfo} />
                  </div>
                  <ReportIssue gameInfo={gameInfo} />
                </TabPanel>

                <TabPanel value={activeTab} index="info" className="infoTab">
                  <DownloadSizeInfo gameInfo={gameInfo} />
                  <InstalledInfo gameInfo={gameInfo} />
                </TabPanel>

                <TabPanel value={activeTab} index="dlcs">
                  <Panel tone="glass" className="installationInfo">
                    <DlcList dlcs={dlcs} onChange={() => loadDlcs()} />
                  </Panel>
                </TabPanel>

                <TabPanel
                  value={activeTab}
                  index="achievements"
                  className="achievementsTab"
                >
                  <Achievements achievements={achievements} />
                </TabPanel>

                <TabPanel value={activeTab} index="extra" className="extraTab">
                  <HLTB />
                  <CompatibilityInfo gameInfo={gameInfo} />
                </TabPanel>

                <TabPanel value={activeTab} index="requirements">
                  <GameRequirements reqs={extraInfo?.reqs} />
                </TabPanel>
              </Panel>

              <Anticheat
                anticheatInfo={anticheatInfo}
                appName={gameInfo.app_name}
                runner={gameInfo.runner}
              />
            </div>
          </div>
        </div>
      </GameContext.Provider>
    </SettingsContext.Provider>
  )

  async function handlePlay(gameInfo: GameInfo) {
    if (isPlaying || isUpdating) {
      return sendKill(appName, gameInfo.runner)
    }

    setPlayClicked(true)
    try {
      await launch({
        appName,
        t,
        runner: gameInfo.runner,
        hasUpdate,
        showDialogModal,
        notPlayableOffline
      })
    } finally {
      setPlayClicked(false)
    }
  }

  async function handleInstall(is_installed: boolean) {
    if (isQueued) {
      localStorage.removeItem(appName)
      return window.api.removeFromDMQueue(appName)
    }

    if (!is_installed && !isInstalling) {
      return openInstallGameModal({ appName, runner, gameInfo })
    }

    if (!folder) {
      return
    }

    if (gameInfo.runner === 'sideload') return

    return install({
      gameInfo,
      installPath: folder,
      isInstalling,
      progress,
      t,
      showDialogModal
    })
  }
}
