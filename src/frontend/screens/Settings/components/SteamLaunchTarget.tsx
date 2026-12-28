import { ChangeEvent, useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Button,
  InfoTooltip,
  SelectField,
  SettingRow,
  PlatformIcon
} from 'frontend/components/UI'
import SettingsContext from '../SettingsContext'
import { openWindowsSteam } from './runners'
import type { InstallPlatform } from 'common/types'
import type { SteamLaunchTarget as Target } from 'common/types/steam'
import type { SteamLaunchTargetsState } from 'frontend/hooks/launchOptions'

const AUTOMATIC = 'automatic'

const PLATFORMS: Record<Target['platform'], InstallPlatform> = {
  linux: 'linux',
  macos: 'Mac',
  windows: 'Windows'
}

interface Props {
  state: SteamLaunchTargetsState
}

const SteamLaunchTarget = ({ state }: Props) => {
  const { t } = useTranslation()
  const { appName, isDefault, gameInfo } = useContext(SettingsContext)
  const { targets, selected, select, refresh } = state

  const [busy, setBusy] = useState(false)
  const [steamRunning, setSteamRunning] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [downloadsOnSwitch, setDownloadsOnSwitch] = useState(false)

  useEffect(() => {
    void window.api
      .getSteamPlatformSwitchInstall()
      .then((mode) => setDownloadsOnSwitch(mode === 'switch'))
      .catch(() => setDownloadsOnSwitch(false))
  }, [])

  const installPath = gameInfo?.install?.install_path

  useEffect(() => {
    if (window.platform !== 'darwin' || gameInfo?.runner !== 'steam') return
    const needsAttention = targets.some(
      (target) =>
        target.id === 'windows-wine' &&
        (target.missing === 'steam-wine' || target.missing === 'steam-sign-in')
    )
    if (!needsAttention) return

    let cancelled = false
    const check = async () => {
      const runtime = await window.api.getSteamRuntimeStatus()
      if (cancelled) return
      setSteamRunning(runtime.running)
      if (runtime.loggedIn || runtime.savedLogin) {
        await refresh()
      }
    }
    void check()
    const timer = setInterval(check, 3000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [gameInfo?.runner, targets, refresh])

  // Nothing to choose between
  if (isDefault || !gameInfo || targets.length < 2) {
    return <></>
  }

  const modeLabel = (target: Target) => {
    switch (target.steamMode) {
      case 'wine':
        return t('setting.steamLaunchTarget.runtime')
      case 'host':
        return t('setting.steamLaunchTarget.host')
      case 'none':
        return t('setting.steamLaunchTarget.none')
      default:
        return t('setting.steamLaunchTarget.native')
    }
  }

  const labelFor = (target: Target) => (
    <span className="steamLaunchTarget__label">
      <PlatformIcon platform={target.platform} />
      {modeLabel(target)}
    </span>
  )

  const fallback = targets.find((target) => target.isDefault)
  const current = targets.find((target) => target.id === selected)
  const missing = current?.missing

  const handleChange = async (event: ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value === AUTOMATIC ? '' : event.target.value
    setError('')
    setMessage('')
    await select(value)
  }

  const run = async (action: () => Promise<string>) => {
    setBusy(true)
    try {
      setMessage(await action())
    } catch (error) {
      setMessage('')
      setError(error instanceof Error ? error.message : `${error}`)
    } finally {
      setBusy(false)
    }
    await refresh()
  }

  const download = async () => {
    if (!current) return
    setError('')
    setMessage('')
    if (missing === 'build' && installPath) {
      // Queued like any other download
      await window.api.install({
        appName,
        runner: 'steam',
        path: installPath,
        platformToInstall: PLATFORMS[current.platform],
        gameInfo,
        installDlcs: [],
        sdlList: [],
        installLanguage: 'en-US'
      })
    } else if (missing === 'steam-wine') {
      await run(async () => {
        const { status, error } = await window.api.installSteamWineRuntime()
        if (status === 'error') throw new Error(error)
        return t('setting.steamLaunchTarget.installDone')
      })
    } else if (missing === 'steam-sign-in') {
      setMessage(t('setting.steamLaunchTarget.opening'))
      await run(async () => {
        const { error, running } = await openWindowsSteam()
        if (error !== undefined) throw new Error(error)
        setSteamRunning(running)
        return running
          ? t('setting.steamLaunchTarget.signInOpened')
          : t('setting.steamLaunchTarget.openingFailed')
      })
    }
  }

  const getActionLabel = () => {
    if (missing === 'build') return t('setting.steamLaunchTarget.downloadBuild')
    if (missing !== 'steam-sign-in') {
      return t('setting.steamLaunchTarget.installRuntime')
    }
    return busy
      ? t('setting.steamLaunchTarget.opening')
      : t('setting.steamLaunchTarget.signIn')
  }

  // Only one platform's files stay installed
  const switchesPlatform =
    new Set(targets.map((target) => target.platform)).size > 1

  // Aurelia downloads a missing build by itself on Linux
  const downloadsItself = window.platform === 'linux' && missing === 'build'
  const waitsForSignIn = missing === 'steam-sign-in' && steamRunning
  const shownFallback =
    current && !current.available && !downloadsItself ? fallback : undefined

  const canDownload =
    (missing === 'build' && !downloadsItself) ||
    missing === 'steam-wine' ||
    (missing === 'steam-sign-in' && !steamRunning)

  const info = () => (
    <ul>
      <li>{t('setting.steamLaunchTarget.info.host')}</li>
      <li>{t('setting.steamLaunchTarget.info.runtime')}</li>
      <li>{t('setting.steamLaunchTarget.info.none')}</li>
    </ul>
  )

  const label = t('setting.steamLaunchTarget.title')

  return (
    <div className="steamLaunchTarget">
      <SettingRow
        label={label}
        labelAfter={<InfoTooltip content={info()} label={label} />}
        htmlFor="steamLaunchTarget"
        className="steamLaunchTarget__row"
      >
        <SelectField
          htmlId="steamLaunchTarget"
          extraClass="steamLaunchTarget__select"
          value={selected || AUTOMATIC}
          onChange={handleChange}
        >
          <option value={AUTOMATIC}>
            <span className="steamLaunchTarget__label">
              {t('setting.steamLaunchTarget.automatic')}
              {fallback && <>({labelFor(fallback)})</>}
            </span>
          </option>
          {targets.map((target) => (
            <option key={target.id} value={target.id}>
              <span className="steamLaunchTarget__option">
                {labelFor(target)}
              </span>
            </option>
          ))}
        </SelectField>
        {canDownload && (
          <Button
            variant="secondary"
            className="steamLaunchTarget__action"
            disabled={busy}
            onClick={download}
          >
            {getActionLabel()}
          </Button>
        )}
      </SettingRow>
      {(message ||
        error ||
        waitsForSignIn ||
        switchesPlatform ||
        shownFallback) && (
        <div className="steamLaunchTarget__hints">
          {shownFallback && (
            <span className="smallInputInfo steamLaunchTarget__label">
              {t('setting.steamLaunchTarget.fallback')}{' '}
              {modeLabel(shownFallback)}
            </span>
          )}
          {waitsForSignIn && (
            <span className="smallInputInfo">
              {t('setting.steamLaunchTarget.steamRunning')}
            </span>
          )}
          {message && <span className="smallInputInfo">{message}</span>}
          {error && <span className="smallInputInfo danger">{error}</span>}
          {switchesPlatform && (
            <span className="smallInputInfo">
              {downloadsOnSwitch
                ? t('setting.steamLaunchTarget.platformSwitchNoteNow')
                : t('setting.steamLaunchTarget.platformSwitchNote')}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

export default SteamLaunchTarget
