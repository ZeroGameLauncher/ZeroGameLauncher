import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { formatSize } from 'common/format'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'
import {
  FolderOpen,
  HardDrive,
  MonitorPlay,
  Package,
  Tag as TagGlyph,
  Wifi,
  Wine
} from 'lucide-react'
import { GameInfo } from 'common/types'
import { DetailList } from 'frontend/components/UI'
import { getPlatformLabel } from 'frontend/components/UI/basics'
import type { DetailItem } from 'frontend/components/UI/layout'
import GameContext from '../../GameContext'
import { steamCompatdataPrefix } from 'common/steamPrefix'
import { useCloudSaveDetail } from './CloudSavesSync'

interface Props {
  gameInfo: GameInfo
}

const InstalledInfo = ({ gameInfo }: Props) => {
  const { t } = useTranslation('gamepage')
  const { t: t2 } = useTranslation()
  const { gameSettings, runner, is } = useContext(GameContext)
  const units = useDisplayUnits((state) => state.units)
  const cloudSave = useCloudSaveDetail(gameInfo)

  if (!gameInfo.is_installed || !gameSettings) {
    return null
  }

  const { canRunOffline, install, folder_name, thirdPartyManagedApp } = gameInfo
  const platform: DetailItem = {
    glyph: MonitorPlay,
    label: t('info.installedPlatform'),
    value: install.platform && getPlatformLabel(install.platform)
  }
  if (install.platform === 'Browser') {
    return (
      <div className="installationInfo">
        <DetailList items={[platform]} columns={2} />
      </div>
    )
  }

  const { install_path, install_size_bytes, install_size, version } =
    runner === 'sideload' ? ({} as GameInfo['install']) : install
  const size =
    install_size_bytes !== undefined
      ? formatSize(install_size_bytes, units)
      : install_size

  const folder = (label: string, path: string | undefined): DetailItem[] =>
    path
      ? [
          {
            glyph: FolderOpen,
            label,
            value: <span className="truncatedPath">{path}</span>,
            title: t('info.clickToOpen'),
            onClick: () => window.api.openFolder(path)
          }
        ]
      : []

  const wineItems = (): DetailItem[] => {
    const { wineVersion, wineCrossoverBottle } = gameSettings
    let wineName = wineVersion.name
      .replace('Wine - ', '')
      .replace('Proton - ', '')
    if (wineName.includes('Default')) {
      wineName = wineName.split('-')[0]
    }
    return [
      { glyph: Wine, label: 'Wine', value: wineName },
      ...(wineVersion.type === 'crossover'
        ? [
            {
              glyph: Wine,
              label: t2('setting.winecrossoverbottle'),
              value: wineCrossoverBottle
            }
          ]
        : folder(
            t2('setting.wineprefix'),
            // Steam: custom folder, else compatdata
            runner === 'steam'
              ? gameSettings.steamPrefix ||
                  steamCompatdataPrefix(install_path, gameInfo.app_name)
              : gameSettings.winePrefix
          ))
    ]
  }

  const items: (DetailItem | false | '' | null | undefined)[] = [
    !thirdPartyManagedApp &&
      size && { glyph: HardDrive, label: t('info.size'), value: size },
    platform,
    !thirdPartyManagedApp &&
      version && { glyph: TagGlyph, label: t('info.version'), value: version },
    {
      glyph: Wifi,
      label: t('info.canRunOffline'),
      value: t(canRunOffline ? 'box.no' : 'box.yes')
    },
    ...(thirdPartyManagedApp
      ? [
          {
            glyph: Package,
            label: t('info.third-party-app'),
            value: gameInfo.isEAManaged ? 'EA app' : thirdPartyManagedApp
          }
        ]
      : folder(t('info.path'), install_path || folder_name)),
    ...(is.win || is.native ? [] : wineItems()),
    cloudSave.item
  ]

  return (
    <div className="installationInfo">
      <DetailList
        items={items.filter((item): item is DetailItem => !!item)}
        columns={2}
      />
      {cloudSave.menu}
    </div>
  )
}

export default InstalledInfo
