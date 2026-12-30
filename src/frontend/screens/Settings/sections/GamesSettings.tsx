import { isExternal } from 'common/utils'
import {
  AureliaLinuxRuntime,
  CrossoverBottle,
  HdrMode,
  ProtonNvapi,
  SteamRuntime,
  UmuGameId,
  WinePrefix
} from '../components/wine'
import {
  AlternativeExe,
  GameProgram,
  LaunchOptionSelector,
  LauncherArgs,
  PreferedLanguage,
  Scripts,
  WrappersTable
} from '../components/launch'
import {
  AdvertiseAvxForRosetta,
  AutoDXVK,
  AutoDXVKNVAPI,
  AutoVKD3D,
  BattlEyeRuntime,
  DisableNTSync,
  DisableProtonFixes,
  DisableUMU,
  DlssUpgrade,
  EacRuntime,
  EnableDXVKFpsLimit,
  EnableEsync,
  EnableFSR,
  EnableFsync,
  EnableMsync,
  EnableWineWayland,
  EnableWoW64,
  Fsr4Upgrade,
  GameMode,
  IgnoreGameUpdates,
  Mangohud,
  NvidiaPrime,
  OfflineMode,
  PreferSystemLibs,
  ShowFPS,
  UseOptiScaler,
  VerboseLogs
} from '../components/toggles'
import { LaunchDelay } from '../components/general'
import Tools from '../components/Tools'
import Gamescope from '../components/Gamescope'
import WineVersionSelector from '../components/WineVersionSelector'
import SteamLaunchTarget from '../components/SteamLaunchTarget'
import EnvVariablesTable from '../components/EnvVariablesTable'

import { useContext, useEffect, useState } from 'react'

import { useTranslation } from 'react-i18next'
import { Alert, SettingsCard, TabPanel, Tabs } from 'frontend/components/UI'
import type { TabItem } from 'frontend/components/UI/Tabs'
import {
  FlaskConical,
  Gamepad2,
  Gauge,
  Globe,
  MonitorCog,
  Save,
  ScrollText,
  ShieldAlert,
  SlidersHorizontal,
  TerminalSquare,
  Wine as WineIcon
} from 'lucide-react'
import ContextProvider from 'frontend/state/ContextProvider'
import SettingsContext, { defaultWineVersion } from '../SettingsContext'
import { useSetting } from 'frontend/hooks'
import { useSteamLaunchTargets } from 'frontend/hooks/launchOptions'
import EditGame from 'frontend/components/UI/EditGame'
import useGlobalState from 'frontend/state/GlobalStateV2'
import CategorySettings from './CategorySettings'
import LogSettings from './LogSettings'
import SyncSaves from './SyncSaves'
import { FooterInfo } from '.'
import { focusFirstSettingsControl } from 'frontend/helpers/settingsFocus'

interface Props {
  // Instead of the first one
  initialTab?: string
}

