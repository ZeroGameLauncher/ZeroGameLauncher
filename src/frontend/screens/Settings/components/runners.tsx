import {
  useEffect,
  useState,
  ChangeEvent,
  useContext,
  useCallback
} from 'react'
import { useTranslation } from 'react-i18next'
import { type TFunction } from 'i18next'
import {
  PathSelectionBox,
  ToggleSwitch,
  SelectField,
  Button
} from 'frontend/components/UI'
import { useSetting, useHelp } from 'frontend/hooks'
import { MultiSelectField, SliderField } from 'frontend/components/UI/fields'
import { itchioConfigStore } from 'frontend/helpers/electronStores'
import ContextProvider from 'frontend/state/ContextProvider'
import SettingsContext from '../SettingsContext'
import {
  type SteamLinuxRuntimeSettings as Settings,
  type SteamWindowsRuntimeStatus
} from 'common/types/steam'
import { type WineInstallation } from 'common/types'

const altBinary = (
  setting: 'altLegendaryBin' | 'altGogdlBin' | 'altNileBin' | 'altAureliaBin',
  htmlId: string,
  getVersion: () => Promise<string>,
  texts: (t: TFunction) => {
    label: string
    placeholder: string
    pathDialogTitle: string
    version: string
  }
) =>
  function AltBinary() {
    const { t } = useTranslation()
    const [version, setVersion] = useState('')
    const [path, setPath] = useSetting(setting, '')
    const { version: versionLabel, ...labels } = texts(t)

    useEffect(() => {
      let active = true
      let timer: ReturnType<typeof setTimeout>
      void getVersion().then((found) => {
        // The path was changed in the meantime
        if (!active) return
        if (found !== 'invalid') return setVersion(found)
        setVersion('Invalid')
        timer = setTimeout(() => {
          setPath('')
          setVersion('')
        }, 3000)
      })
      return () => {
        active = false
        clearTimeout(timer)
      }
    }, [path])

    return (
      <PathSelectionBox
        htmlId={htmlId}
        type="file"
        onPathChange={setPath}
        path={path}
        afterInput={
          version ? (
            <span className="fieldCaption">
              <span className="fieldCaption__label">{versionLabel}</span>
              <span className="fieldCaption__value">{version}</span>
            </span>
          ) : undefined
        }
        {...labels}
      />
    )
  }

export const AltLegendaryBin = altBinary(
  'altLegendaryBin',
  'setting-alt-legendary',
  () => window.api.getLegendaryVersion(),
  (t) => ({
    label: t('setting.alt-legendary-bin'),
    placeholder: t('placeholder.alt-legendary-bin'),
    pathDialogTitle: t('box.choose-legendary-binary'),
    version: t('other.legendary-version')
  })
)

export const AltGOGdlBin = altBinary(
  'altGogdlBin',
  'setting-alt-gogdl',
  () => window.api.getGogdlVersion(),
  (t) => ({
    label: t('setting.alt-gogdl-bin'),
    placeholder: t('placeholder.alt-gogdl-bin'),
    pathDialogTitle: t('box.choose-gogdl-binary'),
    version: t('other.gogdl-version')
  })
)

export const AltNileBin = altBinary(
  'altNileBin',
  'setting-alt-nile',
  () => window.api.getNileVersion(),
  (t) => ({
    label: t('setting.alt-nile-bin'),
    placeholder: t('placeholder.alt-nile-bin'),
    pathDialogTitle: t('box.choose-nile-binary'),
    version: t('other.nile-version')
  })
)

export const AltAureliaBin = altBinary(
  'altAureliaBin',
  'setting-alt-aurelia',
  () => window.api.getAureliaVersion(),
  (t) => ({
    label: t('setting.alt-aurelia-bin'),
    placeholder: t('placeholder.alt-aurelia-bin'),
    pathDialogTitle: t('box.choose-aurelia-binary'),
    version: t('other.aurelia-version')
  })
)

export const LegendaryApiTimeout = () => {
  const { t } = useTranslation()
  // 10 seconds is Legendary's own default
  const [apiTimeout, setApiTimeout] = useSetting('legendaryApiTimeout', 10)

  return (
    <SliderField
      htmlId="setting-legendary-api-timeout"
      value={apiTimeout}
      step={5}
      min={10}
      max={120}
      onChange={setApiTimeout}
      label={t('setting.legendary-api-timeout')}
      description={t('setting.legendary-api-timeout-description')}
      marks={[
        { value: 10, label: '10 s' },
        { value: 120, label: '120 s' }
      ]}
    />
  )
}

