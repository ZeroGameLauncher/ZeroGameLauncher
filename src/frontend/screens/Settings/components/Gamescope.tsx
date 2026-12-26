import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Chip,
  SelectField,
  SettingsCard,
  TextInputField,
  ToggleSwitch,
  UpdateComponent
} from 'frontend/components/UI'
import { useSetting } from 'frontend/hooks'
import type { GameScopeSettings } from 'common/types'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  Gauge,
  MonitorCog,
  SlidersHorizontal,
  TerminalSquare
} from 'lucide-react'

const GAMESCOPE_DOCS_URL = 'https://github.com/ValveSoftware/gamescope#options'

type Resolution = [label: string, width: number, height: number]

const GAME_RESOLUTIONS: Resolution[] = [
  ['480p', 854, 480],
  ['720p', 1280, 720],
  ['1080p', 1920, 1080],
  ['1440p', 2560, 1440],
  ['4K', 3840, 2160]
]

const UPSCALE_RESOLUTIONS: Resolution[] = [
  ...GAME_RESOLUTIONS.slice(2),
  ['8K', 7680, 4320]
]

const Gamescope = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const isLinux = platform === 'linux'
  const [gamescope, setGamescope] = useSetting('gamescope', {
    enableUpscaling: false,
    enableLimiter: false,
    enableForceGrabCursor: false,
    enableHDR: false,
    enableAdaptiveSync: false,
    windowType: 'fullscreen',
    gameWidth: '',
    gameHeight: '',
    upscaleHeight: '',
    upscaleWidth: '',
    upscaleMethod: 'fsr',
    fpsLimiter: '',
    fpsLimiterNoFocus: '',
    additionalOptions: ''
  })
  const [fetching, setFetching] = useState(true)
  const [isInstalled, setIsInstalled] = useState(false)
  const [monitor, setMonitor] = useState<{ width: number; height: number }>()
  const [additionalOptions, setAdditionalOptions] = useState(
    gamescope.additionalOptions ?? ''
  )

  const update = (changes: Partial<GameScopeSettings>) =>
    setGamescope({ ...gamescope, ...changes })

  useEffect(() => {
    if (!isLinux) return
    void window.api
      .hasExecutable('gamescope')
      .catch(() => false)
      .then((installed) => {
        setIsInstalled(installed)
        setFetching(false)
      })
  }, [])

  // Keeps the current values when the detection fails
  const detectResolution = async (changes: Partial<GameScopeSettings> = {}) => {
    const display = await window.api.getPrimaryDisplay().catch(() => undefined)
    if (!display?.width || !display.height) return
    setMonitor(display)
    update({
      ...changes,
      upscaleWidth: String(display.width),
      upscaleHeight: String(display.height)
    })
  }

  const toggleUpscaling = () => {
    const enableUpscaling = !gamescope.enableUpscaling
    update({ enableUpscaling })
    if (
      enableUpscaling &&
      !gamescope.upscaleWidth &&
      !gamescope.upscaleHeight
    ) {
      void detectResolution({ enableUpscaling })
    }
  }

  // The props shared by all switches, and by all fields for whole numbers
  const flag = (
    key:
      | 'enableUpscaling'
      | 'enableLimiter'
      | 'enableForceGrabCursor'
      | 'enableHDR'
      | 'enableAdaptiveSync'
  ) => ({
    value: gamescope[key] || false,
    handleChange: () => update({ [key]: !gamescope[key] })
  })
  const number = (
    key:
      | 'gameWidth'
      | 'gameHeight'
      | 'upscaleWidth'
      | 'upscaleHeight'
      | 'fpsLimiter'
      | 'fpsLimiterNoFocus',
    maxLength = 4
  ) => ({
    htmlId: key,
    placeholder: '',
    maxLength,
    value: gamescope[key],
    onChange: (value: string) => {
      if (/^\d*$/.test(value)) update({ [key]: value })
    }
  })

  const resolutionChips = (
    resolutions: Resolution[],
    widthKey: 'gameWidth' | 'upscaleWidth',
    heightKey: 'gameHeight' | 'upscaleHeight'
  ) =>
    resolutions.map(([label, width, height]) => (
      <Chip
        key={label}
        active={
          gamescope[widthKey] === String(width) &&
          gamescope[heightKey] === String(height)
        }
        onClick={() =>
          update({ [widthKey]: String(width), [heightKey]: String(height) })
        }
      >
        {label}
      </Chip>
    ))

  if (!isLinux) return <></>

  if (fetching) {
    return <UpdateComponent message={t('settings.gamescope.searchMsg')} />
  }

  if (!isInstalled) {
    return <Alert variant="error">{t('setting.gamescope.missingMsg')}</Alert>
  }

  const upscaleMethods = [
    { name: 'AMD FidelityFX™ Super Resolution 1.0 (FSR)', value: 'fsr' },
    {
      name: t('options.gamescope.nis'),
      value: 'nis'
    },
    {
      name: t('options.gamescope.interger'),
      value: 'integer'
    },
    { name: t('options.gamescope.stretch'), value: 'stretch' }
  ]

  const windowTypes = [
    {
      name: t('options.gamescope.fullscreen'),
      value: 'fullscreen'
    },
    {
      name: t('options.gamescope.borderless'),
      value: 'borderless'
    },
    {
      name: t('options.gamescope.windowed'),
      value: 'windowed'
    }
  ]

  return (
    <div className="gamescopeSettings">
      <SettingsCard
        glyph={MonitorCog}
        title={t('settings.section.gamescopeUpscaling')}
      >
        <ToggleSwitch
          htmlId="gamescopeUpscaleToggle"
          {...flag('enableUpscaling')}
          handleChange={toggleUpscaling}
          title={t('setting.gamescope.enableUpscaling')}
          description={t('setting.gamescope.enableUpscaling-description')}
        />
        {gamescope.enableUpscaling && (
          <>
            <SelectField
              label={t('options.gamescope.upscaleMethod')}
              htmlId="upscaleMethod"
              info={t('help.gamescope.upscaleMethod')}
              onChange={(event) =>
                update({ upscaleMethod: event.target.value })
              }
              value={gamescope.upscaleMethod}
            >
              {upscaleMethods.map((el) => (
                <option value={el.value} key={el.value}>
                  {el.name}
                </option>
              ))}
            </SelectField>
            <div className="rowWithAction">
              <div className="row">
                <TextInputField
                  {...number('gameWidth')}
                  label={t('options.gamescope.gameWidth')}
                  info={t('help.gamescope.gameWidth')}
                />
                <TextInputField
                  {...number('gameHeight')}
                  label={t('options.gamescope.gameHeight')}
                  info={t('help.gamescope.gameHeight')}
                />
              </div>
              <div className="presetChips">
                {resolutionChips(GAME_RESOLUTIONS, 'gameWidth', 'gameHeight')}
              </div>
            </div>
            <div className="rowWithAction">
              <div className="row">
                <TextInputField
                  {...number('upscaleWidth')}
                  label={t('options.gamescope.upscaleWidth')}
                  info={t('help.gamescope.upscaleWidth')}
                />
                <TextInputField
                  {...number('upscaleHeight')}
                  label={t('options.gamescope.upscaleHeight')}
                  info={t('help.gamescope.upscaleHeight')}
                />
              </div>
              <div className="presetChips">
                <Chip
                  active={
                    !!monitor &&
                    gamescope.upscaleWidth === String(monitor.width) &&
                    gamescope.upscaleHeight === String(monitor.height)
                  }
                  title={monitor && `${monitor.width}x${monitor.height}`}
                  onClick={() => void detectResolution()}
                >
                  {t('options.gamescope.monitorResolution')}
                </Chip>
                {resolutionChips(
                  UPSCALE_RESOLUTIONS,
                  'upscaleWidth',
                  'upscaleHeight'
                )}
              </div>
            </div>
            <SelectField
              label={t('options.gamescope.windowType')}
              htmlId="windowType"
              info={t('help.gamescope.windowType')}
              onChange={(event) => update({ windowType: event.target.value })}
              value={gamescope.windowType}
            >
              {windowTypes.map((el) => (
                <option value={el.value} key={el.value}>
                  {el.name}
                </option>
              ))}
            </SelectField>
          </>
        )}
      </SettingsCard>

      <SettingsCard
        glyph={Gauge}
        title={t('settings.section.gamescopeLimiter')}
      >
        <ToggleSwitch
          htmlId="gamescopeLimiterToggle"
          {...flag('enableLimiter')}
          title={t('setting.gamescope.enableLimiter')}
          description={t('setting.gamescope.enableLimiter-description')}
        />
        {gamescope.enableLimiter && (
          <div className="row">
            <TextInputField
              {...number('fpsLimiter', 3)}
              label={t('options.gamescope.fpsLimiter')}
              info={t('help.gamescope.fpsLimiter')}
            />
            <TextInputField
              {...number('fpsLimiterNoFocus', 3)}
              label={t('options.gamescope.fpsLimiterNoFocus')}
              info={t('help.gamescope.fpsLimiterNoFocus')}
            />
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        glyph={SlidersHorizontal}
        title={t('settings.section.gamescopeDisplay')}
      >
        <ToggleSwitch
          htmlId="gamescopeForceGrabCursorToggle"
          {...flag('enableForceGrabCursor')}
          title={t('setting.gamescope.enableForceGrabCursor')}
          info={t('help.gamescope.forceGrabCursor')}
        />
        <ToggleSwitch
          htmlId="gamescopeHDRToggle"
          {...flag('enableHDR')}
          title={t('setting.gamescope.enableHDR')}
          info={t('help.gamescope.hdr')}
        />
        <ToggleSwitch
          htmlId="gamescopeAdaptiveSyncToggle"
          {...flag('enableAdaptiveSync')}
          title={t('setting.gamescope.enableAdaptiveSync')}
          info={t('help.gamescope.adaptiveSync')}
        />
      </SettingsCard>

      <SettingsCard
        glyph={TerminalSquare}
        title={t('settings.section.gamescopeAdditionalOptions')}
      >
        <TextInputField
          label={t('options.gamescope.additionalOptions')}
          htmlId="additionalOptions"
          placeholder=""
          value={additionalOptions}
          info={t('help.gamescope.additionalOptions')}
          onChange={setAdditionalOptions}
          onBlur={(event) =>
            update({ additionalOptions: event.currentTarget.value })
          }
        />
        <Alert variant="warning">
          {t('setting.gamescope.additionalOptionsWarning')}{' '}
          <a
            className="underlined"
            href=""
            onClick={(event) => {
              event.preventDefault()
              void window.api.openExternalUrl(GAMESCOPE_DOCS_URL)
            }}
          >
            {t('setting.gamescope.additionalOptionsDocs')}
          </a>
        </Alert>
      </SettingsCard>
    </div>
  )
}

export default Gamescope
