import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync
} from 'graceful-fs'

import { AppSettings, WineInstallation } from 'common/types'
import {
  getDefaultWine,
  getLinuxWines,
  getMacWines
} from './utils/compatibility_layers'

import { backendEvents } from './backend_events'
import { configStore } from './constants/key_value_stores'
import { isFlatpak, isLinux, isMac, isWindows } from './constants/environment'
import {
  configPath,
  sharedWinePrefix,
  gamesConfigPath,
  defaultInstallFolder,
  userHome,
  defaultWinePrefixDir
} from './constants/paths'
import { join } from 'path'
import { spawnSync } from 'child_process'
import { updateWineVersionInfos, wineDownloaderInfoStore } from './wine/manager'

function getSteamCompatFolder() {
  // Paths are from https://savelocation.net/steam-game-folder
  if (isWindows) return join(process.env['PROGRAMFILES(X86)'] ?? '', 'Steam')
  if (isMac) return join(userHome, 'Library/Application Support/Steam')

  const flatpakSteamPath = join(
    userHome,
    '.var/app/com.valvesoftware.Steam/.steam/steam'
  )
  const nativeSteamPath = join(userHome, '.steam/steam')
  if (!existsSync(flatpakSteamPath)) return nativeSteamPath

  // There is no `flatpak` command inside Zero's own sandbox to ask whether
  // Steam is installed. The manifest gives us access to Steam's data folder,
  // which stays around after Steam is uninstalled, so only use it when there
  // is no native Steam to prefer instead.
  const useFlatpak = isFlatpak
    ? !existsSync(nativeSteamPath)
    : spawnSync('flatpak', ['info', 'com.valvesoftware.Steam']).status === 0
  return useFlatpak ? flatpakSteamPath : nativeSteamPath
}

/** A damaged file is set aside as `.broken` instead of stopping the start. */
export function readConfigFile(path: string): {
  data: Record<string, unknown>
  error?: unknown
} {
  if (!existsSync(path)) return { data: {} }
  try {
    return { data: JSON.parse(readFileSync(path, 'utf-8')) ?? {} }
  } catch (error) {
    copyFileSync(path, `${path}.broken`)
    return { data: {}, error }
  }
}

/** Replaces the file at once, so a crash cannot leave half of it behind */
export function writeConfigFile(path: string, data: unknown) {
  const text = JSON.stringify(data, null, 2)
  try {
    writeFileSync(`${path}.tmp`, text)
    renameSync(`${path}.tmp`, path)
  } catch {
    // Windows refuses this while another program has the file open
    writeFileSync(path, text)
  }
}

/** Older versions stored these two settings as booleans. */
export function migrateLegacyBooleans(
  settings: Partial<Pick<AppSettings, LegacyKeys>>
) {
  if (settings.hdrMode === undefined && settings.enableHDR !== undefined) {
    settings.hdrMode = settings.enableHDR ? 'force' : 'off'
  }
  if (
    settings.nvapiMode === undefined &&
    settings.autoInstallDxvkNvapi !== undefined
  ) {
    settings.nvapiMode = settings.autoInstallDxvkNvapi ? 'auto' : 'off'
  }
}

type LegacyKeys = 'hdrMode' | 'enableHDR' | 'nvapiMode' | 'autoInstallDxvkNvapi'

/** The global settings, kept in config.json. Use the static method get(). */
export class GlobalConfig {
  private static instance?: GlobalConfig

  private config?: AppSettings

  /** Why the stored settings could not be read (the logger starts later) */
  public loadError?: unknown

  private constructor() {
    if (!existsSync(configPath)) this.resetToDefaults()
    this.config = this.getSettings()
  }

  public static get(): GlobalConfig {
    return (GlobalConfig.instance ??= new GlobalConfig())
  }

  public set(config: AppSettings) {
    this.config = config
  }

  public hasSetting(key: keyof AppSettings): boolean {
    return Object.hasOwn(configStore.get_nodefault('settings') ?? {}, key)
  }

  public reloadFromFile() {
    this.config = undefined
    this.config = this.getSettings()
  }

  /** Detects Wine/Proton on the user's system. */
  public async getAlternativeWine(
    scanCustom = true
  ): Promise<WineInstallation[]> {
    if (isWindows) return []

    if (wineDownloaderInfoStore.get('wine-releases', []).length === 0) {
      await updateWineVersionInfos(true)
    }

    return isMac ? getMacWines() : getLinuxWines(scanCustom)
  }

