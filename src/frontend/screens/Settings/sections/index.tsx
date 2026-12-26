import SettingsContext from '../SettingsContext'
import {
  DetectedControllers,
  GamePadDelayRepeat,
  GamepadButtonMapping,
  GamepadDeadzone
} from '../components/gamepad'
import {
  DisableController,
  DisableGuideButton,
  EnableControllerInConsoleMode,
  DisableGOGPresence,
  ShowValveProton,
  AutoUpdateGames,
  BackupSaves,
  DesktopShortcuts,
  DiscordRPC,
  ExitToTray,
  CheckForAppUpdates,
  HideChangelogOnStartup,
  MenuShortcuts,
  BlackScreen,
  DisableGameTracking,
  MinimizeOnGameLaunch,
  NoTrayIcon,
  PlaytimeSync,
  RememberConsoleMode,
  StartInConsoleMode,
  StartInTray,
  StartSteam,
  SteamShortcuts,
  UseFramelessWindow
} from '../components/toggles'
import {
  Joystick,
  SlidersHorizontal,
  Usb,
  Boxes,
  Gamepad2,
  Package,
  Store,
  Bell,
  Download,
  FolderCog,
  Globe,
  Library,
  Monitor,
  ShieldCheck
} from 'lucide-react'
import {
  AltAureliaBin,
  AltGOGdlBin,
  AltLegendaryBin,
  AltNileBin,
  AureliaDaemonIdleTimeout,
  DefaultSteamPath,
  EgsSettings,
  ItchioCollections,
  LegendaryApiTimeout,
  SteamLinuxRuntimeSettings,
  WindowsSteamRuntime
} from '../components/runners'
import { useContext } from 'react'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  DefaultInstallPath,
  DownloadUnits,
  FreeGameNotifications,
  LaunchDelay,
  LibraryTopSection,
  Logo,
  MaxWorkers,
  ProgramIcon,
  SteamPlatformSwitchInstall,
  WinePrefixesBasePath
} from '../components/general'
import { useTranslation } from 'react-i18next'
import {
  LanguageSelector,
  ThemeSelector
} from 'frontend/components/UI/selectors'
import { SettingsCard } from 'frontend/components/UI'

export function FooterInfo() {
  const { t } = useTranslation()
  const { isDefault, appName } = useContext(SettingsContext)

  const openConfigFile = () => window.api.showConfigFileInFolder(appName)

  return (
    <div className="settingsFooter">
      <span className="settingsFooter__hint">{t('info.settings')}</span>
      {!isDefault && (
        <span className="settingsFooter__appName">
          AppName:&nbsp;
          <button
            type="button"
            className="appNameButton"
            title={t('settings.open-game-settings-file-hint')}
            onClick={openConfigFile}
          >
            {appName}
          </button>
        </span>
      )}
    </div>
  )
}

export function GamepadSettings() {
  const { t } = useTranslation()

  return (
    <div className="settingsSections">
      <SettingsCard
        glyph={Joystick}
        title={t('settings.section.controller')}
        description={t('settings.gamepad.description')}
      >
        <DisableController />
        <EnableControllerInConsoleMode />
        <DisableGuideButton />
        <GamepadDeadzone />
        <GamePadDelayRepeat />
      </SettingsCard>

      <SettingsCard
        glyph={SlidersHorizontal}
        title={t('settings.gamepad.buttonMapping.title')}
        description={t('settings.gamepad.buttonMapping.description')}
      >
        <GamepadButtonMapping />
      </SettingsCard>

      <SettingsCard
        glyph={Usb}
        title={t('settings.gamepad.detected.title')}
        description={t('settings.gamepad.detected.description')}
      >
        <DetectedControllers />
      </SettingsCard>
    </div>
  )
}

export function RunnersSettings() {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const isLinux = platform === 'linux'

  return (
    <div className="settingsSections">
      <SettingsCard glyph={Gamepad2} title={t('settings.section.epic')}>
        <AltLegendaryBin />
        <LegendaryApiTimeout />
        <EgsSettings />
      </SettingsCard>

      <SettingsCard glyph={Store} title={t('settings.section.gog')}>
        <AltGOGdlBin />
        <DisableGOGPresence />
      </SettingsCard>

      <SettingsCard glyph={Package} title={t('settings.section.amazon')}>
        <AltNileBin />
      </SettingsCard>

      <SettingsCard glyph={Boxes} title={t('settings.section.steam')}>
        <AltAureliaBin />
        <DefaultSteamPath />
        <WindowsSteamRuntime />
        <ShowValveProton />
        {isLinux && <SteamLinuxRuntimeSettings />}
        <AureliaDaemonIdleTimeout />
      </SettingsCard>

      <SettingsCard glyph={Library} title={t('settings.section.itchio')}>
        <ItchioCollections />
      </SettingsCard>
    </div>
  )
}

export function GeneralSettings() {
  const { t } = useTranslation()

  return (
    <div className="settingsSections">
      <SettingsCard glyph={Monitor} title={t('settings.section.appearance')}>
        <ThemeSelector />
        <Logo />
        <ProgramIcon />
        <UseFramelessWindow />
        <LibraryTopSection />
      </SettingsCard>

      <SettingsCard glyph={Globe} title={t('settings.section.language')}>
        <LanguageSelector />
      </SettingsCard>

      <SettingsCard glyph={FolderCog} title={t('settings.section.locations')}>
        <DefaultInstallPath />
        <WinePrefixesBasePath />
      </SettingsCard>

      <SettingsCard glyph={Download} title={t('settings.section.downloads')}>
        <AutoUpdateGames />
        <MaxWorkers />
        <SteamPlatformSwitchInstall />
        <DownloadUnits />
      </SettingsCard>

      <SettingsCard glyph={Gamepad2} title={t('settings.section.gameplay')}>
        <MinimizeOnGameLaunch />
        <BlackScreen />
        <LaunchDelay />
        <StartSteam />
        <DisableGameTracking />
        <PlaytimeSync />
        <BackupSaves />
        <DesktopShortcuts />
        <MenuShortcuts />
        <SteamShortcuts />
      </SettingsCard>

      <SettingsCard glyph={Bell} title={t('settings.section.system')}>
        <NoTrayIcon />
        <ExitToTray />
        <StartInTray />
        <StartInConsoleMode />
        <RememberConsoleMode />
        <CheckForAppUpdates />
        <HideChangelogOnStartup />
        <FreeGameNotifications />
      </SettingsCard>

      <SettingsCard glyph={ShieldCheck} title={t('settings.section.privacy')}>
        <DiscordRPC />
      </SettingsCard>
    </div>
  )
}
