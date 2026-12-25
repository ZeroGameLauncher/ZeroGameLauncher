import { languageLabels } from 'common/languages'
import { configStore } from 'frontend/helpers/electronStores'
import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import { SelectField, PathSelectionBox } from '.'
import { DEFAULT_THEME, defaultThemes } from 'frontend/helpers/themes'
import { useHelp, useSetting } from 'frontend/hooks'

export function LanguageSelector() {
  const { t, i18n } = useTranslation()
  const { language, setLanguage } = useContext(ContextProvider)
  const currentLanguage = language || i18n.language || 'en'

  const handleChangeLanguage = (newLanguage: string) => {
    window.api.changeLanguage(newLanguage)
    window.localStorage.setItem('language', newLanguage)
    configStore.set('language', newLanguage)
    i18n.changeLanguage(newLanguage)
    setLanguage(newLanguage)
  }

  return (
    <SelectField
      htmlId="languageSelector"
      onChange={(event) => handleChangeLanguage(event.target.value)}
      value={currentLanguage}
      label={t('setting.language')}
      extraClass="languageSelector"
    >
      {Object.entries(languageLabels).map(([lang, label]) => (
        <option key={lang} value={lang}>
          {label}
        </option>
      ))}
    </SelectField>
  )
}

export const ThemeSelector = () => {
  const { theme, setTheme } = useContext(ContextProvider)
  const { t } = useTranslation()
  const [themesPath, setThemesPath] = useSetting('customThemesPath', '')
  const [themes, setThemes] = useState(Object.keys(defaultThemes))
  const selectedTheme = themes.includes(theme) ? theme : DEFAULT_THEME
  const themeLabel = (key: string) => defaultThemes[key] || key
  const sortedThemes = [...themes].sort((a, b) =>
    themeLabel(a).localeCompare(themeLabel(b))
  )

  useHelp(
    'customThemesPath',
    t('setting.custom_themes_path'),
    <p>{t('help.content.customThemesPath')}</p>
  )

  useEffect(() => {
    void window.api
      .getCustomThemes()
      .then((custom) => setThemes([...Object.keys(defaultThemes), ...custom]))
  }, [themesPath])

  return (
    <>
      <SelectField
        htmlId="theme_selector"
        label={t('setting.select_theme')}
        onChange={(event) => setTheme(event.target.value)}
        value={selectedTheme}
      >
        {sortedThemes.map((key) => (
          <option key={key} value={key}>
            {themeLabel(key)}
          </option>
        ))}
      </SelectField>

      <PathSelectionBox
        label={t('setting.custom_themes_path')}
        htmlId="custom_themes_path"
        placeholder={t('placeholder.custom_themes_path')}
        path={themesPath}
        onPathChange={setThemesPath}
        pathDialogTitle={t('box.default-install-path')}
        type="directory"
        info={
          <>
            {t('help.custom_themes_path')}{' '}
            <a
              className="link"
              onClick={() =>
                window.api.openExternalUrl(
                  'https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/wiki/Custom-Themes'
                )
              }
            >
              {t('help.custom_themes_wiki')}
            </a>
          </>
        }
      />
    </>
  )
}
