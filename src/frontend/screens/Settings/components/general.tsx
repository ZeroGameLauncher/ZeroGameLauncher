import { useTranslation } from 'react-i18next'
import { useSetting, useHelp } from 'frontend/hooks'
import {
  PathSelectionBox,
  SelectField,
  ToggleSwitch,
  Alert,
  Button,
  Icon,
  InfoTooltip,
  SettingRow,
  TextInputField
} from 'frontend/components/UI'
import { FilterOption, FilterOptionList } from 'frontend/components/UI/fields'
import { FREE_GAME_STORE_NAMES, FREE_GAME_STORES } from 'common/types/discounts'
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties
} from 'react'
import classNames from 'classnames'
import { defaultIconColor } from 'common/logo'
import ZeroIcon from 'frontend/components/UI/ZeroIcon'
import { LightIcon } from './toggles'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  LibraryTopSectionOptions,
  ExperimentalFeatures as IExperimentalFeatures
} from 'common/types'
import SettingsContext from '../SettingsContext'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'
import { type DisplayUnits, MEBIBYTES, MEGABYTES } from 'common/format'
import { Brush, RefreshCw, Trash2 } from 'lucide-react'

export const DefaultInstallPath = () => {
  const { t } = useTranslation()

  useHelp(
    'defaultInstallPath',
    t('setting.default-install-path'),
    <p>{t('help.content.defaultInstallPath')}</p>
  )
  const [defaultInstallPath, setDefaultInstallPath] = useSetting(
    'defaultInstallPath',
    ''
  )

  return (
    <PathSelectionBox
      type="directory"
      onPathChange={setDefaultInstallPath}
      path={defaultInstallPath}
      pathDialogTitle={t('box.default-install-path')}
      pathDialogDefaultPath={defaultInstallPath}
      label={t('setting.default-install-path')}
      htmlId="default_install_path"
      noDeleteButton
    />
  )
}

export const WinePrefixesBasePath = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const { isDefault } = useContext(SettingsContext)
  const isWindows = platform === 'win32'

  const [defaultWinePrefixDir, setDefaultWinePrefixDir] = useSetting(
    'defaultWinePrefixDir',
    ''
  )

  if (!isDefault || isWindows) {
    return <></>
  }

  return (
    <PathSelectionBox
      htmlId="selectDefaultWinePrefix"
      label={t('setting.defaultWinePrefix')}
      path={defaultWinePrefixDir}
      onPathChange={setDefaultWinePrefixDir}
      type="directory"
      pathDialogTitle={t('toolbox.settings.wineprefix')}
      noDeleteButton
      pathDialogDefaultPath={defaultWinePrefixDir}
    />
  )
}

export const LibraryTopSection = () => {
  const { t } = useTranslation()
  const { handleLibraryTopSection } = useContext(ContextProvider)
  const [libraryTopSection, setLibraryTopSection] = useSetting(
    'libraryTopSection',
    'disabled'
  )

  const onSectionChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const newValue = event.target.value as LibraryTopSectionOptions
    handleLibraryTopSection(newValue)
    setLibraryTopSection(newValue)
  }

  return (
    <SelectField
      label={t('setting.library_top_section')}
      htmlId="library_top_section_selector"
      onChange={onSectionChange}
      value={libraryTopSection}
    >
      <option value="recently_played">
        {t('setting.library_top_option.recently_played')}
      </option>
      <option value="recently_played_installed">
        {t('setting.library_top_option.recently_played_installed')}
      </option>
      <option value="favourites">
        {t('setting.library_top_option.favourites')}
      </option>
      <option value="disabled">
        {t('setting.library_top_option.disabled')}
      </option>
    </SelectField>
  )
}

export const Logo = () => {
  const { t } = useTranslation()
  const [logo, setLogo] = useSetting('logo', 'worn')

  const onLogoChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const newLogo = event.target.value as typeof logo
    setLogo(newLogo)
    document.documentElement.dataset.logo = newLogo
  }

  return (
    <SelectField
      label={t('setting.logo.title')}
      htmlId="logo_selector"
      onChange={onLogoChange}
      value={logo}
    >
      <option value="clean">{t('setting.logo.clean')}</option>
      <option value="worn">{t('setting.logo.worn')}</option>
      <option value="cut">{t('setting.logo.cut')}</option>
    </SelectField>
  )
}

