import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import { LayoutGrid, MousePointerClick, Palette, Type } from 'lucide-react'
import {
  SelectField,
  SettingsCard,
  SliderField,
  ToggleSwitch
} from 'frontend/components/UI'
import { useSetting } from 'frontend/hooks'

const getCssValue = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

export default function AccessibilitySettings() {
  const { t } = useTranslation()
  const {
    zoomPercent,
    setZoomPercent,
    allTilesInColor,
    setAllTilesInColor,
    titlesAlwaysVisible,
    setTitlesAlwaysVisible,
    setPrimaryFontFamily,
    setSecondaryFontFamily,
    disableDialogBackdropClose,
    setDisableDialogBackdropClose,
    disableAnimations,
    setDisableAnimations
  } = useContext(ContextProvider)

  const [fonts, setFonts] = useState<string[]>([])
  const [contentFont, setContentFont] = useState(() =>
    getCssValue('--secondary-font-family')
  )
  const [actionFont, setActionFont] = useState(() =>
    getCssValue('--primary-font-family')
  )
  const [smoothScrollingDisabled, setSmoothScrollingDisabled] = useSetting(
    'disableSmoothScrolling',
    false
  )

  const defaultPrimaryFont = getCssValue('--default-primary-font-family')
  const defaultSecondaryFont = getCssValue('--default-secondary-font-family')

  useEffect(() => {
    void queryLocalFonts()
      .catch(() => [])
      .then((systemFonts) =>
        setFonts([
          ...new Set([
            defaultSecondaryFont,
            defaultPrimaryFont,
            ...systemFonts.map((font) => font.family)
          ])
        ])
      )
  }, [])

  const options = fonts.map(
    (font) => [font, font, { style: { fontFamily: font } }] as const
  )

  return (
    <div className="settingsSections">
      <SettingsCard
        glyph={Palette}
        title={t('accessibility.section.appearance')}
      >
        <SliderField
          htmlId="zoomLevel"
          label={t('accessibility.zoom')}
          value={zoomPercent}
          onChange={setZoomPercent}
          min={60}
          max={200}
          step={10}
          marks={[
            { value: 60, label: '60%' },
            { value: 200, label: '200%' }
          ]}
        />
      </SettingsCard>

      <SettingsCard glyph={Type} title={t('accessibility.fonts')}>
        <SelectField
          htmlId="content-font-family"
          value={contentFont}
          onChange={(font) => {
            setSecondaryFontFamily(font)
            setContentFont(font)
          }}
          label={t('accessibility.content_font_family_default', {
            fontFamily: defaultSecondaryFont.split(',')[0]
          })}
          options={options}
        />

        <SelectField
          htmlId="actions-font-family"
          value={actionFont}
          onChange={(font) => {
            setPrimaryFontFamily(font)
            setActionFont(font)
          }}
          label={t('accessibility.actions_font_family_default', {
            fontFamily: defaultPrimaryFont.split(',')[0]
          })}
          options={options}
        />
      </SettingsCard>

      <SettingsCard
        glyph={LayoutGrid}
        title={t('accessibility.section.library')}
      >
        <ToggleSwitch
          htmlId="setAllTitlesInColor"
          value={allTilesInColor}
          handleChange={() => setAllTilesInColor(!allTilesInColor)}
          title={t('accessibility.all_tiles_in_color')}
        />
        <ToggleSwitch
          htmlId="setTitlesAlwaysVisible"
          value={titlesAlwaysVisible}
          handleChange={() => setTitlesAlwaysVisible(!titlesAlwaysVisible)}
          title={t('accessibility.titles_always_visible')}
        />
      </SettingsCard>

      <SettingsCard
        glyph={MousePointerClick}
        title={t('accessibility.section.motion')}
      >
        <ToggleSwitch
          htmlId="disableAnimations"
          value={disableAnimations}
          handleChange={() => setDisableAnimations(!disableAnimations)}
          title={t('accessibility.disable_animations')}
        />
        <ToggleSwitch
          htmlId="disableSmoothScrolling"
          value={smoothScrollingDisabled}
          handleChange={() =>
            setSmoothScrollingDisabled(!smoothScrollingDisabled)
          }
          title={t('accessibility.disable_smooth_scrolling')}
        />
        <ToggleSwitch
          htmlId="disableDialogBackdropClose"
          value={disableDialogBackdropClose}
          handleChange={() =>
            setDisableDialogBackdropClose(!disableDialogBackdropClose)
          }
          title={t('accessibility.disable_dialog_backdrop_close')}
        />
      </SettingsCard>
    </div>
  )
}
