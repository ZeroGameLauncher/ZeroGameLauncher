import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import SettingsContext from '../SettingsContext'
import { useSetting } from 'frontend/hooks'
import {
  PathSelectionBox,
  SelectField,
  TextInputField
} from 'frontend/components/UI'
import {
  isSameLaunchOption,
  useLaunchOptions
} from 'frontend/hooks/launchOptions'
import { launchOptionLabel } from 'frontend/helpers/library'
import { TableInput } from 'frontend/components/UI/TwoColTableInput'
import ContextProvider from 'frontend/state/ContextProvider'

export const AlternativeExe = () => {
  const { t } = useTranslation()
  const { isDefault, runner, gameInfo } = useContext(SettingsContext)

  const [targetExe, setTargetExe] = useSetting('targetExe', '')

  // Aurelia picks Steam's launch entry
  if (isDefault || runner === 'sideload' || runner === 'steam') {
    return <></>
  }

  return (
    <PathSelectionBox
      type="file"
      onPathChange={setTargetExe}
      path={targetExe}
      pathDialogTitle={t('box.select.exe')}
      pathDialogDefaultPath={gameInfo?.install.install_path}
      placeholder={targetExe || t('box.select.exe')}
      label={t('setting.change-target-exe')}
      htmlId="setinstallpath"
    />
  )
}

export const GameProgram = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const { isDefault, gameInfo } = useContext(SettingsContext)
  const [program, setProgram] = useSetting('gameProgram', '')

  if (
    isDefault ||
    platform !== 'win32' ||
    gameInfo?.install.platform === 'Browser'
  ) {
    return <></>
  }

  return (
    <TextInputField
      htmlId="gameProgram"
      label={t('setting.game-program.label')}
      info={t('setting.game-program.info')}
      placeholder="game.exe"
      value={program ?? ''}
      onChange={setProgram}
    />
  )
}

const Script = ({
  setting,
  htmlId,
  label
}: {
  setting: 'beforeLaunchScriptPath' | 'afterLaunchScriptPath'
  htmlId: string
  label: string
}) => {
  const { t } = useTranslation()
  const { gameInfo } = useContext(SettingsContext)
  const [path, setPath] = useSetting(setting, '')
  const select = t('box.select.script')

  return (
    <PathSelectionBox
      type="file"
      onPathChange={setPath}
      path={path}
      pathDialogTitle={select}
      pathDialogDefaultPath={gameInfo?.install.install_path}
      placeholder={select}
      label={label}
      htmlId={htmlId}
    />
  )
}

export function Scripts() {
  const { t } = useTranslation()

  return (
    <>
      <Script
        setting="beforeLaunchScriptPath"
        htmlId="before-launch-script-path"
        label={t('setting.before-launch-script-path')}
      />
      <Script
        setting="afterLaunchScriptPath"
        htmlId="after-launch-script-path"
        label={t('setting.after-launch-script-path')}
      />
    </>
  )
}

export const LaunchOptionSelector = ({
  showTitle = true
}: {
  showTitle?: boolean
}) => {
  const { t } = useTranslation()
  const { t: tGame } = useTranslation('gamepage')
  const { isDefault, appName, gameInfo } = useContext(SettingsContext)

  const [lastUsedLaunchOption, setLastUsedLaunchOption] = useSetting(
    'lastUsedLaunchOption',
    { type: 'basic', name: '', parameters: '' }
  )

  const launchOptions = useLaunchOptions(
    appName,
    gameInfo?.runner,
    gameInfo?.is_installed
  )
  const selectedIndex = launchOptions.findIndex((option) =>
    isSameLaunchOption(option, lastUsedLaunchOption)
  )

  if (isDefault || launchOptions.length <= 1) {
    return null
  }

  return (
    <div className="Field">
      {showTitle && <label>{t('settings.launchOptions')}</label>}
      <SelectField
        htmlId="launch_options_settings"
        onChange={(index) => setLastUsedLaunchOption(launchOptions[index])}
        value={selectedIndex}
        options={[
          ...(selectedIndex === -1 ? [[-1, t('launch.options')] as const] : []),
          ...launchOptions.map(
            (option, index) =>
              [index, launchOptionLabel(option, tGame)] as const
          )
        ]}
      />
    </div>
  )
}

export const LauncherArgs = () => {
  const { t } = useTranslation()
  const { isDefault, runner } = useContext(SettingsContext)
  const [launcherArgs, setLauncherArgs] = useSetting('launcherArgs', '')

  if (isDefault) return <></>

  const getError = () => {
    // Aurelia accepts Steam launch lines
    if (runner === 'steam') return undefined
    if (launcherArgs.includes('%command')) {
      return t('options.gameargs.error.command')
    }
    if (/[A-Z_]+=\S/.test(launcherArgs)) {
      return t('options.gameargs.error.env')
    }
    return undefined
  }
  const error = getError()

  return (
    <TextInputField
      info={
        <span>
          {t('help.other.part4')}
          <strong>{t('help.other.part5')}</strong>
          {t('help.other.part6')}
          <strong>{` -nolauncher `}</strong>
          {t('help.other.part7')}
        </span>
      }
      label={t('options.gameargs.title')}
      htmlId="launcherArgs"
      placeholder={t('options.gameargs.placeholder')}
      value={launcherArgs}
      onChange={setLauncherArgs}
      afterInput={error && <p className="error">{error}</p>}
    />
  )
}

export const PreferedLanguage = () => {
  const { t } = useTranslation()
  const [languageCode, setLanguageCode] = useSetting('language', '')

  const languageInfo = (
    <>
      {t('help.game_language.fallback')}
      <br />
      {t('help.game_language.in_game_config')}
      <br />
      {t('help.game_language.valid_codes')}
    </>
  )

  return (
    <TextInputField
      label={t('setting.prefered_language')}
      htmlId="prefered-language"
      placeholder={t('placeholder.prefered_language')}
      value={languageCode}
      onChange={setLanguageCode}
      info={languageInfo}
    />
  )
}

export const WrappersTable = () => {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const [wrapperOptions, setWrapperOptions] = useSetting('wrapperOptions', [])

  if (platform === 'win32') return <></>

  return (
    <TableInput
      label={t('options.wrapper.title')}
      htmlId={'wrapperOptions'}
      header={{
        key: t('options.wrapper.exe'),
        value: t('options.wrapper.args')
      }}
      rows={wrapperOptions.map(({ exe, args }) => ({ key: exe, value: args }))}
      fullFills={{ key: true, value: false }}
      onChange={(rows) =>
        setWrapperOptions(
          rows.map(({ key, value }) => ({
            exe: key.trim(),
            args: value.trim()
          }))
        )
      }
      inputPlaceHolder={{
        key: t('options.wrapper.placeHolderKey'),
        value: t('options.wrapper.placeHolderValue')
      }}
      warning={
        <span className="warning">{t('options.quote-args-with-spaces')}</span>
      }
      info={t('options.wrapper.arguments_example')}
    />
  )
}
