import React from 'react'
import { ToggleSwitch } from 'frontend/components/UI/fields'
import { SettingsCard } from 'frontend/components/UI/layout'
import { useTranslation } from 'react-i18next'
import type { DLCInfo } from 'common/types'
import { DlcMasterState, getDlcMasterState, toggleAllDlcs } from './installTabs'

interface Props {
  DLCList: DLCInfo[]
  dlcsToInstall: string[]
  setDlcsToInstall: (dlcs: string[]) => void
  // Size text per DLC
  dlcSizes?: Record<string, string>
}

export const DLCDownloadListing: React.FC<Props> = ({
  DLCList,
  setDlcsToInstall,
  dlcsToInstall,
  dlcSizes
}) => {
  const { t } = useTranslation()

  if (!DLCList) {
    return null
  }

  const allIds = DLCList.map(({ app_name }) => app_name)
  const masterState: DlcMasterState = getDlcMasterState(dlcsToInstall, allIds)

  const handleAllDlcs = () =>
    setDlcsToInstall(toggleAllDlcs(masterState, allIds))

  const handleDlcToggle = (appName: string) =>
    setDlcsToInstall(
      dlcsToInstall.includes(appName)
        ? dlcsToInstall.filter((name) => name !== appName)
        : [...dlcsToInstall, appName]
    )

  return (
    <SettingsCard title={t('install.dlc.title')}>
      <div className="InstallModal__dlcMaster">
        <ToggleSwitch
          htmlId="allDlcsSwitch"
          value={masterState === 'all'}
          indeterminate={masterState === 'partial'}
          handleChange={handleAllDlcs}
          title={t('dlc.installDlcs')}
          description={t('install.dlc.selectAllDescription')}
        />
      </div>
      <div className="InstallModal__dlcsList">
        {DLCList.map(({ title, app_name }) => (
          <ToggleSwitch
            key={app_name}
            htmlId={`dlcSelector-${app_name}`}
            value={dlcsToInstall.includes(app_name)}
            title={title}
            description={dlcSizes?.[app_name]}
            handleChange={() => handleDlcToggle(app_name)}
          />
        ))}
      </div>
    </SettingsCard>
  )
}