export const ProgramIcon = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const [savedColor, saveColor] = useSetting('iconColor', defaultIconColor)
  const [isLight] = useSetting('lightIcon', false)
  const [logo] = useSetting('logo', 'worn')
  const [color, setColor] = useState(savedColor)
  const icon = [savedColor, isLight, logo].join()
  const { config } = useContext(SettingsContext)
  const firstIcon = useRef<string>()
  // The settings are empty until they are loaded
  if (config.language) firstIcon.current ??= icon

  useEffect(() => setColor(savedColor), [savedColor])

  // The picker reports every colour the pointer moves over
  useEffect(() => {
    if (color === savedColor) return
    const timer = setTimeout(() => saveColor(color), 400)
    return () => clearTimeout(timer)
  }, [color, savedColor])

  if (platform === 'darwin') return <></>
  const isWindows = platform === 'win32'

  return (
    <>
      <SettingRow
        label={t('setting.program-icon.title')}
        description={
          isWindows
            ? t('setting.program-icon.description')
            : t('setting.program-icon.description-linux')
        }
        htmlFor="programIconColor"
        className="ProgramIcon"
      >
        <span
          className={classNames('ProgramIcon__preview', { light: isLight })}
          style={{ '--logo-mark': color } as CSSProperties}
        >
          <ZeroIcon />
        </span>
        <input
          id="programIconColor"
          type="color"
          value={color}
          onChange={(event) => setColor(event.target.value)}
        />
        <Button
          variant="secondary"
          disabled={color === defaultIconColor}
          onClick={() => setColor(defaultIconColor)}
        >
          {t('setting.program-icon.reset')}
        </Button>
      </SettingRow>
      <LightIcon />
      {isWindows && firstIcon.current && icon !== firstIcon.current && (
        <Alert variant="warning">{t('setting.program-icon.restart')}</Alert>
      )}
    </>
  )
}

export const LaunchDelay = () => {
  const { t } = useTranslation()
  const { isDefault } = useContext(SettingsContext)
  const [delay, setDelay] = useSetting('launchDelay', isDefault ? 0 : -1)

  return (
    <SelectField
      htmlId="launchDelay"
      label={t('setting.launch-delay.label')}
      description={t('setting.launch-delay.description')}
      onChange={({ target }) => setDelay(Number(target.value))}
      value={delay.toString()}
      extraClass="smaller"
    >
      {!isDefault && (
        <option value={-1}>{t('setting.launch-delay.general')}</option>
      )}
      {[0, 1, 2, 3, 4, 5, 10, 15, 20, 30].map((seconds) => (
        <option key={seconds} value={seconds}>
          {seconds}
        </option>
      ))}
    </SelectField>
  )
}

export const FreeGameNotifications = () => {
  const { t } = useTranslation()
  const [stores, setStores] = useSetting('freeGameNotifications', [])

  return (
    <div className="Field" id="freeGameNotifications">
      <span>{t('setting.free-games.title')}</span>
      <FilterOptionList>
        {FREE_GAME_STORES.map((store) => (
          <FilterOption
            key={store}
            label={FREE_GAME_STORE_NAMES[store]}
            checked={stores.includes(store)}
            onChange={() =>
              setStores(
                stores.includes(store)
                  ? stores.filter((name) => name !== store)
                  : [...stores, store]
              )
            }
          />
        ))}
      </FilterOptionList>
    </div>
  )
}

export const MaxWorkers = () => {
  const { t } = useTranslation()
  const [maxWorkers, setMaxWorkers] = useSetting('maxWorkers', 0)
  const [maxCpus, setMaxCpus] = useState(maxWorkers)

  useEffect(() => {
    void window.api.getMaxCpus().then(setMaxCpus)
  }, [])

  return (
    <SelectField
      htmlId="max_workers"
      label={t('setting.maxworkers')}
      description={t('setting.maxworkers-description')}
      onChange={(event) => setMaxWorkers(Number(event.target.value))}
      value={maxWorkers.toString()}
      extraClass="smaller"
    >
      {Array.from(Array(maxCpus).keys()).map((n) => (
        <option key={n + 1} value={n + 1}>
          {n + 1}
        </option>
      ))}
      <option key={0} value={0}>
        Max
      </option>
    </SelectField>
  )
}

