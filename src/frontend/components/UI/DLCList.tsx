import { Download, LoaderCircle, Trash2, X } from 'lucide-react'
import React, { useContext, useEffect, useState } from 'react'
import { DLCInfo } from 'common/types/legendary'
import { useTranslation } from 'react-i18next'
import { getGameInfo, getInstallInfo, size } from 'frontend/helpers'
import { install } from 'frontend/helpers/library'
import { GameInfo, Runner } from 'common/types'
import UninstallModal from 'frontend/components/UI/UninstallModal'
import ContextProvider from 'frontend/state/ContextProvider'
import { useProgress } from 'frontend/state/InstallProgress'
import { SvgButton } from './basics'

type DLCProps = {
  dlc: DLCInfo
  runner: Runner
  mainAppInfo: GameInfo
  onClose: () => void
}

const DLC = ({ dlc, runner, mainAppInfo, onClose }: DLCProps) => {
  const { title, app_name } = dlc
  const { libraryStatus, showDialogModal } = useContext(ContextProvider)
  const { t } = useTranslation('gamepage')
  const [showUninstallModal, setShowUninstallModal] = useState(false)
  const [dlcInfo, setDlcInfo] = useState<GameInfo | null>(null)
  const [dlcSize, setDlcSize] = useState<number>(0)
  const [refreshing, setRefreshing] = useState(true)
  const progress = useProgress(dlc.app_name, runner)

  const isInstalled = dlcInfo?.is_installed

  useEffect(() => {
    void getGameInfo(app_name, runner).then((info) => {
      if (info) setDlcInfo(info)
    })
  }, [dlc, runner])

  useEffect(() => {
    const { platform } = mainAppInfo.install
    const loadSize = async () => {
      setRefreshing(true)
      try {
        const info =
          platform && (await getInstallInfo(app_name, runner, platform))
        setDlcSize((info && info.manifest?.download_size) || 0)
      } finally {
        setRefreshing(false)
      }
    }
    void loadSize()
  }, [dlc, runner])

  const currentApp = libraryStatus.find((app) => app.appName === app_name)
  const isInstalling = currentApp?.status === 'installing'
  const label = isInstalling
    ? t('button.cancel')
    : isInstalled
      ? t('button.uninstall')
      : t('button.install')

  function mainAction() {
    if (isInstalled) return setShowUninstallModal(true)

    const { platform, install_path } = mainAppInfo.install
    if (!dlcInfo || !platform || !install_path) return
    onClose()
    void install({
      isInstalling,
      progress,
      showDialogModal,
      t,
      installPath: install_path,
      gameInfo: dlcInfo,
      platformToInstall: platform
    })
  }

  return (
    <>
      {showUninstallModal && (
        <UninstallModal
          appName={app_name}
          runner={runner}
          onClose={() => setShowUninstallModal(false)}
          isDlc
        />
      )}
      <div className="dlcItem">
        <span className="title">{title}</span>
        {refreshing ? '...' : <span className="size">{size(dlcSize)}</span>}
        {(isInstalling || !refreshing) && (
          <SvgButton
            className="action"
            onClick={mainAction}
            title={`${label} (${title})`}
          >
            {isInstalling ? (
              <X color="var(--status-warning)" />
            ) : isInstalled ? (
              <Trash2 color="var(--status-danger)" />
            ) : (
              <Download color="var(--status-info)" />
            )}
          </SvgButton>
        )}
        {refreshing && (
          <span className="action">
            <LoaderCircle className="lucide-spin" />
          </span>
        )}
      </div>
    </>
  )
}

type Props = {
  dlcs: DLCInfo[]
  runner: Runner
  mainAppInfo: GameInfo
  onClose: () => void
}

const DlcList = ({ dlcs, runner, mainAppInfo, onClose }: Props) => {
  const { t } = useTranslation()

  if (!dlcs.length) {
    return (
      <div className="dlcList">
        <div className="noDlcFound">{t('dlc.noDlcFound')}</div>
      </div>
    )
  }

  return (
    <div className="dlcList">
      <div className="dlcHeader">
        <span className="title">{t('dlc.title')}</span>
        <span className="size">{t('dlc.size')}</span>
        <span className="actions">{t('dlc.actions')}</span>
      </div>
      {dlcs.map((dlc) => (
        <DLC
          key={dlc.app_name}
          dlc={dlc}
          runner={runner}
          mainAppInfo={mainAppInfo}
          onClose={onClose}
        />
      ))}
    </div>
  )
}

export default React.memo(DlcList)
