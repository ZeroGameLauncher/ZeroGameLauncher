import { Wine } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { InfoTooltip, SelectField, PlatformGlyph } from 'frontend/components/UI'
import ContextProvider from 'frontend/state/ContextProvider'
import { WineInstallation } from 'common/types'
import { useSetting } from 'frontend/hooks'
import SettingsContext from '../SettingsContext'
import { defaultWineVersion } from '../util'
import { Link } from 'react-router-dom'
import ProtonLogo from 'frontend/assets/proton_logo.svg?react'
// As images, these two have hundreds of elements each
import codeweaversLogo from 'frontend/assets/codeweavers_icon.svg'
import geLogo from 'frontend/assets/ge-logo.svg'
import CachyOSLogo from 'frontend/assets/cachyos-logo.svg?react'

/** Where installed Wine and Proton versions are looked for */
const WINE_FOLDERS = [
  'tools/wine (Zero)',
  'tools/proton (Zero)',
  '~/.steam/root/compatibilitytools.d',
  '~/.steam/steamapps/common',
  '~/.local/share/lutris/runners/wine',
  '~/.var/app/com.valvesoftware.Steam (Steam Flatpak)',
  '/usr/share/steam'
]

interface ListItemProps {
  version: WineInstallation
}

export function WineVersionListItem({
  version: { name, type }
}: ListItemProps) {
  const icon = () => {
    switch (type) {
      case 'wine':
        return <Wine />
      case 'proton':
        if (name.includes('GE')) return <img src={geLogo} alt="" />
        if (name.includes('CachyOS')) return <CachyOSLogo />
        return <ProtonLogo />
      case 'crossover':
        return <img src={codeweaversLogo} alt="" />
      case 'toolkit':
        return <PlatformGlyph platform="mac" />
    }
  }

  return (
    <span className="wineVersionOption">
      <span className="wineVersionOption__icon">{icon()}</span>
      <span className="wineVersionOption__name">
        {name.replace(/Proton-GE(-Proton)?/, 'GE-Proton')}
      </span>
    </span>
  )
}

export default function WineVersionSelector() {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const isLinux = platform === 'linux'

  const [wineVersion, setWineVersion] = useSetting(
    'wineVersion',
    defaultWineVersion
  )
  // The list is also read again later, when another version may be selected
  const selected = useRef(wineVersion)
  selected.current = wineVersion
  const { isDefault, runner } = useContext(SettingsContext)
  // Aurelia only runs Steam through Proton
  const protonOnly = isLinux && !isDefault && runner === 'steam'
  const [altWine, setAltWine] = useState<WineInstallation[]>()
  const [validWine, setValidWine] = useState(true)
  const [refreshing, setRefreshing] = useState(true)
  const [showHiddenProtonsMessage, setShowHiddenProtonsMessage] =
    useState(false)

  useEffect(() => {
    const getAltWine = async () => {
      setRefreshing(true)
      const wineList = await window.api.getAlternativeWine()

      // System Wine might change names (version strings) with updates. This
      // will then lead to it not being found in the alt wine list, as it
      // is indexed by name. To resolve this, search for the current Wine
      // version by binary path and update it
      const current = selected.current
      const currentWine = wineList.find((wine) => wine.bin === current.bin)
      if (currentWine) {
        setWineVersion(currentWine)
      } else {
        // If the version the user selected for this game isn't in the list
        // anymore but is still valid, add it to the list
        const isValid = await window.api.wine.isValidVersion(current)
        if (isValid) wineList.push(current)
      }

      setAltWine(wineList)
      // Avoids not updating wine config when having one wine install only
      if (wineList.length === 1) {
        setWineVersion(wineList[0])
      }
      setRefreshing(false)
    }
    void getAltWine()
    return window.api.handleWineVersionsUpdated(getAltWine)
  }, [])

  useEffect(() => {
    void window.api.requestAppSettings().then(({ showValveProton }) => {
      setShowHiddenProtonsMessage(!showValveProton)
    })
  }, [])

  useEffect(() => {
    void window.api.pathExists(wineVersion.bin).then(setValidWine)
  }, [wineVersion])

  if (!altWine) {
    return <></>
  }

  return (
    <SelectField
      label={
        isLinux ? t('setting.wineversion') : t('setting.crossover-version')
      }
      htmlId="setWineVersion"
      onChange={(event) =>
        setWineVersion(altWine.find(({ name }) => name === event.target.value)!)
      }
      value={wineVersion.name}
      afterSelect={
        <>
          {!refreshing && !altWine.length && (
            <Link to="/wine-manager" className="smallInputInfo danger">
              {t('infobox.wine-path-none-found')}
            </Link>
          )}
          {!!altWine.length && !validWine && (
            <span className="smallInputInfo danger">
              {t('infobox.wine-path-invalid')}
            </span>
          )}
          {isLinux && showHiddenProtonsMessage && (
            <span className="smallInputInfo">
              <InfoTooltip
                content={t('setting.show_valve_proton.wine_selector_warning')}
                label={t('setting.show_valve_proton.info_label')}
              />{' '}
              {t('setting.show_valve_proton.info_label')}
            </span>
          )}
          {isLinux && (
            <span className="smallInputInfo">
              <InfoTooltip
                content={wineVersion.bin}
                label={t('infobox.wine-path')}
              />{' '}
              {t('infobox.wine-path')}
            </span>
          )}
          {isLinux && (
            <span className="smallInputInfo">
              <InfoTooltip
                label={t('infobox.help')}
                content={
                  <>
                    <span>{t('help.wine.part1')}</span>
                    <ul>
                      {WINE_FOLDERS.map((folder) => (
                        <li key={folder}>
                          <i>{folder}</i>
                        </li>
                      ))}
                    </ul>
                    <span>{t('help.wine.part2')}</span>
                  </>
                }
              />{' '}
              {t('infobox.help')}
            </span>
          )}
        </>
      }
    >
      {altWine.map((version, i) => (
        <option
          key={i}
          value={version.name}
          disabled={protonOnly && version.type !== 'proton'}
        >
          <WineVersionListItem version={version} />
        </option>
      ))}
    </SelectField>
  )
}