export const DownloadUnits = () => {
  const { t } = useTranslation()
  const [units, setUnitsSetting] = useSetting('downloadUnits', 'mib')
  const setUnits = useDisplayUnits((state) => state.setUnits)

  useEffect(() => {
    setUnits(units)
  }, [units, setUnits])

  return (
    <SelectField
      htmlId="units_selector"
      label={t('setting.units')}
      description={t('setting.units-description')}
      info={t('setting.units-info', { mib: MEBIBYTES, mb: MEGABYTES })}
      value={units}
      extraClass="downloadUnitsSelect"
      onChange={(event) => setUnitsSetting(event.target.value as DisplayUnits)}
    >
      <option value="mib">
        {t('setting.units-option-mib', { unit: MEBIBYTES })}
      </option>
      <option value="mb">
        {t('setting.units-option-mb', { unit: MEGABYTES })}
      </option>
    </SelectField>
  )
}

/**
 * Aurelia setting: download a Steam game's other version when it is picked,
 * or only on the next launch.
 */
export const SteamPlatformSwitchInstall = () => {
  const { t } = useTranslation()
  const [mode, setMode] = useState<'play' | 'switch'>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void window.api.getSteamPlatformSwitchInstall().then(setMode)
  }, [])

  // Not on Linux, or unreadable
  if (!mode) {
    return <></>
  }

  const toggle = async () => {
    // One call at a time
    if (busy) return
    const next = mode === 'switch' ? 'play' : 'switch'
    setBusy(true)
    setMode(next)
    try {
      setMode(await window.api.setSteamPlatformSwitchInstall(next))
    } catch {
      setMode(mode)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToggleSwitch
      description={t('setting.steamPlatformSwitchInstall-description')}
      htmlId="steamPlatformSwitchInstall"
      value={mode === 'switch'}
      disabled={busy}
      handleChange={() => void toggle()}
      title={t('setting.steamPlatformSwitchInstall')}
    />
  )
}

export const CustomCSS = () => {
  const { t } = useTranslation()
  const [customCSS, setCustomCSS] = useSetting('customCSS', '')

  const handleCustomCSS = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setCustomCSS(event.currentTarget.value)
    window.setCustomCSS(event.currentTarget.value)
  }

  return (
    <div className="customCSSField">
      <label className="customCSSLabel" htmlFor="customCSSArea">
        {t('settings.custom_css.title')}
      </label>
      <textarea
        id="customCSSArea"
        defaultValue={customCSS}
        className="customCSSArea"
        onChange={handleCustomCSS}
        rows={5}
      />
      <Alert variant="warning">{t('setting.custom_css.warning')}</Alert>
    </div>
  )
}

export const ExperimentalFeatures = () => {
  const FEATURES: (keyof IExperimentalFeatures)[] = [
    'enableHelp',
    'cometSupport'
  ]

  if (window.platform === 'darwin' || window.isFlatpak) {
    FEATURES.push('steamExperimentalSupport')
  }

  const { t } = useTranslation()
  const [experimentalFeatures, setExperimentalFeatures] = useSetting(
    'experimentalFeatures',
    {
      enableHelp: false,
      cometSupport: true
    }
  )
  const { handleExperimentalFeatures } = useContext(ContextProvider)

  const toggleFeature = (feature: keyof IExperimentalFeatures) => {
    const newFeatures = {
      ...experimentalFeatures,
      [feature]: !experimentalFeatures[feature]
    }
    setExperimentalFeatures(newFeatures) // update settings
    handleExperimentalFeatures(newFeatures) // update global state
  }

  /*
    Translations:
    t('setting.experimental_features.enableHelp')
    t('setting.experimental_features.cometSupport')
    t('setting.experimental_features.steamExperimentalSupport')
  */

  const descriptions: Partial<Record<keyof IExperimentalFeatures, string>> = {
    enableHelp: t('setting.experimental_features_description.enableHelp'),
    cometSupport: t('setting.experimental_features_description.cometSupport'),
    steamExperimentalSupport: t(
      'setting.experimental_features_description.steamExperimentalSupport'
    )
  }

  return (
    <>
      {FEATURES.map((feature) => {
        return (
          <div key={feature}>
            <ToggleSwitch
              htmlId={feature}
              value={experimentalFeatures[feature]}
              handleChange={() => toggleFeature(feature)}
              title={t(`setting.experimental_features.${feature}`, feature)}
              description={descriptions[feature]}
            />
          </div>
        )
      })}
    </>
  )
}

