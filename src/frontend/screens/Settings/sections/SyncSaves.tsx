import { useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Cloud } from 'lucide-react'
import { SyncType } from 'common/types'
import { GOGCloudSavesLocation } from 'common/types/gog'
import { getSavePathFingerprint } from 'common/utils'
import {
  Alert,
  Button,
  PathSelectionBox,
  SelectField,
  SettingRow,
  ToggleSwitch,
  EmptyState
} from 'frontend/components/UI'
import { ProgressDialog } from 'frontend/components/UI/ProgressDialog'
import { TextWithProgress } from 'frontend/components/UI/basics'
import { syncSaves } from 'frontend/helpers'
import { useSetting } from 'frontend/hooks'
import ContextProvider from 'frontend/state/ContextProvider'
import SettingsContext, { defaultWineVersion } from '../SettingsContext'
import SaveBackups from './SaveBackups'
import {
  SteamCloudSyncPanel,
  useSteamCloudSyncStatus
} from 'frontend/components/UI/CloudSyncStatus'

function AutoSync({ disabled }: { disabled?: boolean }) {
  const { t } = useTranslation()
  const { runner } = useContext(SettingsContext)
  const [autoSyncSaves, setAutoSyncSaves] = useSetting(
    'autoSyncSaves',
    runner === 'steam'
  )

  return (
    <ToggleSwitch
      htmlId="autosync"
      value={autoSyncSaves}
      disabled={disabled}
      handleChange={() => setAutoSyncSaves(!autoSyncSaves)}
      title={t('setting.autosync')}
    />
  )
}

function SteamSync() {
  const { t } = useTranslation()
  const { appName } = useContext(SettingsContext)
  const status = useSteamCloudSyncStatus(appName)

  if (!status) {
    return <EmptyState glyph={Cloud} title={t('cloudSync.hint.checking')} />
  }

  return (
    <>
      <AutoSync />
      <SteamCloudSyncPanel appName={appName} status={status} />
    </>
  )
}

