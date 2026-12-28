import { CircleMinus, SquarePlus } from 'lucide-react'
import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import { useSetting } from 'frontend/hooks'
import {
  Alert,
  PathSelectionBox,
  TextInputField,
  SelectField,
  SvgButton
} from 'frontend/components/UI'
import SettingsContext from '../SettingsContext'
import { defaultWineVersion } from '../util'
import { steamCompatdataPrefix } from 'common/steamPrefix'
import {
  type HDRMode,
  type NVAPIMode,
  type SteamRuntimeName
} from 'common/types'
import { Tooltip } from 'frontend/components/UI/basics'
import {
  type SteamLinuxRuntimeChoice,
  type SteamLinuxRuntimeGame
} from 'common/types/steam'

export const WinePrefix = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const { getSetting, runner, gameInfo } = useContext(SettingsContext)
  const wineVersion = getSetting('wineVersion', defaultWineVersion)

  const isWin = platform === 'win32'
  const isMacWindowsSteam =
    runner === 'steam' &&
    platform === 'darwin' &&
    gameInfo?.install?.platform === 'windows'

  const [sharedWinePrefix] = useSetting('sharedWinePrefix', '')
  const [winePrefix, setWinePrefix] = useSetting('winePrefix', sharedWinePrefix)
  const [steamPrefix, setSteamPrefix] = useSetting('steamPrefix', '')

  const prefixLabel = isMacWindowsSteam
    ? t('setting.windowsSteamPrefix')
    : t('setting.wineprefix')
  const prefixDialogTitle = isMacWindowsSteam
    ? t('box.windowsSteamPrefix')
    : t('box.wineprefix')

  if (isWin || wineVersion.type === 'crossover') {
    return <></>
  }

  // Empty: Steam's compatdata folder
  if (runner === 'steam' && !isMacWindowsSteam) {
    const compatdata = steamCompatdataPrefix(
      gameInfo?.install.install_path,
      gameInfo?.app_name
    )
    return (
      <PathSelectionBox
        htmlId="selectWinePrefix"
        label={t('setting.wineprefix')}
        path={steamPrefix}
        placeholder={compatdata}
        onPathChange={setSteamPrefix}
        type="directory"
        pathDialogTitle={t('box.wineprefix')}
        pathDialogDefaultPath={steamPrefix || compatdata}
        info={t('infobox.steam-wineprefix')}
      />
    )
  }

  return (
    <>
      <PathSelectionBox
        htmlId="selectWinePrefix"
        label={prefixLabel}
        path={winePrefix}
        onPathChange={setWinePrefix}
        type="directory"
        pathDialogTitle={prefixDialogTitle}
        pathDialogDefaultPath={winePrefix}
        noDeleteButton
        info={
          <>
            {t('infobox.wine-repfix.message')}{' '}
            <span
              className="link"
              onClick={() =>
                window.api.openExternalUrl(
                  'https://wiki.winehq.org/FAQ#Wineprefixes'
                )
              }
            >
              WinePrefix FAQ
            </span>
          </>
        }
      />
      {gameInfo?.cloud_save_enabled ? (
        <Alert variant="warning">{t('setting.wineprefix-save-warning')}</Alert>
      ) : null}
    </>
  )
}

export function CrossoverBottle() {
  const { t } = useTranslation()
  const [wineCrossoverBottle, setWineCrossoverBottle] = useSetting(
    'wineCrossoverBottle',
    'Zero'
  )
  const [wineVersion] = useSetting('wineVersion', defaultWineVersion)

  if (wineVersion.type !== 'crossover') {
    return <></>
  }

  return (
    <TextInputField
      label={t('setting.winecrossoverbottle')}
      htmlId="crossoverBottle"
      value={wineCrossoverBottle}
      onChange={(newValue) => setWineCrossoverBottle(newValue)}
    />
  )
}

