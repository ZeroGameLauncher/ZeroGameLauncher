import {
  ClearCache,
  CustomCSS,
  ExperimentalFeatures,
  RefreshGames,
  ResetApp,
  SteamGridDbApiKey
} from '../components/general'
import {
  AllowInstallationBrokenAnticheat,
  DisableDiscounts,
  DisableLogs,
  DownloadNoHTTPS,
  HideWindowOnProtocolLaunch
} from '../components/toggles'
import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EOS_OVERLAY } from 'common/utils'
import ContextProvider from 'frontend/state/ContextProvider'
import { Button, Icon, SettingRow, SettingsCard } from 'frontend/components/UI'
import {
  Bug,
  Check,
  Code2,
  Copy,
  Layers,
  RefreshCw,
  ShieldAlert,
  SquareCheck,
  SquareDashed,
  Terminal,
  Trash2,
  Upload,
  X,
  Download as DownloadIcon
} from 'lucide-react'

function EosOverlay() {
  const { t } = useTranslation()
  const { libraryStatus, platform } = useContext(ContextProvider)
  const isWindows = platform === 'win32'

  const [installed, setInstalled] = useState(false)
  const [version, setVersion] = useState('')
  const [latestVersion, setLatestVersion] = useState('')
  const [isChecking, setIsChecking] = useState(false)
  const [isEnabled, setIsEnabled] = useState(false)
  // Installing or updating
  const isBusy = libraryStatus.some(({ appName }) => appName === EOS_OVERLAY)

  useEffect(() => {
    void window.api.getEosOverlayStatus().then((status) => {
      setInstalled(status.isInstalled)
      setVersion(status.version ?? '')
    })
  }, [isBusy])

  useEffect(() => {
    void window.api.getLatestEosOverlayVersion().then(setLatestVersion)
    if (isWindows) void window.api.isEosOverlayEnabled().then(setIsEnabled)
  }, [])

  const checkForUpdates = async () => {
    setIsChecking(true)
    try {
      await window.api.updateEosOverlayInfo()
      setLatestVersion(await window.api.getLatestEosOverlayVersion())
    } finally {
      setIsChecking(false)
    }
  }

  const install = async () => {
    const error = await window.api.installEosOverlay()
    if (installed || error) return
    setIsEnabled(isWindows)
    await checkForUpdates()
  }

  const remove = async () => {
    setInstalled(!(await window.api.removeEosOverlay()))
  }

  const toggle = async () => {
    if (isEnabled) {
      await window.api.disableEosOverlay('')
      setIsEnabled(false)
    } else {
      setIsEnabled((await window.api.enableEosOverlay('')).wasEnabled)
    }
  }

  const getText = () => {
    if (installed) {
      return isBusy
        ? t('setting.eosOverlay.updating')
        : t('setting.eosOverlay.installed')
    }
    return isBusy
      ? t('setting.eosOverlay.installing')
      : t('setting.eosOverlay.notInstalled')
  }

  const canUpdate = !!latestVersion && version !== latestVersion && !isChecking

  return (
    <SettingsCard
      glyph={Layers}
      title={t('settings.section.eosOverlay')}
      description={t('setting.eosOverlay.description')}
    >
      <SettingRow
        label={getText()}
        description={
          installed && !isBusy
            ? `${t('setting.eosOverlay.currentVersion', {
                version
              })} · ${t('setting.eosOverlay.latestVersion', {
                version: latestVersion
              })}`
            : undefined
        }
      >
        {installed && canUpdate && (
          <Button
            variant="primary"
            icon={<Icon glyph={Upload} size="md" />}
            disabled={isBusy}
            onClick={install}
          >
            {isBusy
              ? t('setting.eosOverlay.updating')
              : t('setting.eosOverlay.updateNow')}
          </Button>
        )}
        {installed && !canUpdate && (
          <Button
            variant="primary"
            icon={<Icon glyph={RefreshCw} size="md" />}
            disabled={isChecking}
            onClick={checkForUpdates}
          >
            {isChecking
              ? t('setting.eosOverlay.checkingForUpdates')
              : t('setting.eosOverlay.checkForUpdates')}
          </Button>
        )}
        {installed && isWindows && (
          <Button
            variant={isEnabled ? 'dangerSubtle' : 'ghost'}
            icon={
              <Icon glyph={isEnabled ? SquareDashed : SquareCheck} size="md" />
            }
            onClick={toggle}
          >
            {isEnabled
              ? t('setting.eosOverlay.disable')
              : t('setting.eosOverlay.enable')}
          </Button>
        )}
        {installed && !isBusy && (
          <Button
            variant="dangerSubtle"
            icon={<Icon glyph={Trash2} size="md" />}
            onClick={remove}
          >
            {t('setting.eosOverlay.remove')}
          </Button>
        )}
        {!installed && !isBusy && (
          <Button
            variant="primary"
            icon={<Icon glyph={DownloadIcon} size="md" />}
            onClick={install}
          >
            {t('setting.eosOverlay.install')}
          </Button>
        )}
        {isBusy && (
          <Button
            variant="dangerSubtle"
            icon={<Icon glyph={X} size="md" />}
            onClick={() => window.api.abort(EOS_OVERLAY)}
          >
            {t('setting.eosOverlay.cancelInstall')}
          </Button>
        )}
      </SettingRow>
    </SettingsCard>
  )
}

interface Props {
  copiedToClipboard: boolean
  onCopySettings: () => void
}

export default function AdvancedSetting({
  copiedToClipboard,
  onCopySettings
}: Props) {
  const { t } = useTranslation()

  return (
    <div className="settingsSections">
      <SettingsCard glyph={Code2} title={t('settings.section.integrations')}>
        <SteamGridDbApiKey />
      </SettingsCard>

      <SettingsCard glyph={ShieldAlert} title={t('settings.section.behaviour')}>
        <DownloadNoHTTPS />
        <DisableLogs />
        <DisableDiscounts />
        <AllowInstallationBrokenAnticheat />
        <HideWindowOnProtocolLaunch />
      </SettingsCard>

      <EosOverlay />

      <SettingsCard glyph={Bug} title={t('settings.section.experimental')}>
        <ExperimentalFeatures />
      </SettingsCard>

      <SettingsCard glyph={Terminal} title={t('settings.section.maintenance')}>
        <CustomCSS />
        <SettingRow
          label={t('settings.copyToClipboard')}
          description={t('settings.copySettings.description')}
        >
          <Button
            variant={copiedToClipboard ? 'primary' : 'ghost'}
            size="sm"
            icon={<Icon glyph={copiedToClipboard ? Check : Copy} size="md" />}
            onClick={onCopySettings}
          >
            {copiedToClipboard
              ? t('settings.copiedToClipboard')
              : t('settings.copySettings.button')}
          </Button>
        </SettingRow>
        <RefreshGames />
        <ClearCache />
        <ResetApp />
      </SettingsCard>
    </div>
  )
}