// Epic keeps its saves in one folder, GOG in one or more named ones
function StoreSync({ runner }: { runner: 'legendary' | 'gog' }) {
  const { t } = useTranslation()
  const { appName, gameInfo } = useContext(SettingsContext)
  const { platform } = useContext(ContextProvider)
  const isWin = platform === 'win32'
  const isGog = runner === 'gog'

  const [savesPath, setSavesPath] = useSetting('savesPath', '')
  const [gogSaves, setGogSaves] = useSetting('gogSaves', [])
  const [sharedWinePrefix] = useSetting('sharedWinePrefix', '')
  const [winePrefix] = useSetting('winePrefix', sharedWinePrefix)
  const [wineVersion] = useSetting('wineVersion', defaultWineVersion)
  const [knownFingerprint, setFingerprint] = useSetting(
    'savesPathFingerprint',
    ''
  )
  const [, setIsCustom] = useSetting('savePathIsCustom', false)

  const locations: GOGCloudSavesLocation[] = isGog
    ? gogSaves
    : [{ name: '', location: savesPath }]
  const setLocations = (saves: GOGCloudSavesLocation[]) =>
    isGog ? setGogSaves(saves) : setSavesPath(saves[0].location)
  const hasLocation = locations.some(({ location }) => location)
  const hasAllLocations = locations.every(({ location }) => location)

  const isSupported = !!gameInfo?.cloud_save_enabled
  const isLinuxNative = isGog && gameInfo?.install.platform === 'linux'
  // Changes with everything the save folder depends on
  const fingerprint = gameInfo
    ? getSavePathFingerprint(gameInfo, { winePrefix, wineVersion }, !isWin)
    : ''

  const [isLoading, setIsLoading] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncType, setSyncType] = useState<SyncType>('--skip-upload')
  const [output, setOutput] = useState<string[]>()
  const [retry, setRetry] = useState(0)
  const [detectError, setDetectError] = useState(false)
  const detectionId = useRef(0)

  const detect = async () => {
    // Set before fingerprints were kept, by hand as far as we know
    if (!knownFingerprint && hasLocation) {
      setFingerprint(fingerprint)
      setIsCustom(true)
      return
    }
    if (knownFingerprint === fingerprint && hasLocation && !retry) return

    const requestId = ++detectionId.current
    setIsLoading(true)
    setDetectError(false)
    try {
      const { paths, updated, cancelled } = await window.api.detectSavePaths(
        appName,
        runner
      )
      if (requestId !== detectionId.current) return

      const found =
        typeof paths === 'string' ? [{ name: '', location: paths }] : paths
      if (updated && found.length && (isGog || found[0].location)) {
        setLocations(found)
        setIsCustom(false)
        // The next look at this page is not a reason to search again
        setFingerprint(fingerprint)
        setRetry(0)
      } else if (!cancelled) {
        setDetectError(true)
        if (isGog && !hasLocation) {
          setLocations(
            found.length ? found : [{ name: '__default', location: '' }]
          )
        }
      }
    } catch (error) {
      window.api.logError(`Could not detect save path for ${appName}: ${error}`)
    } finally {
      if (requestId === detectionId.current) setIsLoading(false)
    }
  }

  useEffect(() => {
    if (isSupported && !isLinuxNative) void detect()
  }, [retry, fingerprint, knownFingerprint])

  const cancelDetection = () => {
    detectionId.current += 1
    if (!isGog) window.api.abort(`${appName}-savePath`)
    window.api.cancelSavePathsDetection(appName, runner)
    setIsLoading(false)
  }

  const handleSync = async () => {
    setIsSyncing(true)
    try {
      const result = isGog
        ? await window.api.syncGOGSaves(locations, appName, syncType)
        : await syncSaves(savesPath, appName, runner, syncType)
      setOutput(result.output.split('\n'))
      window.dispatchEvent(new Event('cloud-saves-synced'))
    } catch (error) {
      window.api.logError(`Sync saves failed for ${appName}: ${error}`)
    } finally {
      setIsSyncing(false)
    }
  }

  if (isLinuxNative || !isSupported) {
    return (
      <Alert variant={isLinuxNative ? 'error' : 'info'}>
        {isLinuxNative
          ? t('settings.saves.gog_linux_native_warning')
          : t('settings.saves.not_supported')}
      </Alert>
    )
  }

  if (isLoading) {
    return (
      <TextWithProgress
        text={t('info.save-sync.searching')}
        onClick={cancelDetection}
      />
    )
  }

  return (
    <>
      {output && (
        <ProgressDialog
          title="Sync-Saves"
          progress={output}
          onClose={() => setOutput(undefined)}
          hideProgress
        />
      )}
      {detectError && (
        <Alert variant="error">{t('setting.savefolder.detect-failed')}</Alert>
      )}
      {locations.map(({ name, location }, index) => (
        <div key={`saves-${name}`} className="saveFolderGroup">
          <PathSelectionBox
            type="directory"
            htmlId={`inputSavePath${index || ''}`}
            placeholder={t('setting.savefolder.placeholder')}
            path={location}
            disabled={isSyncing}
            onPathChange={(path) => {
              setLocations(
                locations.map((save, i) =>
                  i === index ? { name, location: path } : save
                )
              )
              setIsCustom(true)
            }}
            pathDialogTitle={t('box.sync.title')}
            label={name || t('setting.savefolder.title')}
            info={
              <ul>
                <li>{t('help.sync.part1')}</li>
                {!isWin && <li>{t('help.sync.part2')}</li>}
                <li>{t('help.sync.part4')}</li>
              </ul>
            }
          />
          <Alert
            variant={location ? 'info' : 'warning'}
            actions={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRetry(retry + 1)}
              >
                {t('setting.savefolder.retry')}
              </Button>
            }
          >
            {location
              ? t('setting.savefolder.warning')
              : t('setting.savefolder.not-found')}
          </Alert>
        </div>
      ))}
      <div className="settingsManualSyncRowContainer">
        <SettingRow
          className="settingsManualSyncRow"
          label={t('setting.manualsync.title')}
          description={t('help.sync.part3')}
          htmlFor="selectSyncType"
        >
          <SelectField
            htmlId="selectSyncType"
            onChange={setSyncType}
            value={syncType}
            disabled={!hasAllLocations}
            options={[
              ['--skip-upload', t('setting.manualsync.download')],
              ['--skip-download', t('setting.manualsync.upload')],
              ['--force-download', t('setting.manualsync.forcedownload')],
              ['--force-upload', t('setting.manualsync.forceupload')]
            ]}
          />
          <Button
            variant="ghost"
            data-testid="setSync"
            onClick={handleSync}
            disabled={isSyncing || !hasAllLocations}
          >
            {isSyncing
              ? t('setting.manualsync.syncing')
              : t('setting.manualsync.sync')}
          </Button>
        </SettingRow>
      </div>
      <AutoSync disabled={!isGog && !savesPath} />
    </>
  )
}

export default function SyncSaves() {
  const { runner, gameInfo } = useContext(SettingsContext)

  if (runner === 'steam') return <SteamSync />
  if (runner !== 'legendary' && runner !== 'gog') return <></>
  return (
    <>
      <StoreSync runner={runner} />
      {gameInfo?.cloud_save_enabled && <SaveBackups runner={runner} />}
    </>
  )
}
