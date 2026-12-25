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
import SettingsContext from '../SettingsContext'
import { useSetting } from 'frontend/hooks'
import { useSteamLaunchTargets } from 'frontend/hooks/launchOptions'
import { defaultWineVersion } from '../util'
import SyncSaves from './SyncSaves'
import { FooterInfo } from '.'
import { GameInfo } from 'common/types'
import { focusFirstSettingsControl } from 'frontend/helpers/settingsFocus'

function getStartingTab(platform: string, gameInfo?: GameInfo | null): string {
  if (platform === 'win32') return 'advanced'
  if (
    !gameInfo ||
    ['Win32', 'Windows', 'windows'].includes(gameInfo.install.platform || '')
  ) {
    return 'wine'
  }
  return platform === 'darwin' ? 'advanced' : 'other'
}

interface Props {
  // Overrides the remembered tab
  initialTab?: string
}

export default function GamesSettings({ initialTab }: Props = {}) {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const { isDefault, appName, gameInfo } = useContext(SettingsContext)
  const [wineVersion] = useSetting('wineVersion', defaultWineVersion)
  const [disableUMU] = useSetting('disableUMU', false)
  const [nativeFromApi, setIsNative] = useState(false)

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
  const isSideloaded = gameInfo?.runner === 'sideload'
  // Aurelia's Proton handles these itself
  const isAureliaProton = isLinux && gameInfo?.runner === 'steam'
  // Steam uses Modify installation instead
  const showPreferredLanguage = !isSideloaded && gameInfo?.runner !== 'steam'

  const showWineTab = !isWin && !isNative && !isBrowserGame
  const showOtherTab = isLinux || (isMac && !isNative) || showSteamCard

  const localStorageKey = gameInfo
    ? `${gameInfo.app_name}-setting_tab`
    : 'default'
  const latestTab =
    initialTab ||
    localStorage.getItem(localStorageKey) ||
    getStartingTab(platform, gameInfo)
  const [value, setValue] = useState(latestTab)

  const handleChange = (tab: string) => {
    setValue(tab)
    localStorage.setItem(localStorageKey, tab)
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

  const tabs: (TabItem<string> & { show?: boolean })[] = [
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
    }
  ]
  const settingsTabs = tabs.filter(({ show = true }) => show)
  const activeTab = settingsTabs.some((tab) => tab.value === value)
    ? value
    : settingsTabs[0].value

  return (
    <>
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

      {isDefault && (
        <Alert variant="warning">{t('settings.default_hint')}</Alert>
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
          {!isSideloaded && (
            <>
              <IgnoreGameUpdates />
              <OfflineMode />
            </>
          )}
          {!isDefault && !isBrowserGame && <LaunchDelay />}
          <VerboseLogs />
          <AlternativeExe />
          <GameProgram />
          <LaunchOptionSelector />
          <LauncherArgs />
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

      {!isDefault && <FooterInfo />}
    </>
  )
}