export const EgsSettings = () => {
  const { t } = useTranslation()
  const [isSyncing, setIsSyncing] = useState(false)
  const { platform, refreshLibrary, showDialogModal } =
    useContext(ContextProvider)
  const [egsPath, setEgsPath] = useSetting('egsLinkedPath', '')

  // `path`: the Wine prefix the launcher is installed in, or 'windows'.
  // Empty turns the sync off.
  const handleSync = async (path: string) => {
    setIsSyncing(true)
    const result = await window.api
      .egsSync(path || 'unlink')
      .catch(() => 'Error')
    setIsSyncing(false)

    if (result === 'Error') {
      showDialogModal({
        type: 'ERROR',
        message: t('box.sync.error'),
        title: t('box.error.title')
      })
      return setEgsPath('')
    }
    showDialogModal({
      message: path ? t('message.sync') : t('message.unsync'),
      title: 'EGS Sync'
    })
    setEgsPath(path)
    void refreshLibrary({ runInBackground: false })
  }

  // On Windows, Legendary only needs to be told to enable EGL sync
  if (platform === 'win32') {
    return (
      <ToggleSwitch
        htmlId="syncToggle"
        value={!!egsPath}
        handleChange={() => void handleSync(egsPath ? '' : 'windows')}
        title={t('setting.egs-sync')}
        disabled={isSyncing}
      />
    )
  }

  // On macOS/Linux, we have to give Legendary the path to the Wineprefix
  // the EGL is installed in
  return (
    <PathSelectionBox
      type="directory"
      onPathChange={(path) => void handleSync(path)}
      path={egsPath}
      placeholder={t('placeholder.egs-prefix')}
      pathDialogTitle={t('box.choose-egs-prefix')}
      canEditPath={!isSyncing}
      label={t('setting.egs-sync')}
      info={t('help.general')}
      htmlId="set_epic_sync_path"
    />
  )
}

export const DefaultSteamPath = () => {
  const { t } = useTranslation()
  const { isDefault } = useContext(SettingsContext)
  const [defaultSteamPath, setDefaultSteamPath] = useSetting(
    'defaultSteamPath',
    ''
  )

  const helpContent = t('help.steam_path.info')

  useHelp(
    'defaultSteamPath',
    t('setting.default-steam-path'),
    <p>{helpContent}</p>
  )

  if (!isDefault) return <></>

  return (
    <PathSelectionBox
      type="directory"
      onPathChange={setDefaultSteamPath}
      path={defaultSteamPath}
      pathDialogTitle={t('box.default-steam-path')}
      pathDialogDefaultPath={defaultSteamPath}
      label={t('setting.default-steam-path')}
      htmlId="default_steam_path"
      noDeleteButton
      info={helpContent}
    />
  )
}

const PRESETS = [0, 5, 10, 15, 30, 60, 120]
/** Select value: exit with Zero. */
const WITH_APP = 'app'

export const AureliaDaemonIdleTimeout = () => {
  const { t } = useTranslation()
  // Undefined: Aurelia lacks the option
  const [minutes, setMinutes] = useState<number>()
  // Undefined: Aurelia lacks --owner-pid
  const [withApp, setWithApp] = useState<boolean>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    void Promise.all([
      window.api.getAureliaIdleTimeout(),
      window.api.getAureliaExitWithApp()
    ]).then(([idle, linked]) => {
      if (!active) return
      setMinutes(idle)
      setWithApp(linked)
    })
    return () => {
      active = false
    }
  }, [])

  if (minutes === undefined) return <></>

  const handleChange = async (event: ChangeEvent<HTMLSelectElement>) => {
    const previous = { minutes, withApp }
    const linked = event.target.value === WITH_APP
    setSaving(true)
    try {
      if (withApp !== undefined) {
        setWithApp(await window.api.setAureliaExitWithApp(linked))
      }
      // Owner link overrides the timeout
      if (!linked) {
        const value = Number(event.target.value)
        setMinutes(value)
        setMinutes(await window.api.setAureliaIdleTimeout(value))
      }
    } catch (error) {
      window.api.logError(
        `Could not set the Aurelia idle timeout: ${String(error)}`
      )
      setMinutes(previous.minutes)
      setWithApp(previous.withApp)
    } finally {
      setSaving(false)
    }
  }

  // Keep CLI-set values selectable
  const options = PRESETS.includes(minutes)
    ? PRESETS
    : [...PRESETS, minutes].sort((a, b) => a - b)

  return (
    <SelectField
      htmlId="setting-aurelia-idle-timeout"
      label={t('setting.aurelia-idle-timeout')}
      info={t('setting.aurelia-idle-timeout-description')}
      value={withApp ? WITH_APP : String(minutes)}
      disabled={saving}
      onChange={(event) => void handleChange(event)}
    >
      {withApp !== undefined && (
        <option value={WITH_APP}>
          {t('setting.aurelia-idle-timeout-app')}
        </option>
      )}
      {options.map((value) => (
        <option key={value} value={String(value)}>
          {value === 0
            ? t('setting.aurelia-idle-timeout-never')
            : t('setting.aurelia-idle-timeout-minutes', { count: value })}
        </option>
      ))}
    </SelectField>
  )
}