export function CustomWineProton() {
  const { t } = useTranslation()
  const { isDefault } = useContext(SettingsContext)
  const { platform } = useContext(ContextProvider)
  const isWin = platform === 'win32'

  const [customWinePaths, setCustomWinePaths] = useSetting(
    'customWinePaths',
    []
  )

  const [selectedPath, setSelectedPath] = useState('')

  useEffect(() => {
    setSelectedPath(customWinePaths[0] ?? '')
  }, [customWinePaths])

  function selectCustomPath() {
    window.api
      .openDialog({
        buttonLabel: t('box.choose'),
        properties: ['openFile'],
        title: t('box.customWine')
      })
      .then((path) => {
        if (path && !customWinePaths.includes(path)) {
          setCustomWinePaths([...customWinePaths, path])
        }
      })
  }

  function removeCustomPath() {
    setCustomWinePaths(customWinePaths.filter((path) => path !== selectedPath))
  }

  if (!isDefault || isWin) {
    return <></>
  }

  return (
    <SelectField
      label={t('setting.customWineProton')}
      htmlId="selectWinePath"
      disabled={!customWinePaths.length}
      extraClass="rightButtons"
      value={selectedPath}
      onChange={(e) => setSelectedPath(e.target.value)}
      afterSelect={
        <div className="iconsWrapper rightButtons addRemoveSvgButtons">
          <SvgButton onClick={() => removeCustomPath()}>
            <Tooltip content={t('tooltip.removepath')} asChild>
              <CircleMinus
                data-testid="removeWinePath"
                style={{
                  color: selectedPath
                    ? 'var(--danger)'
                    : 'var(--status-warning)',
                  cursor: selectedPath ? 'pointer' : ''
                }}
                size={32}
              />
            </Tooltip>
          </SvgButton>{' '}
          <SvgButton onClick={() => selectCustomPath()}>
            <Tooltip content={t('tooltip.addpath')} asChild>
              <SquarePlus
                data-testid="addWinePath"
                style={{ color: 'var(--success)', cursor: 'pointer' }}
                size={32}
              />
            </Tooltip>
          </SvgButton>
        </div>
      }
    >
      {customWinePaths.map((path: string) => (
        <option key={path} value={path}>
          {path}
        </option>
      ))}
    </SelectField>
  )
}

export const HdrMode = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const { isLinuxNative } = useContext(SettingsContext)
  const [hdrMode, setHdrMode] = useSetting('hdrMode', 'auto')

  if (platform !== 'linux' || isLinuxNative) {
    return <></>
  }

  return (
    <SelectField
      htmlId="hdrMode"
      label={t('setting.hdrMode.label')}
      value={hdrMode}
      onChange={(event) => setHdrMode(event.target.value as HDRMode)}
      info={t('help.hdrMode')}
    >
      <option value="auto">{t('setting.hdrMode.auto')}</option>
      <option value="force">{t('setting.hdrMode.force')}</option>
      <option value="off">{t('setting.hdrMode.off')}</option>
    </SelectField>
  )
}

export const ProtonNvapi = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const [wineVersion] = useSetting('wineVersion', defaultWineVersion)
  const [nvapiMode, setNvapiMode] = useSetting('nvapiMode', 'auto')

  if (platform !== 'linux' || wineVersion.type !== 'proton') {
    return <></>
  }

  return (
    <SelectField
      htmlId="nvapiMode"
      label={t('setting.nvapiMode.label')}
      value={nvapiMode}
      onChange={(event) => setNvapiMode(event.target.value as NVAPIMode)}
      info={t('help.nvapiMode')}
    >
      <option value="auto">{t('setting.nvapiMode.auto')}</option>
      <option value="off">{t('setting.nvapiMode.off')}</option>
      <option value="force">{t('setting.nvapiMode.force')}</option>
    </SelectField>
  )
}

// Names as they appear in the Steam client
const RUNTIME_NAMES = {
  'umu-scout': 'Steam Linux Runtime 1.0 (scout-on-soldier)',
  'umu-soldier': 'Steam Linux Runtime 2.0 (soldier)',
  'umu-sniper': 'Steam Linux Runtime 3.0 (sniper)',
  'umu-steamrt4': 'Steam Linux Runtime 4.0'
} as const satisfies Record<SteamRuntimeName, string>

