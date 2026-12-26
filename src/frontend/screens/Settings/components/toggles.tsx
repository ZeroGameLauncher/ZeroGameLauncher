import {
  ComponentType,
  ReactNode,
  useContext,
  useEffect,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { TriangleAlert } from 'lucide-react'
import { AppSettings, Runner, WineInstallation } from 'common/types'
import { formatSize } from 'common/format'
import {
  SelectField,
  TextInputField,
  ToggleSwitch
} from 'frontend/components/UI'
import { getGameInfo } from 'frontend/helpers'
import {
  setControllerEnabledInConsole,
  toggleControllerIsDisabled,
  updateGamepadActions
} from 'frontend/helpers/gamepad'
import { useSetting } from 'frontend/hooks'
import ContextProvider from 'frontend/state/ContextProvider'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'
import { ContextType } from 'frontend/types'
import SettingsContext from '../SettingsContext'
import { defaultWineVersion } from '../util'

// The settings which are on or off
type Flag = {
  [K in keyof AppSettings]-?: NonNullable<AppSettings[K]> extends boolean
    ? K
    : never
}[keyof AppSettings]

interface State {
  t: TFunction
  context: ContextType
  appName: string
  runner?: Runner
  isDefault: boolean
  isLinux: boolean
  isMac: boolean
  isWin: boolean
  isLinuxNative: boolean
  isMacNative: boolean
  wine: WineInstallation
  isOn: (flag: Flag) => boolean
  set: (flag: Flag, value: boolean) => void
}

interface Texts {
  title: string
  description?: string
  info?: ReactNode
  // Shown in place of the title while `work` runs
  busy?: string
}

interface Options {
  // Value of a setting which was never changed
  initial?: boolean
  // The switch shows the opposite of the setting
  inverted?: boolean
  // Leaves the switch out
  when?: (state: State) => boolean
  // Shows the switch as off, and disabled
  off?: (state: State) => boolean
  disabled?: (state: State) => boolean
  // Has to be accepted before turning it on
  confirm?: (t: TFunction) => {
    title: string
    message: string
    yes: string
    no: string
  }
  // Runs before saving, which only happens if it returns true
  work?: (value: boolean, state: State) => Promise<boolean>
  // Runs after saving
  after?: (value: boolean, state: State) => void
  // Shown below the switch while it is on
  More?: ComponentType
}

const toggle = (
  flag: Flag,
  htmlId: string,
  texts: (t: TFunction, state: State) => Texts,
  options: Options = {}
) =>
  function SettingToggle() {
    const { initial = false, inverted, confirm, work, after, More } = options
    const { t } = useTranslation()
    const context = useContext(ContextProvider)
    const settings = useContext(SettingsContext)
    const [busy, setBusy] = useState(false)

    const { platform } = context
    const state: State = {
      t,
      context,
      appName: settings.appName,
      runner: settings.runner,
      isDefault: settings.isDefault,
      isLinux: platform === 'linux',
      isMac: platform === 'darwin',
      isWin: platform === 'win32',
      isLinuxNative: settings.isLinuxNative,
      isMacNative: settings.isMacNative,
      wine: settings.getSetting('wineVersion', defaultWineVersion),
      isOn: (flag) => settings.getSetting(flag, false),
      set: settings.setSetting
    }

    if (options.when && !options.when(state)) return <></>

    const value = settings.getSetting(flag, initial)
    const isOff = options.off?.(state) ?? false
    const { title, busy: busyTitle, ...rest } = texts(t, state)

    const save = async () => {
      if (work) {
        setBusy(true)
        try {
          if (!(await work(!value, state))) return
        } finally {
          setBusy(false)
        }
      }
      settings.setSetting(flag, !value)
      after?.(!value, state)
    }

    const handleChange = () => {
      if (value || !confirm) return void save()

      const { title, message, yes, no } = confirm(t)
      context.showDialogModal({
        title,
        message,
        buttons: [{ text: yes, onClick: () => void save() }, { text: no }],
        type: 'MESSAGE'
      })
    }

    return (
      <>
        <ToggleSwitch
          htmlId={htmlId}
          value={!isOff && value !== Boolean(inverted)}
          handleChange={handleChange}
          title={(busy && busyTitle) || title}
          fading={busy}
          disabled={busy || isOff || options.disabled?.(state)}
          {...rest}
        />
        {value && More && <More />}
      </>
    )
  }

const onLinuxWine = ({ isLinux, isLinuxNative }: State) =>
  isLinux && !isLinuxNative
const onProton = ({ isLinux, wine }: State) => isLinux && wine.type === 'proton'
const onProtonFork = (state: State) =>
  onProton(state) && /GE-Proton|Proton-CachyOS|EM-/i.test(state.wine.name)
const usesDxmt = ({ wine }: State) =>
  wine.bin.includes('toolkit') || wine.name.endsWith('-DXMT')
const withoutTray = ({ isOn }: State) => isOn('noTrayIcon')

/* General */

export const AutoUpdateGames = toggle(
  'autoUpdateGames',
  'autoUpdateGames',
  (t) => ({
    title: t('setting.autoUpdateGames'),
    description: t('setting.autoUpdateGames-description')
  }),
  { initial: true }
)

export const UseFramelessWindow = toggle(
  'framelessWindow',
  'framelessWindow',
  (t) => ({
    title: t('setting.frameless-window.description'),
    description: t('setting.framelessWindow.description')
  }),
  {
    when: () => !window.isSteamDeckGameMode,
    confirm: (t) => ({
      title: t('setting.frameless-window.confirmation.title'),
      message: t('setting.frameless-window.confirmation.message'),
      yes: t('box.ok'),
      no: t('button.cancel')
    })
  }
)

export const MinimizeOnGameLaunch = toggle(
  'minimizeOnLaunch',
  'minimizeOnLaunch',
  (t) => ({
    title: t('setting.minimize-on-launch'),
    description: t('setting.minimizeOnLaunch.description')
  }),
  { off: withoutTray }
)

export const PlaytimeSync = toggle(
  'disablePlaytimeSync',
  'disablePlaytimeSync',
  (t) => ({
    title: t('setting.disablePlaytimeSync'),
    description: t('help.disablePlaytimeSync')
  })
)

const SaveBackupSize = () => {
  const { t } = useTranslation()
  const units = useDisplayUnits((state) => state.units)
  const [maxSize, setMaxSize] = useSetting('maxSaveBackupSize', 1)

  return (
    <SelectField
      label={t('setting.maxSaveBackupSize')}
      htmlId="setMaxSaveBackupSize"
      extraClass="smaller"
      onChange={(event) => setMaxSize(Number(event.target.value))}
      value={maxSize.toString()}
    >
      {[1, 2, 5, 10].map((gib) => (
        <option key={gib} value={gib}>
          {formatSize(gib * 1024 ** 3, units)}
        </option>
      ))}
    </SelectField>
  )
}

export const BackupSaves = toggle(
  'backupSaves',
  'backupSaves',
  (t) => ({
    title: t('setting.backupSaves'),
    description: t('setting.backupSaves-description'),
    info: t('help.backupSaves')
  }),
  { initial: true, More: SaveBackupSize }
)

export const DesktopShortcuts = toggle(
  'addDesktopShortcuts',
  'shortcutsToDesktop',
  (t) => ({
    title: t('setting.adddesktopshortcuts'),
    description: t('setting.adddesktopshortcuts-description')
  }),
  { when: ({ isWin, isLinux }) => isWin || isLinux }
)

export const MenuShortcuts = toggle(
  'addStartMenuShortcuts',
  'shortcutsToMenu',
  (t, { isWin, isLinux }) => ({
    title:
      isWin || isLinux
        ? t('setting.addgamestostartmenu')
        : t('setting.addgamestoapplications'),
    description: t('setting.addgamestoapplications-description')
  })
)

export const SteamShortcuts = toggle(
  'addSteamShortcuts',
  'shortcutsToSteam',
  (t) => ({
    title: t('setting.addgamestosteam'),
    description: t('setting.addgamestosteam-real-description')
  })
)

export const NoTrayIcon = toggle('noTrayIcon', 'noTrayIcon', (t) => ({
  title: t('setting.no-tray-icon')
}))

export const ExitToTray = toggle(
  'exitToTray',
  'exitToTray',
  (t) => ({
    title: t('setting.exit-to-tray'),
    description: t('setting.exit-to-tray-description')
  }),
  { off: withoutTray }
)

export const StartInTray = toggle(
  'startInTray',
  'startInTray',
  (t) => ({ title: t('setting.start-in-tray') }),
  { off: withoutTray, disabled: ({ isOn }) => !isOn('exitToTray') }
)

export const LightIcon = toggle('lightIcon', 'lightIcon', (t) => ({
  title: t('setting.program-icon.light')
}))

export const StartInConsoleMode = toggle(
  'startInConsoleMode',
  'startInConsoleMode',
  (t) => ({
    title: t('setting.start-in-console-mode'),
    description: t('setting.start-in-console-mode-description')
  })
)

export const RememberConsoleMode = toggle(
  'rememberConsoleMode',
  'rememberConsoleMode',
  (t) => ({
    title: t('setting.remember-console-mode'),
    description: t('setting.remember-console-mode-description')
  }),
  { off: ({ isOn }) => isOn('startInConsoleMode') }
)

export const BlackScreen = toggle(
  'blackScreen',
  'blackScreen',
  (t) => ({
    title: t('setting.black-screen'),
    description: t('setting.black-screen-description')
  }),
  {
    when: ({ isWin }) => isWin,
    off: ({ isOn }) => isOn('disableGameTracking')
  }
)

export const DisableGameTracking = toggle(
  'disableGameTracking',
  'disableGameTracking',
  (t) => ({
    title: t('setting.disable-tracking'),
    description: t('setting.disable-tracking-description')
  }),
  { when: ({ isWin }) => isWin }
)

export const StartSteam = toggle(
  'startSteam',
  'startSteam',
  (t) => ({
    title: t('setting.start-steam'),
    description: t('setting.start-steam-description')
  }),
  { when: ({ isWin }) => isWin }
)

export const CheckForAppUpdates = toggle(
  'checkForAppUpdates',
  'checkForAppUpdates',
  (t) => ({
    title: t('setting.check-for-app-updates'),
    description: t('setting.check-for-app-updates-description')
  })
)

export const HideChangelogOnStartup = toggle(
  'hideChangelogsOnStartup',
  'hideChangelogsOnStartup',
  (t) => ({
    title: t('setting.hideChangelogsOnStartup'),
    description: t('setting.hideChangelogsOnStartup-description')
  }),
  { after: (value, { context }) => context.setHideChangelogsOnStartup(value) }
)

export const DiscordRPC = toggle('discordRPC', 'discordRPC', (t) => ({
  title: t('setting.discordRPC'),
  description: t('setting.discordRPC-description')
}))

/* Gamepad */

export const DisableController = toggle(
  'disableController',
  'disableController',
  (t) => ({
    title: t('setting.disable_controller'),
    description: t('setting.disableController.description')
  }),
  { after: (value) => toggleControllerIsDisabled(value) }
)

export const EnableControllerInConsoleMode = toggle(
  'enableControllerInConsoleMode',
  'enableControllerInConsoleMode',
  (t) => ({
    title: t('setting.enable-controller-in-console-mode')
  }),
  { initial: true, after: (value) => setControllerEnabledInConsole(value) }
)

export const DisableGuideButton = toggle(
  'disableGuideButton',
  'disableGuideButton',
  (t) => ({
    title: t('setting.disable_guide_button'),
    description: t('setting.disableGuideButton.description')
  }),
  { after: () => void updateGamepadActions() }
)

/* Runners */

export const DisableGOGPresence = toggle(
  'disableGOGPresence',
  'disableGOGPresence',
  (t) => ({
    title: t('setting.disable_gog_presence'),
    description: t('setting.disable-gog-presence.description')
  })
)

export const ShowValveProton = toggle(
  'showValveProton',
  'showValveProton',
  (t) => ({
    title: t('setting.show_valve_proton.label')
  }),
  {
    when: ({ isLinux }) => isLinux,
    confirm: (t) => ({
      title: t('setting.show_valve_proton.confirmation.title'),
      message: t('setting.show_valve_proton.confirmation.message'),
      yes: t('setting.show_valve_proton.confirmation.show'),
      no: t('setting.show_valve_proton.confirmation.dont_show')
    })
  }
)

export const DownloadProtonToSteam = toggle(
  'downloadProtonToSteam',
  'download-proton-to-steam',
  (t) => ({
    title: t('setting.download-proton-steam'),
    info: t('help.download_proton_steam')
  }),
  { when: ({ isLinux }) => isLinux }
)

/* Advanced */

export const DownloadNoHTTPS = toggle(
  'downloadNoHttps',
  'downloadNoHttps',
  (t) => ({
    title: t('setting.download-no-https'),
    description: t('setting.download-no-https-description')
  })
)

export const DisableLogs = toggle('disableLogs', 'disableLogs', (t) => ({
  title: t('setting.disable_logs'),
  info: t('help.disable_logs')
}))

export const DisableDiscounts = toggle(
  'disableDiscounts',
  'disableDiscounts',
  (t) => ({ title: t('setting.disableDiscounts') }),
  { after: (value, { context }) => context.setDisableDiscounts(value) }
)

export const AllowInstallationBrokenAnticheat = toggle(
  'allowInstallationBrokenAnticheat',
  'disableAnticheatCheck',
  (t) => ({
    title: t('setting.allow_installation_broken_anticheat.label'),
    description: t('setting.allow-broken-anticheat.description')
  }),
  {
    confirm: (t) => ({
      title: t(
        'setting.allow_installation_broken_anticheat.confirmation.title'
      ),
      message: t(
        'setting.allow_installation_broken_anticheat.confirmation.message'
      ),
      yes: t(
        'setting.allow_installation_broken_anticheat.confirmation.understand'
      ),
      no: t('box.no')
    })
  }
)

export const HideWindowOnProtocolLaunch = toggle(
  'hideWindowOnProtocolLaunch',
  'hideWindowOnProtocolLaunch',
  (t) => ({
    title: t('setting.hide-window-on-protocol-launch'),
    info: t('help.hide-window-on-protocol-launch')
  })
)

/* Games, launching */

export const VerboseLogs = toggle(
  'verboseLogs',
  'verboseLogs',
  (t) => ({
    title: t('setting.verboseLogs.description'),
    description: t('setting.verboseLogs.hint')
  }),
  { initial: true }
)

export const IgnoreGameUpdates = toggle(
  'ignoreGameUpdates',
  'ignoreGameUpdates',
  (t) => ({
    title: t('setting.ignoreGameUpdates'),
    description: t('setting.ignoreGameUpdates-description')
  }),
  { when: ({ isDefault }) => !isDefault }
)

const OfflineWarning = () => {
  const { t } = useTranslation()
  const { appName, runner } = useContext(SettingsContext)
  const [canRunOffline, setCanRunOffline] = useState(true)

  useEffect(() => {
    if (!runner) return
    void getGameInfo(appName, runner).then((info) => {
      if (info) setCanRunOffline(info.canRunOffline)
    })
  }, [])

  if (canRunOffline) return null
  return (
    <div className="infoBox saves-warning">
      <TriangleAlert size={18} color="yellow" />
      {t('settings.offline.warning')}
    </div>
  )
}

export const OfflineMode = toggle(
  'offlineMode',
  'offlinemode',
  (t) => ({
    title: t('setting.offlinemode'),
    description: t('setting.offlinemode-description')
  }),
  {
    when: ({ isDefault, runner }) => !isDefault && runner === 'legendary',
    More: OfflineWarning
  }
)

/* Games, Wine graphics */

export const AutoDXVK = toggle(
  'autoInstallDxvk',
  'autodxvk',
  (t) => ({
    title: t('setting.autodxvk'),
    busy: t('please-wait'),
    description: t('setting.autodxvk-description'),
    info: t('help.dxvk')
  }),
  {
    when: (state) => state.wine.type === 'wine' && !usesDxmt(state),
    disabled: ({ isLinux, isOn }) =>
      isLinux && (isOn('autoInstallDxvkNvapi') || isOn('autoInstallVkd3d')),
    work: (value, { appName }) =>
      window.api.toggleDXVK({ appName, action: value ? 'backup' : 'restore' })
  }
)

export const AutoDXVKNVAPI = toggle(
  'autoInstallDxvkNvapi',
  'autodxvknvapi',
  (t) => ({
    title: t('setting.autodxvknvapi'),
    busy: t('please-wait'),
    description: t('setting.autodxvknvapi-description'),
    info: t('help.dxvknvapi')
  }),
  {
    when: ({ wine }) => wine.type === 'wine',
    disabled: ({ isOn }) => !isOn('autoInstallDxvk'),
    work: (value, { appName }) =>
      window.api.toggleDXVKNVAPI({
        appName,
        action: value ? 'backup' : 'restore'
      })
  }
)

export const AutoVKD3D = toggle(
  'autoInstallVkd3d',
  'autovkd3d',
  (t) => ({
    title: t('setting.autovkd3d'),
    busy: t('please-wait'),
    description: t('setting.autovkd3d-description'),
    info: t('help.vkd3d')
  }),
  {
    when: ({ wine }) => wine.type !== 'proton',
    disabled: ({ isOn }) => !isOn('autoInstallDxvk'),
    work: (value, { appName }) =>
      window.api.toggleVKD3D({ appName, action: value ? 'backup' : 'restore' })
  }
)

export const Fsr4Upgrade = toggle(
  'fsr4Upgrade',
  'fsr4Upgrade',
  (t) => ({
    title: t('setting.fsr4Upgrade'),
    description: t('setting.fsr4Upgrade-description'),
    info: t('help.fsr4Upgrade')
  }),
  { when: onProtonFork }
)

export const DlssUpgrade = toggle(
  'dlssUpgrade',
  'dlssUpgrade',
  (t) => ({
    title: t('setting.dlssUpgrade'),
    description: t('setting.dlssUpgrade-description'),
    info: t('help.dlssUpgrade')
  }),
  { when: onProtonFork }
)

export const UseOptiScaler = toggle(
  'useOptiScaler',
  'useOptiScaler',
  (t) => ({
    title: t('setting.useOptiScaler'),
    description: t('setting.useOptiScaler-description'),
    info: t('help.useOptiScaler')
  }),
  { when: onProtonFork }
)

const FsrSharpness = () => {
  const { t } = useTranslation()
  const [maxSharpness, setFsrSharpness] = useSetting('maxSharpness', 5)

  return (
    <SelectField
      htmlId="setFsrSharpness"
      onChange={(event) => setFsrSharpness(Number(event.target.value))}
      value={maxSharpness.toString()}
      label={t('setting.FsrSharpnessStrenght')}
      extraClass="smaller"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </SelectField>
  )
}

export const EnableFSR = toggle(
  'enableFSR',
  'enableFSR',
  (t) => ({
    title: t('setting.enableFSRHack'),
    description: t('setting.enableFSRHack-description'),
    info: t('help.amdfsr')
  }),
  { when: onLinuxWine, More: FsrSharpness }
)

const FpsCap = () => {
  const { t } = useTranslation()
  const [fpsCap, setFpsCap] = useSetting('DXVKFpsCap', '')

  return (
    <TextInputField
      htmlId="DXVKFpsLimitValue"
      placeholder={t('placeholder.dxvkfpsvalue')}
      value={fpsCap}
      onChange={setFpsCap}
    />
  )
}

export const EnableDXVKFpsLimit = toggle(
  'enableDXVKFpsLimit',
  'enableDXVKFpsLimit',
  (t) => ({
    title: t('setting.dxfpslimit'),
    description: t('setting.dxfpslimit-description'),
    info: t('help.dxfpslimit')
  }),
  {
    when: (state) =>
      !state.isWin &&
      !state.isLinuxNative &&
      !state.isMacNative &&
      !usesDxmt(state),
    More: FpsCap
  }
)

/* Games, Wine performance */

export const EnableEsync = toggle('enableEsync', 'esyncToggle', (t) => ({
  title: t('setting.esync'),
  description: t('setting.esync-description'),
  info: t('help.esync')
}))

export const EnableFsync = toggle(
  'enableFsync',
  'fsyncToggle',
  (t) => ({
    title: t('setting.fsync'),
    description: t('setting.fsync-description'),
    info: t('help.fsync')
  }),
  { when: onLinuxWine }
)

export const DisableNTSync = toggle(
  'disableNTSync',
  'disableNTSync',
  (t) => ({
    title: t('setting.disableNTSync'),
    description: t('setting.disableNTSync-description'),
    info: t('help.disableNTSync')
  }),
  { when: onProtonFork }
)

export const EnableWineWayland = toggle(
  'enableWineWayland',
  'wineWaylandToggle',
  (t) => ({
    title: t('setting.wineWayland'),
    description: t('setting.wineWayland-description'),
    info: t('help.wine-wayland')
  }),
  { when: onLinuxWine }
)

export const EnableWoW64 = toggle(
  'enableWoW64',
  'WoW64Toggle',
  (t) => ({
    title: t('setting.WoW64'),
    description: t('setting.wow64.description'),
    info: t('help.WoW64')
  }),
  { when: onLinuxWine }
)

export const EnableMsync = toggle(
  'enableMsync',
  'msyncToggle',
  (t) => ({
    title: t('setting.msync'),
    description: t('setting.msync-description'),
    info: t('help.msync')
  }),
  {
    when: ({ isMac, isMacNative, wine }) =>
      isMac && !isMacNative && !wine.name.endsWith('-DXMT')
  }
)

export const AdvertiseAvxForRosetta = toggle(
  'advertiseAvxForRosetta',
  'advertiseAvxForRosettaToggle',
  (t) => ({
    title: t('setting.advertiseAvxForRosetta'),
    description: t('setting.advertiseAvxForRosetta-description'),
    info: t('help.advertiseAvxForRosetta')
  }),
  {
    when: ({ isMac, isMacNative, wine }) =>
      isMac && !isMacNative && wine.type !== 'wine'
  }
)

/* Games, overlays and runtimes */

export const ShowFPS = toggle(
  'showFps',
  'showFPS',
  (t, { isLinux }) => ({
    title: isLinux ? t('setting.showfps') : t('setting.showMetalOverlay'),
    description: t('setting.showfps-description')
  }),
  { when: ({ isWin }) => !isWin }
)

export const Mangohud = toggle(
  'showMangohud',
  'mongohud',
  (t) => ({
    title: t('setting.mangohud'),
    description: t('setting.mangohud-description'),
    info: t('help.mangohud')
  }),
  { when: ({ isLinux }) => isLinux }
)

export const GameMode = toggle(
  'useGameMode',
  'gamemode',
  (t) => ({
    title: t('setting.gamemode'),
    description: t('setting.gamemode-description'),
    info: t('help.gamemode')
  }),
  {
    when: ({ isLinux }) => isLinux,
    after: (value, { t, isOn, set, context }) => {
      if (value || !isOn('eacRuntime') || !window.isFlatpak) return
      context.showDialogModal({
        title: t('settings.gameMode.eacRuntimeEnabled.title'),
        message: t('settings.gameMode.eacRuntimeEnabled.message'),
        buttons: [
          { text: t('box.yes'), onClick: () => set('eacRuntime', false) },
          { text: t('box.no') }
        ]
      })
    }
  }
)

const installRuntime = async (
  name: Parameters<typeof window.api.downloadRuntime>[0]
) =>
  (await window.api.isRuntimeInstalled(name)) ||
  window.api.downloadRuntime(name)

export const EacRuntime = toggle(
  'eacRuntime',
  'eacRuntime',
  (t) => ({
    title: t('settings.eacRuntime.name'),
    busy: t('settings.eacRuntime.installing'),
    description: t('settings.eacRuntime.hint')
  }),
  {
    when: ({ isLinux }) => isLinux,
    work: async (value, { t, isOn, set, context }) => {
      if (!value) return true
      if (window.isFlatpak && !isOn('useGameMode')) {
        context.showDialogModal({
          title: t('settings.eacRuntime.gameModeRequired.title'),
          message: t('settings.eacRuntime.gameModeRequired.message'),
          buttons: [
            { text: t('box.yes'), onClick: () => set('useGameMode', true) },
            { text: t('box.no') }
          ]
        })
      }
      return installRuntime('eac_runtime')
    }
  }
)

export const BattlEyeRuntime = toggle(
  'battlEyeRuntime',
  'battlEyeRuntime',
  (t) => ({
    title: t('settings.battlEyeRuntime.name'),
    busy: t('settings.battlEyeRuntime.installing'),
    description: t('settings.battlEyeRuntime.hint')
  }),
  {
    when: ({ isLinux }) => isLinux,
    work: async (value) => !value || installRuntime('battleye_runtime')
  }
)

export const PreferSystemLibs = toggle(
  'preferSystemLibs',
  'systemLibsToggle',
  (t) => ({
    title: t('setting.preferSystemLibs'),
    description: t('setting.preferSystemLibs-description'),
    info: t('help.preferSystemLibs')
  }),
  {
    when: ({ isLinux, wine }) =>
      isLinux &&
      wine.type !== 'proton' &&
      wine.type !== 'crossover' &&
      !wine.bin.startsWith('/usr')
  }
)

export const DisableUMU = toggle(
  'disableUMU',
  'disableUMU',
  (t) => ({
    title: t('setting.disableUMU'),
    description: t('setting.disableUMU-description')
  }),
  { when: (state) => !state.isDefault && onProton(state) }
)

export const DisableProtonFixes = toggle(
  'disableProtonFixes',
  'disableProtonFixes',
  (t) => ({
    title: t('setting.disableProtonFixes'),
    description: t('setting.disableProtonFixes-description'),
    info: t('help.disableProtonFixes')
  }),
  { when: onProton }
)

const PRIME_WIKI =
  'https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/wiki/Hybrid-GPUs:-NVIDIA-Optimus-and-AMD-Dynamic-Switchable-Graphics'

const PrimeToggle = toggle('nvidiaPrime', 'nvidiaPrime', (t) => ({
  title: t('setting.nvidiaprime.description'),
  description: t('setting.nvidiaPrime.description'),
  info: (
    <>
      {t('help.nvidiaprime.details')}
      <br />
      <br />
      <a
        className="underlined"
        href=""
        onClick={(event) => {
          event.preventDefault()
          window.api.openExternalUrl(PRIME_WIKI)
        }}
      >
        {t('help.nvidiaprime.link')}
      </a>
    </>
  )
}))

export const NvidiaPrime = () => {
  const { platform } = useContext(ContextProvider)
  const [nvidiaPrime] = useSetting('nvidiaPrime', false)
  const [gpus, setGpus] = useState(0)
  const isLinux = platform === 'linux'

  useEffect(() => {
    if (!isLinux) return
    void window.api.systemInfo.get().then((info) => setGpus(info.GPUs.length))
  }, [isLinux])

  return isLinux && (gpus > 1 || nvidiaPrime) ? <PrimeToggle /> : null
}