/** Aurelia's global Steam Linux Runtime switches. */
export const SteamLinuxRuntimeSettings = () => {
  const { t } = useTranslation()
  const [settings, setSettings] = useState<Settings>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void window.api.getSteamLinuxRuntimeSettings().then(setSettings)
  }, [])

  // Older Aurelia has no runtime support
  if (!settings?.supported) {
    return <></>
  }

  const toggle = async (key: 'enabled' | 'autoInstall') => {
    setSaving(true)
    try {
      setSettings(
        await window.api.setSteamLinuxRuntimeSetting(key, !settings[key])
      )
    } catch (error) {
      window.api.logError(
        `Could not change the Steam Linux Runtime ${key} setting: ${String(error)}`
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <ToggleSwitch
        htmlId="steamLinuxRuntime"
        value={settings.enabled}
        disabled={saving}
        handleChange={() => void toggle('enabled')}
        title={t('setting.steam_linux_runtime.enabled')}
        description={t('setting.steam_linux_runtime.enabled-description')}
      />
      <ToggleSwitch
        htmlId="steamLinuxRuntimeAutoInstall"
        value={settings.autoInstall}
        disabled={saving}
        handleChange={() => void toggle('autoInstall')}
        title={t('setting.steam_linux_runtime.auto-install')}
        description={t('setting.steam_linux_runtime.auto-install-description')}
      />
    </>
  )
}

// Gives Windows Steam 20 seconds to open its sign in window
export async function openWindowsSteam(): Promise<{
  error?: string
  running: boolean
}> {
  const result = await window.api.loginSteamWineRuntime()
  if (result.status === 'error') {
    return { error: result.error ?? '', running: false }
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    if ((await window.api.getSteamRuntimeStatus()).running) {
      return { running: true }
    }
  }
  return { running: false }
}

export function WindowsSteamRuntime() {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const [status, setStatus] = useState<SteamWindowsRuntimeStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [wines, setWines] = useState<WineInstallation[]>([])

  const refresh = useCallback(async () => {
    setStatus(await window.api.getSteamRuntimeStatus())
  }, [])

  useEffect(() => {
    if (platform !== 'darwin') return
    void refresh()
    void window.api
      .getAlternativeWine()
      .then(setWines)
      .catch(() => setWines([]))
  }, [platform, refresh])

  useEffect(() => {
    if (
      !status?.supported ||
      !status.installed ||
      status.loggedIn ||
      status.savedLogin ||
      (!status.running && !signingIn)
    ) {
      return
    }
    const timer = setInterval(() => void refresh(), 3000)
    return () => clearInterval(timer)
  }, [status, refresh, signingIn])

  if (platform !== 'darwin') return null

  const run = async (
    action: () => Promise<{ status: 'done' | 'error'; error?: string }>,
    done: string
  ) => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await action()
      if (result.status === 'error') setError(result.error ?? '')
      else setMessage(done)
      await refresh()
    } catch (error) {
      setError(String(error))
    } finally {
      setBusy(false)
    }
  }

  const install = () =>
    run(
      () => window.api.installSteamWineRuntime(),
      t('setting.windowsSteamRuntime.installDone')
    )

  const login = async () => {
    setSigningIn(true)
    setBusy(true)
    setError('')
    setMessage(t('setting.windowsSteamRuntime.opening'))
    try {
      const { error, running } = await openWindowsSteam()
      if (error !== undefined) return setError(error)

      setMessage(
        running
          ? t('setting.windowsSteamRuntime.loginOpened')
          : t('setting.windowsSteamRuntime.openingFailed')
      )
      await refresh()
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : t('setting.windowsSteamRuntime.openFailed')
      )
    } finally {
      setSigningIn(false)
      setBusy(false)
    }
  }

  const runnerOptions = wines.filter(
    (wine) =>
      wine.type !== 'toolkit' && !/game-porting-toolkit|gptk/i.test(wine.bin)
  )
  if (
    status?.runnerPath &&
    !runnerOptions.some((wine) => wine.bin === status.runnerPath)
  ) {
    runnerOptions.push({
      bin: status.runnerPath,
      name: status.runnerPath,
      type: 'wine'
    })
  }

  const setRunner = (bin: string) =>
    run(
      () => window.api.setSteamWineRunner(bin),
      t('setting.windowsSteamRuntime.runnerSaved')
    )

  const stop = () =>
    run(
      () => window.api.stopSteamWineRuntime(),
      t('setting.windowsSteamRuntime.stopped')
    )

  const isSignedIn = status?.loggedIn || status?.savedLogin

  const getStatusText = () => {
    if (!status) {
      return t('setting.windowsSteamRuntime.checking')
    }
    if (!status.supported) {
      return t('setting.windowsSteamRuntime.unsupported')
    }
    if (!status.installed) {
      return t('setting.windowsSteamRuntime.notInstalled')
    }
    if (!status.runnerConfigured) {
      return t('setting.windowsSteamRuntime.runnerMissing')
    }
    if (isSignedIn) {
      return t('setting.windowsSteamRuntime.ready')
    }
    return status.running
      ? t('setting.windowsSteamRuntime.running')
      : t('setting.windowsSteamRuntime.notSignedIn')
  }

  return (
    <div className="smallInputInfo">
      <p>{getStatusText()}</p>
      {status?.supported && (
        <>
          <SelectField
            htmlId="steamWineRunner"
            label={t('setting.windowsSteamRuntime.wineVersion')}
            description={
              status.installed
                ? t('setting.windowsSteamRuntime.wineVersionInstalled')
                : t('setting.windowsSteamRuntime.wineVersionDescription')
            }
            value={status.runnerPath ?? ''}
            onChange={(event) => void setRunner(event.target.value)}
            disabled={busy}
          >
            <option value="">
              {t('setting.windowsSteamRuntime.wineVersionAutomatic')}
            </option>
            {runnerOptions.map((wine) => (
              <option key={wine.bin} value={wine.bin}>
                {wine.name}
              </option>
            ))}
          </SelectField>
          {status.winePrefix && (
            <p>
              {t('setting.windowsSteamRuntime.prefix', {
                path: status.winePrefix
              })}
            </p>
          )}
        </>
      )}
      {status?.supported && !status.installed && (
        <Button variant="secondary" disabled={busy} onClick={install}>
          {t('setting.windowsSteamRuntime.install')}
        </Button>
      )}
      {status?.installed && !isSignedIn && !status.running && (
        <Button variant="secondary" disabled={busy} onClick={login}>
          {busy
            ? t('setting.windowsSteamRuntime.opening')
            : t('setting.windowsSteamRuntime.signIn')}
        </Button>
      )}
      {status?.running && !isSignedIn && (
        <p>{t('setting.windowsSteamRuntime.blackWindow')}</p>
      )}
      {status?.running && (
        <Button variant="secondary" disabled={busy} onClick={stop}>
          {t('setting.windowsSteamRuntime.stop')}
        </Button>
      )}
      {message && <p>{message}</p>}
      {error && <p className="danger">{error}</p>}
    </div>
  )
}