export default function GamesSettings({ initialTab }: Props = {}) {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const { isDefault, appName, gameInfo } = useContext(SettingsContext)
  const { closeSettingsModal } = useGlobalState.keys('closeSettingsModal')
  const [wineVersion] = useSetting('wineVersion', defaultWineVersion)
  const [disableUMU] = useSetting('disableUMU', false)
  const [nativeFromApi, setIsNative] = useState(false)
  const [finishSlot, setFinishSlot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    if (!document.body.classList.contains('gamepad-active')) return

    const frame = requestAnimationFrame(() => focusFirstSettingsControl())
    return () => cancelAnimationFrame(frame)
  }, [])
  const isLinux = platform === 'linux'
  const isWin = platform === 'win32'
  const isMac = platform === 'darwin'
  const steamTargets = useSteamLaunchTargets(
    appName,
    gameInfo,
    isLinux || isMac
  )
  // Windows Steam games run through Wine on macOS, not through Aurelia
  const isMacWindowsSteam =
    gameInfo?.runner === 'steam' &&
    isMac &&
    gameInfo?.install?.platform === 'windows'
  // Steam: follows the chosen game version
  const steamPlatform = steamTargets.platform
  const isNative =
    isMac && gameInfo?.runner === 'steam'
      ? !isMacWindowsSteam
      : steamPlatform
        ? steamPlatform === 'linux'
        : nativeFromApi
  // Hide card when both rows hide
  const showSteamCard =
    gameInfo?.runner === 'steam' &&
    !isDefault &&
    (isLinux || (isMac && steamTargets.targets.length > 1))
  const isCrossover = wineVersion?.type === 'crossover'
  const showCloudSavesTab =
    gameInfo?.runner === 'gog' ||
    gameInfo?.runner === 'legendary' ||
    (gameInfo?.runner === 'steam' &&
      gameInfo.is_installed &&
      !isMacWindowsSteam)
  const isBrowserGame = gameInfo?.install.platform === 'Browser'
  const isManagedElsewhere = isExternal(gameInfo?.runner)
  const isSideloaded = gameInfo?.runner === 'sideload'
  // Aurelia's Proton handles these itself
  const isAureliaProton = isLinux && gameInfo?.runner === 'steam'
  // Steam uses Modify installation instead
  const showPreferredLanguage =
    !isSideloaded && !isManagedElsewhere && gameInfo?.runner !== 'steam'

  // The others only have details and categories
  const hasSettings = isDefault || (!!gameInfo?.is_installed && !isBrowserGame)
  const showWineTab = !isWin && !isNative && !isBrowserGame
  const showOtherTab = isLinux || (isMac && !isNative) || showSteamCard

  const [value, setValue] = useState(
    initialTab ||
      (!isDefault
        ? 'details'
        : localStorage.getItem('default') || (isWin ? 'advanced' : 'wine'))
  )

  // Every game opens on its details
  const handleChange = (tab: string) => {
    setValue(tab)
    if (isDefault) localStorage.setItem('default', tab)
  }

  useEffect(() => {
    if (initialTab) setValue(initialTab)
  }, [initialTab])

  useEffect(() => {
    if (!gameInfo) return
    void window.api
      .isNative({ appName: gameInfo.app_name, runner: gameInfo.runner })
      .then(setIsNative)
  }, [gameInfo])

  const settings: (TabItem<string> & { show?: boolean })[] = [
    {
      value: 'wine',
      label: t('settings.section.wineVersion'),
      show: showWineTab
    },
    {
      value: 'other',
      label: t('settings.navbar.other'),
      show: showOtherTab
    },
    { value: 'advanced', label: t('settings.navbar.advanced') },
    {
      value: 'saves',
      label: t('settings.navbar.sync'),
      show: showCloudSavesTab
    },
    {
      value: 'gamescope',
      label: t('settings.navbar.gamescope'),
      show: isLinux
    },
    {
      value: 'legacy',
      label: t('settings.navbar.legacy'),
      show: isLinux && !isNative
    },
    {
      value: 'log',
      label: t('settings.navbar.log'),
      show: !isDefault
    }
  ]
  const about = [
    { value: 'details', label: t('button.details', { ns: 'gamepage' }) },
    { value: 'categories', label: t('settings.navbar.categories') }
  ]
  const settingsTabs = [
    ...(isDefault ? [] : about),
    ...(hasSettings ? settings.filter(({ show = true }) => show) : [])
  ]
  const activeTab = settingsTabs.some((tab) => tab.value === value)
    ? value
    : settingsTabs[0].value

  return (
    <>
      {/* The button is first, so that Down leads from the tabs to the settings */}
      <div className="settingsTabsRow">
        {!isDefault && (
          <div ref={setFinishSlot} className="settingsTabsRow__finish" />
        )}
        <Tabs
          items={settingsTabs}
          value={activeTab}
          onChange={handleChange}
          aria-label={t('settings.navbar.tabs')}
          className="settingsTabs"
          idPrefix="settings-games"
          activation="manual"
          gamepadNavigation
        />
      </div>

      {isDefault && (
        <Alert variant="warning">{t('settings.default_hint')}</Alert>
      )}

      {!isDefault && gameInfo && (
        <>
          {/* Keeps what was typed while another tab is open */}
          <TabPanel
            value={activeTab}
            idPrefix="settings-games"
            index="details"
            keepMounted
          >
            <EditGame
              gameInfo={gameInfo}
              onClose={closeSettingsModal}
              finishSlot={finishSlot}
            />
          </TabPanel>
          <TabPanel
            value={activeTab}
            idPrefix="settings-games"
            index="categories"
          >
            <CategorySettings />
          </TabPanel>
          <TabPanel value={activeTab} idPrefix="settings-games" index="log">
            <LogSettings />
          </TabPanel>
        </>
      )}

      <TabPanel value={activeTab} idPrefix="settings-games" index="wine">
        <SettingsCard
          glyph={WineIcon}
          title={t('settings.section.wineVersion')}
        >
          <WineVersionSelector />
          <WinePrefix />
          <CrossoverBottle />
        </SettingsCard>
        {!isCrossover && (
          <>
            <SettingsCard
              glyph={MonitorCog}
              title={t('settings.section.graphics')}
            >
              {!isAureliaProton && <AutoDXVK />}
              {isLinux && (
                <>
                  {!window.isSteamDeck && !isAureliaProton && <AutoDXVKNVAPI />}
                  {!isAureliaProton && <AutoVKD3D />}
                  <ProtonNvapi />
                  <Fsr4Upgrade />
                  <DlssUpgrade />
                  <UseOptiScaler />
                </>
              )}
              <HdrMode />
              {isMac && <EnableDXVKFpsLimit />}
            </SettingsCard>
            <SettingsCard
              glyph={SlidersHorizontal}
              title={t('settings.section.winePerformance')}
            >
              <EnableFsync />
              <DisableNTSync />
              <EnableWineWayland />
              <EnableWoW64 />
              <EnableMsync />
              <AdvertiseAvxForRosetta />
            </SettingsCard>
            <SettingsCard
              glyph={FlaskConical}
              title={t('settings.section.wineTools')}
            >
              <Tools />
            </SettingsCard>
          </>
        )}
      </TabPanel>

      <TabPanel value={activeTab} idPrefix="settings-games" index="other">
        <SettingsCard glyph={Gauge} title={t('settings.section.performance')}>
          {!isNative && <ShowFPS />}
          <Mangohud />
          <GameMode />
          <NvidiaPrime />
        </SettingsCard>
        <SettingsCard glyph={MonitorCog} title={t('settings.section.runtimes')}>
          <PreferSystemLibs />
          <SteamRuntime />
          <AureliaLinuxRuntime />
        </SettingsCard>
        {showSteamCard && (
          <SettingsCard glyph={Gamepad2} title={t('settings.section.steam')}>
            <SteamLaunchTarget state={steamTargets} />
          </SettingsCard>
        )}
      </TabPanel>

      <TabPanel value={activeTab} idPrefix="settings-games" index="advanced">
        <SettingsCard
          glyph={SlidersHorizontal}
          title={t('settings.section.launch')}
        >
          {!isSideloaded && !isManagedElsewhere && (
            <>
              <IgnoreGameUpdates />
              <OfflineMode />
            </>
          )}
          {!isDefault && !isBrowserGame && <LaunchDelay />}
          <VerboseLogs />
          {/* Amazon's tool always starts the program of the game */}
          {!isManagedElsewhere && gameInfo?.runner !== 'nile' && (
            <AlternativeExe />
          )}
          <GameProgram />
          <LaunchOptionSelector />
          {!isManagedElsewhere && <LauncherArgs />}
        </SettingsCard>
        <SettingsCard glyph={ScrollText} title={t('setting.scripts')}>
          <Scripts />
        </SettingsCard>
        <SettingsCard
          glyph={TerminalSquare}
          title={t('settings.section.environment')}
        >
          <WrappersTable />
          <EnvVariablesTable />
        </SettingsCard>
        {isLinux &&
          wineVersion?.type === 'proton' &&
          !isNative &&
          !disableUMU &&
          gameInfo?.runner !== 'steam' && (
            <SettingsCard
              glyph={FlaskConical}
              title={t('settings.section.umu')}
            >
              <UmuGameId />
              <DisableProtonFixes />
            </SettingsCard>
          )}
        {showPreferredLanguage && (
          <SettingsCard glyph={Globe} title={t('settings.section.language')}>
            <PreferedLanguage />
          </SettingsCard>
        )}
      </TabPanel>

      <TabPanel value={activeTab} idPrefix="settings-games" index="saves">
        <SettingsCard glyph={Save} title={t('settings.navbar.sync')}>
          <SyncSaves />
        </SettingsCard>
      </TabPanel>

      <TabPanel value={activeTab} idPrefix="settings-games" index="gamescope">
        <Gamescope />
      </TabPanel>

      {isLinux && (
        <TabPanel value={activeTab} idPrefix="settings-games" index="legacy">
          <Alert variant="warning">{t('settings.legacy_warning')}</Alert>
          <SettingsCard glyph={Gauge} title={t('settings.section.legacySync')}>
            <EnableEsync />
          </SettingsCard>
          <SettingsCard
            glyph={MonitorCog}
            title={t('settings.section.legacyGraphics')}
          >
            <EnableFSR />
            <EnableDXVKFpsLimit />
          </SettingsCard>
          {!isAureliaProton && (
            <>
              <SettingsCard
                glyph={ShieldAlert}
                title={t('settings.section.anticheat')}
              >
                <EacRuntime />
                <BattlEyeRuntime />
              </SettingsCard>
              <SettingsCard
                glyph={FlaskConical}
                title={t('settings.section.umu')}
              >
                <DisableUMU />
              </SettingsCard>
            </>
          )}
        </TabPanel>
      )}

      {!isDefault && !['details', 'categories', 'log'].includes(activeTab) && (
        <FooterInfo />
      )}
    </>
  )
}
