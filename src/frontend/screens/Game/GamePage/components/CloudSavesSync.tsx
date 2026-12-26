import { ReactNode, useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import GameContext from '../../GameContext'
import { Cloud, CloudOff } from 'lucide-react'
import { GameInfo, SyncType } from 'common/types'
import { GOGCloudSavesLocation } from 'common/types/gog'
import { InfoTooltip, MenuItem } from 'frontend/components/UI/basics'
import { Menu } from 'frontend/components/UI/Menu'
import type { DetailItem } from 'frontend/components/UI/layout'
import { useSetting } from 'frontend/hooks'
import { syncSaves } from 'frontend/helpers'
import { Divider, ToggleSwitch } from 'frontend/components/UI'
import ContextProvider from 'frontend/state/ContextProvider'

interface CloudSaveDetail {
  item: DetailItem | null
  menu: ReactNode
}

export const useCloudSaveDetail = (gameInfo: GameInfo): CloudSaveDetail => {
  const { t } = useTranslation('gamepage')
  const { t: tCommon } = useTranslation()
  const { gameSettings, is } = useContext(GameContext)
  const { showDialogModal } = useContext(ContextProvider)

  const [autoSyncSaves, setAutoSyncSaves] = useSetting('autoSyncSaves', false)
  const [savesPath] = useSetting('savesPath', '')
  const [gogSaves] = useSetting('gogSaves', [])

  const [position, setPosition] = useState<{ top: number; left: number }>()
  const [isSyncing, setIsSyncing] = useState(false)

  const unavailable =
    !gameSettings ||
    !gameInfo.is_installed ||
    gameInfo.runner === 'sideload' ||
    !gameInfo.cloud_save_enabled

  const handleOpen = (event: React.MouseEvent<HTMLElement>) => {
    const { bottom, left } = event.currentTarget.getBoundingClientRect()
    setPosition({ top: bottom, left })
  }

  const handleClose = () => {
    setPosition(undefined)
  }

  const executeSync = async (syncType: SyncType) => {
    setIsSyncing(true)
    try {
      await runSync(syncType)
    } catch (error) {
      window.api.logError(
        `Cloud save sync failed for ${gameInfo.app_name}: ${error}`
      )
    } finally {
      setIsSyncing(false)
      handleClose()
    }
  }

  const handleSync = async (syncType: SyncType) => {
    if (syncType !== '--force-download' && syncType !== '--force-upload') {
      await executeSync(syncType)
      return
    }
    handleClose()
    showDialogModal({
      title: t('box.warning.title'),
      message:
        syncType === '--force-upload'
          ? t('box.sync.force_upload_warning')
          : t('box.sync.force_download_warning'),
      buttons: [
        { text: t('box.yes'), onClick: () => executeSync(syncType) },
        { text: t('box.no') }
      ]
    })
  }

  const runSync = async (syncType: SyncType) => {
    const { app_name, runner } = gameInfo
    if (runner === 'gog') {
      const locations = gogSaves.length
        ? gogSaves
        : ((await window.api.getDefaultSavePath(
            app_name,
            'gog',
            []
          )) as GOGCloudSavesLocation[])
      const { state, output } = await window.api.syncGOGSaves(
        locations,
        app_name,
        syncType
      )
      if (state !== 'ok') window.api.logError(output)
      return
    }
    const path =
      savesPath ||
      ((await window.api.getDefaultSavePath(
        app_name,
        'legendary',
        []
      )) as string)
    await syncSaves(path, app_name, runner, syncType)
  }

  const handleOpenFolder = () => {
    if (gameInfo.runner === 'gog') {
      gogSaves.forEach((save) => {
        window.api.openFolder(save.location)
      })
    } else {
      window.api.openFolder(savesPath)
    }
    handleClose()
  }

  const syncCommands: { name: string; value: SyncType }[] = [
    { name: tCommon('setting.manualsync.download'), value: '--skip-upload' },
    { name: tCommon('setting.manualsync.upload'), value: '--skip-download' },
    {
      name: tCommon('setting.manualsync.forcedownload'),
      value: '--force-download'
    },
    { name: tCommon('setting.manualsync.forceupload'), value: '--force-upload' }
  ]

  const disableItem =
    (gameInfo.runner === 'legendary' && savesPath === '') ||
    (gameInfo.runner === 'gog' && !gogSaves.some((save) => save.location))

  const statusLabel = isSyncing
    ? `${tCommon('setting.manualsync.syncing')}... ${tCommon('please-wait')}`
    : autoSyncSaves
      ? t('enabled')
      : t('disabled')

  const supportedItem: DetailItem = {
    glyph: Cloud,
    label: t('info.syncsaves'),
    value: (
      <button
        type="button"
        className="cloudSaves__trigger"
        onClick={handleOpen}
        aria-haspopup="menu"
        aria-expanded={!!position}
      >
        {statusLabel}
      </button>
    )
  }

  const unsupportedItem: DetailItem = {
    glyph: CloudOff,
    label: t('info.syncsaves'),
    value: (
      <span className="cloudSaves__unsupported">
        {t('cloud_save_unsupported')}
        <InfoTooltip content={t('help.cloud_save_unsupported')} />
      </span>
    )
  }

  if (unavailable) {
    return { item: null, menu: null }
  }

  return {
    item: is.linuxNative ? unsupportedItem : supportedItem,
    menu: !is.linuxNative && position && (
      <Menu position={position} onClose={handleClose}>
        {syncCommands.map((command) => (
          <MenuItem
            key={command.value}
            onClick={() => handleSync(command.value)}
            disabled={disableItem || isSyncing}
          >
            {command.name}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={handleOpenFolder} disabled={disableItem}>
          {t('open-saves-folder')}
        </MenuItem>
        <ToggleSwitch
          title={tCommon('setting.autosync')}
          htmlId="autosync"
          value={autoSyncSaves}
          handleChange={() => setAutoSyncSaves(!autoSyncSaves)}
          disabled={disableItem || isSyncing}
        />
      </Menu>
    )
  }
}