export function SteamRuntime() {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const { isDefault, isLinuxNative, runner } = useContext(SettingsContext)
  const [gameSteamRuntime, setGameSteamRuntime] = useSetting(
    'steamRuntime',
    false
  )
  const [defaultSteamRuntime, setDefaultSteamRuntime] = useSetting(
    'defaultSteamRuntime',
    false
  )

  const steamRuntime = isDefault ? defaultSteamRuntime : gameSteamRuntime
  const setSteamRuntime = isDefault
    ? setDefaultSteamRuntime
    : setGameSteamRuntime

  // Steam launches ignore this setting
  if (
    platform !== 'linux' ||
    (!isDefault && (!isLinuxNative || runner === 'steam'))
  )
    return <></>

  return (
    <SelectField
      label={
        isDefault
          ? t('setting.steamRuntime.defaultLabel')
          : t('setting.steamRuntime.label')
      }
      info={t('help.steamruntime')}
      htmlId="steamruntime"
      onChange={({ target }) =>
        setSteamRuntime(
          target.value !== 'none' && (target.value as SteamRuntimeName)
        )
      }
      value={steamRuntime || 'none'}
    >
      <option value={'none'}>
        {t('setting.steamRuntime.noRuntimeOption')}
      </option>
      {Object.entries(RUNTIME_NAMES).map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  )
}

// Names as they appear in the Steam client
const AURELIA_RUNTIMES: Record<string, string> = {
  scout: 'Steam Linux Runtime 1.0 (scout)',
  soldier: 'Steam Linux Runtime 2.0 (soldier)',
  sniper: 'Steam Linux Runtime 3.0 (sniper)',
  steamrt4: 'Steam Linux Runtime 4.0'
}

const CHOICES: SteamLinuxRuntimeChoice[] = [
  'auto',
  'none',
  'scout',
  'soldier',
  'sniper',
  'steamrt4'
]

/** Steam games: Aurelia's runtime container. */
export function AureliaLinuxRuntime() {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const { isDefault, isLinuxNative, runner, appName } =
    useContext(SettingsContext)
  const [choice, setChoice] = useSetting('aureliaLinuxRuntime', 'auto')
  // Aurelia's stored state, read once
  const [stored, setStored] = useState<SteamLinuxRuntimeGame>()

  // Only native builds use these
  const shown =
    platform === 'linux' && !isDefault && runner === 'steam' && isLinuxNative

  useEffect(() => {
    if (!shown) return
    window.api
      .steamLinuxRuntime(appName)
      .then(setStored)
      .catch((error) =>
        window.api.logError(
          `Could not read the Steam Linux Runtime: ${String(error)}`
        )
      )
  }, [shown, appName])

  if (!shown) {
    return <></>
  }

  const change = async (value: SteamLinuxRuntimeChoice) => {
    setChoice(value)
    try {
      setStored(await window.api.steamLinuxRuntime(appName, value))
    } catch (error) {
      window.api.logError(
        `Could not set the Steam Linux Runtime: ${String(error)}`
      )
    }
  }

  // Auto's pick, if Aurelia stores auto
  const autoPick = stored?.choice === 'auto' ? stored.effective : undefined
  const autoName =
    autoPick === 'none'
      ? t('setting.aureliaLinuxRuntime.host')
      : autoPick && (AURELIA_RUNTIMES[autoPick] ?? autoPick)
  const autoLabel =
    choice === 'auto' && autoName
      ? t('setting.aureliaLinuxRuntime.autoNative', { name: autoName })
      : t('setting.aureliaLinuxRuntime.auto')

  return (
    <SelectField
      htmlId="aureliaLinuxRuntime"
      label={t('setting.aureliaLinuxRuntime.label')}
      info={t('help.aureliaLinuxRuntime')}
      onChange={(event) =>
        void change(event.target.value as SteamLinuxRuntimeChoice)
      }
      value={CHOICES.includes(choice) ? choice : 'auto'}
    >
      {CHOICES.map((id) => (
        <option key={id} value={id}>
          {id === 'auto'
            ? autoLabel
            : id === 'none'
              ? t('setting.aureliaLinuxRuntime.none')
              : AURELIA_RUNTIMES[id]}
        </option>
      ))}
    </SelectField>
  )
}

export const UmuGameId = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const [wineVersion] = useSetting('wineVersion', defaultWineVersion)
  const [umuGameId, setUmuGameId] = useSetting('umuGameId', '')

  if (platform !== 'linux' || wineVersion.type !== 'proton') {
    return <></>
  }

  return (
    <TextInputField
      htmlId="umuGameId"
      label={t('setting.umuGameId')}
      placeholder={t('placeholder.umuGameId')}
      value={umuGameId}
      onChange={setUmuGameId}
      info={t('help.umuGameId')}
    />
  )
}