  public getSettings(): AppSettings {
    if (this.config) return this.config

    mkdirSync(gamesConfigPath, { recursive: true })

    const factoryDefaults = this.getFactoryDefaults()
    if (!existsSync(configPath)) return factoryDefaults

    const { data, error } = readConfigFile(configPath)
    this.loadError = error
    const stored = (data.defaultSettings ?? {}) as Partial<AppSettings>

    // keep old setting value for backwards compatibility, always use defaultWinePrefixDir in new code
    const winePrefixDir =
      stored.defaultWinePrefixDir || stored.defaultWinePrefix
    if (winePrefixDir) stored.defaultWinePrefixDir = winePrefixDir

    migrateLegacyBooleans(stored)

    // The first start stores every default in config.json, so an install that
    // ran before Flatpak Steam was detected keeps the native path forever. If
    // that stored path does not exist and Steam was found elsewhere, follow
    // the detected folder. A path the user set by hand is left alone.
    const nativeSteamPath = join(userHome, '.steam/steam')
    const storedSteamPath = stored.defaultSteamPath
    const defaultSteamPath =
      storedSteamPath === nativeSteamPath && !existsSync(nativeSteamPath)
        ? factoryDefaults.defaultSteamPath
        : (storedSteamPath ?? factoryDefaults.defaultSteamPath)

    return {
      ...factoryDefaults,
      ...stored,
      winePrefix: isWindows
        ? ''
        : (stored.winePrefix ?? factoryDefaults.winePrefix).replace(
            /^~/,
            userHome
          ),
      defaultSteamPath
    }
  }

  public getFactoryDefaults(): AppSettings {
    // @ts-expect-error FIXME: Settings values don't work like this in other parts of the codebase
    const defaultWine: WineInstallation = isWindows ? {} : getDefaultWine()

    const bottles = join(
      userHome,
      'Library/Application Support/CrossOver/Bottles'
    )

    const settings: Partial<AppSettings> = {
      addDesktopShortcuts: false,
      addStartMenuShortcuts: false,
      autoInstallDxvk: isLinux || isMac,
      autoInstallVkd3d: isLinux,
      autoInstallDxvkNvapi: isLinux,
      addSteamShortcuts: false,
      preferSystemLibs: false,
      autoUpdateGames: false,
      startSteam: false,
      blackScreen: false,
      disableGameTracking: false,
      checkForAppUpdates: true,
      backupSaves: true,
      maxSaveBackupSize: 1,
      customWinePaths: [],
      defaultInstallPath: defaultInstallFolder,
      libraryTopSection: 'disabled',
      defaultSteamPath: getSteamCompatFolder(),
      defaultWinePrefix: defaultWinePrefixDir,
      defaultWinePrefixDir: defaultWinePrefixDir,
      hideChangelogsOnStartup: false,
      disableDiscounts: false,
      language: 'en',
      maxWorkers: 0,
      downloadUnits: 'mib',
      minimizeOnLaunch: false,
      nvidiaPrime: false,
      enviromentOptions: [],
      wrapperOptions: [],
      showFps: false,
      useGameMode: isFlatpak,
      wineCrossoverBottle: existsSync(join(bottles, 'Heroic'))
        ? 'Heroic'
        : 'Zero',
      winePrefix: isWindows ? '' : sharedWinePrefix,
      wineVersion: defaultWine,
      enableEsync: true,
      enableFsync: isLinux,
      enableMsync: isMac,
      enableWineWayland: false,
      enableHDR: false,
      hdrMode: 'auto',
      nvapiMode: 'auto',
      disableNTSync: false,
      fsr4Upgrade: false,
      dlssUpgrade: false,
      useOptiScaler: false,
      umuGameId: '',
      disableProtonFixes: false,
      enableWoW64: false,
      eacRuntime: isLinux,
      gamepadRepeatDelay: 50,
      gamepadInitialRepeatDelay: 300,
      gamepadDeadzone: 0.15,
      gamepadButtonMapping: {},
      disableGuideButton: false,
      battlEyeRuntime: isLinux,
      framelessWindow: false,
      hideWindowOnProtocolLaunch: false,
      beforeLaunchScriptPath: '',
      afterLaunchScriptPath: '',
      disableUMU: false,
      verboseLogs: true,
      defaultSteamRuntime: false,
      downloadProtonToSteam: false,
      advertiseAvxForRosetta: isMac && defaultWine.type === 'toolkit',
      noTrayIcon: false,
      showValveProton: false,
      steamGridDbApiKey: '',
      disableGOGPresence: false
    }
    // @ts-expect-error TODO: We need to settle on *one* place to define settings defaults
    return settings
  }

  public setSetting(key: keyof AppSettings, value: unknown) {
    const config = this.getSettings()
    const configStoreSettings = configStore.get_nodefault('settings') || config
    configStore.set('settings', { ...configStoreSettings, [key]: value })

    const oldValue = config[key]
    config[key] = value as never
    this.config = config

    backendEvents.emit('settingChanged', { key, oldValue, newValue: value })

    return this.flush()
  }

  public resetToDefaults() {
    this.config = this.getFactoryDefaults()
    return this.flush()
  }

  public flush() {
    writeConfigFile(configPath, {
      defaultSettings: this.config,
      version: 'v0'
    })
  }
}