/** The itch.io collections whose games are in the library */
export const ItchioCollections = () => {
  const { t } = useTranslation()
  const { refreshLibrary } = useContext(ContextProvider)
  const [chosen, setChosen] = useState(() =>
    itchioConfigStore.get('chosenCollections', [])
  )
  // Every refresh of the library updates them, and renders this again
  const options = itchioConfigStore
    .get('collections', [])
    .map(({ id, title }) => ({ value: `${id}`, label: title }))

  const choose = (values: string[]) => {
    // In the order shown, new games go into the first one
    const ids = options
      .filter(({ value }) => values.includes(value))
      .map(({ value }) => Number(value))
    itchioConfigStore.set('chosenCollections', ids)
    setChosen(ids)
    void refreshLibrary({ library: 'itchio', runInBackground: true })
  }

  return (
    <MultiSelectField
      htmlId="itchioCollections"
      label={t('setting.itchio-collections.label')}
      description={t('setting.itchio-collections.description')}
      placeholder={t(
        options.length
          ? 'setting.itchio-collections.default'
          : 'setting.itchio-collections.empty'
      )}
      disabled={!options.length}
      options={options}
      // Without the ones which were deleted on itch.io
      values={options
        .map(({ value }) => value)
        .filter((value) => chosen.includes(Number(value)))}
      onChange={choose}
    />
  )
}