export const ClearCache = () => {
  const { refreshLibrary } = useContext(ContextProvider)
  const { t } = useTranslation()

  async function clearAppCache() {
    window.localStorage.removeItem('updates')
    window.api.clearCache(true)
    return refreshLibrary({ runInBackground: true })
  }

  async function clearImagesCacheOnly() {
    await window.api.clearImagesCache()
    refreshLibrary({ runInBackground: true })
  }

  const details = (
    <>
      {t('settings.advanced.clearCache.help1')}
      <ul>
        <li>{t('settings.advanced.clearCache.help2')}</li>
        <li>{t('settings.advanced.clearCache.help3')}</li>
        <li>{t('settings.advanced.clearCache.help4')}</li>
        <li>{t('settings.advanced.clearCache.help5')}</li>
      </ul>
      {t('settings.advanced.clearCache.help6')}
      <ul>
        <li>{t('settings.advanced.clearCache.help7')}</li>
        <li>{t('settings.advanced.clearCache.help8')}</li>
        <li>{t('settings.advanced.clearCache.help9')}</li>
        <li>{t('settings.advanced.clearCache.help10')}</li>
      </ul>
    </>
  )

  return (
    <>
      <SettingRow
        label={t('settings.advanced.title.clearCache')}
        labelAfter={
          <InfoTooltip
            content={details}
            label={t('settings.advanced.title.clearCache')}
          />
        }
        description={t('settings.advanced.clearCache.description')}
      >
        <Button
          variant="dangerSubtle"
          icon={<Icon glyph={Brush} size="md" />}
          onClick={clearAppCache}
        >
          {t('settings.clear-cache')}
        </Button>
      </SettingRow>
      <SettingRow
        label={t('settings.advanced.title.clearImagesCache')}
        description={t('settings.advanced.clearImagesCache.description')}
      >
        <Button
          variant="dangerSubtle"
          icon={<Icon glyph={Brush} size="md" />}
          onClick={clearImagesCacheOnly}
        >
          {t('settings.clear-images-cache')}
        </Button>
      </SettingRow>
    </>
  )
}

export const RefreshGames = () => {
  const { refreshing, refreshLibrary, showDialogModal } =
    useContext(ContextProvider)
  const { t } = useTranslation()
  const title = t('settings.advanced.title.refreshGames')

  const askFirst = () =>
    showDialogModal({
      title,
      message: t('settings.advanced.refreshGames.confirm'),
      buttons: [
        {
          text: t('box.yes'),
          onClick: async () => refreshLibrary({ runInBackground: true })
        },
        { text: t('box.no') }
      ]
    })

  return (
    <SettingRow
      label={title}
      description={t('settings.advanced.refreshGames.description')}
    >
      <Button
        variant="ghost"
        icon={<Icon glyph={RefreshCw} size="md" />}
        disabled={refreshing}
        onClick={askFirst}
      >
        {title}
      </Button>
    </SettingRow>
  )
}

export const ResetApp = () => {
  const { showResetDialog } = useContext(ContextProvider)
  const { t } = useTranslation()

  return (
    <SettingRow
      label={t('settings.advanced.title.resetApp')}
      labelAfter={
        <InfoTooltip
          content={t('settings.advanced.resetApp.help')}
          label={t('settings.advanced.title.resetApp')}
        />
      }
      description={t('settings.advanced.resetApp.description')}
    >
      <Button
        variant="dangerSubtle"
        icon={<Icon glyph={Trash2} size="md" />}
        onClick={showResetDialog}
      >
        {t('settings.reset-app')}
      </Button>
    </SettingRow>
  )
}

export function SteamGridDbApiKey() {
  const { t } = useTranslation()
  const [value, setValue] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const url = 'www.steamgriddb.com/profile/preferences/api'
  useEffect(() => {
    void window.api.steamgriddb.hasApiKey().then(setHasKey)
  }, [])

  const onChange = (newValue: string) => {
    setValue(newValue)
    void window.api.steamgriddb.setApiKey(newValue).then(() => {
      setHasKey(!!newValue)
    })
  }

  const placeholder = hasKey
    ? t('settings.steamgriddb.apikey.placeholder_saved')
    : t('settings.steamgriddb.apikey.placeholder')

  return (
    <TextInputField
      label={t('settings.steamgriddb.apikey.title')}
      placeholder={placeholder}
      onChange={onChange}
      value={value}
      htmlId="steamgriddb-api-key"
      type="password"
      info={t('settings.steamgriddb.help.description', { url })}
    />
  )
}
