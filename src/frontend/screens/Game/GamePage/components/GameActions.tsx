import { Settings, EllipsisVertical, Heart, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { GameInfo } from 'common/types'
import { Button, Icon, Tooltip } from 'frontend/components/UI'
import useGlobalState from 'frontend/state/GlobalStateV2'
import { useContext, useRef, useState, useMemo } from 'react'
import { useDismiss } from 'frontend/hooks'
import GameContext from '../../GameContext'
import GameSubMenu from '../../GameSubMenu'
import { Modal, ModalContent, ModalHeader } from 'frontend/components/UI/Modal'
import GameRequirements from '../../GameRequirements'
import { RemoteHtml } from 'frontend/components/UI/RemoteHtml'
import ModifyInstallModal from 'frontend/screens/Game/ModifyInstallModal'
import {
  SIDELOAD_PRESETS,
  getSideloadPreset,
  getSideloadPresetAppName
} from 'common/sideload_presets'
import ContextProvider from 'frontend/state/ContextProvider'
import MainButton from './MainButton'
import { CloudSyncStatus } from 'frontend/components/UI/CloudSyncStatus'
import ScanGamesButton from './ScanGames'

interface SettingsButtonProps {
  gameInfo: GameInfo
}

const SettingsButton = ({ gameInfo }: SettingsButtonProps) => {
  const { t } = useTranslation()
  const { openGameSettingsModal } = useGlobalState.keys('openGameSettingsModal')

  const label = t('game.settings')

  return (
    <Tooltip content={label}>
      <Button
        variant="ghost"
        aria-label={label}
        onClick={() => openGameSettingsModal(gameInfo)}
        icon={<Icon glyph={Settings} size="lg" />}
      />
    </Tooltip>
  )
}

interface DotsMenuProps {
  gameInfo: GameInfo
  handleUpdate: () => void
}

const DotsMenu = ({ gameInfo, handleUpdate }: DotsMenuProps) => {
  const { t } = useTranslation('gamepage')
  const { appName, gameExtraInfo, gameInstallInfo, is } =
    useContext(GameContext)
  const [showRequirements, setShowRequirements] = useState(false)
  const [showChangelog, setShowChangelog] = useState(false)
  const [showModifyInstallModal, setShowModifyInstallModal] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useDismiss(menuRef, showMenu, () => setShowMenu(false))

  const { is_installed, title } = gameInfo

  const hasRequirements = (gameExtraInfo?.reqs || []).length > 0

  return (
    <>
      <div ref={menuRef} className={`game-actions ${showMenu ? 'open' : ''}`}>
        <Tooltip content={t('submenu.options')}>
          <Button
            variant="ghost"
            className="toggle"
            aria-label={t('submenu.options')}
            aria-haspopup="menu"
            aria-expanded={showMenu}
            onClick={() => setShowMenu((open) => !open)}
            icon={<Icon glyph={EllipsisVertical} size="lg" />}
          />
        </Tooltip>

        <div onClick={() => setShowMenu(false)}>
          <GameSubMenu
            appName={appName}
            isInstalled={is_installed}
            title={title}
            storeUrl={
              gameExtraInfo?.storeUrl ||
              ('store_url' in gameInfo && gameInfo.store_url !== undefined
                ? gameInfo.store_url
                : '')
            }
            changelog={gameExtraInfo?.changelog}
            runner={gameInfo.runner}
            handleUpdate={handleUpdate}
            handleChangeLog={() => setShowChangelog(true)}
            disableUpdate={is.installing || is.updating}
            onShowRequirements={
              hasRequirements ? () => setShowRequirements(true) : undefined
            }
            onShowModifyInstall={() => setShowModifyInstallModal(true)}
            gameInfo={gameInfo}
          />
        </div>
      </div>

      {showRequirements && (
        <Modal showCloseButton onClose={() => setShowRequirements(false)}>
          <ModalHeader>{t('game.requirements')}</ModalHeader>
          <ModalContent>
            <GameRequirements reqs={gameExtraInfo?.reqs} />
          </ModalContent>
        </Modal>
      )}

      {showModifyInstallModal && (
        <ModifyInstallModal
          gameInfo={gameInfo}
          gameInstallInfo={gameInstallInfo}
          onClose={() => setShowModifyInstallModal(false)}
        />
      )}

      {gameExtraInfo?.changelog && showChangelog && (
        <Modal showCloseButton onClose={() => setShowChangelog(false)}>
          <ModalHeader>
            {t('game.changelogFor', {
              gameTitle: gameInfo.overrides?.title || gameInfo.title
            })}
          </ModalHeader>
          <ModalContent className="changelogModalContent">
            <RemoteHtml html={gameExtraInfo.changelog} />
          </ModalContent>
        </Modal>
      )}
    </>
  )
}

interface GameActionsProps {
  gameInfo: GameInfo
  handlePlay: (gameInfo: GameInfo) => Promise<void>
  handleInstall: (
    is_installed: boolean
  ) => Promise<void | { status: 'done' | 'error' | 'abort' }>
  handleUpdate: () => void
  hasUpdate: boolean
  hideMainButton?: boolean
}

const GameActions = ({
  gameInfo,
  handlePlay,
  handleInstall,
  handleUpdate,
  hasUpdate,
  hideMainButton = false
}: GameActionsProps) => {
  const { t } = useTranslation('gamepage')
  const { favouriteGames, platform } = useContext(ContextProvider)
  const { appName } = useContext(GameContext)

  const title = gameInfo.overrides?.title || gameInfo.title

  const isFavourite = useMemo(
    () => !!favouriteGames.list.find((game) => game.appName === appName),
    [favouriteGames, appName]
  )

  const preset =
    (gameInfo.presetId ? getSideloadPreset(gameInfo.presetId) : undefined) ??
    SIDELOAD_PRESETS.find(
      (candidate) =>
        candidate.kind === 'launcher' &&
        getSideloadPresetAppName(candidate) === gameInfo.app_name
    )
  const showScanGames =
    gameInfo.runner === 'sideload' &&
    preset?.kind === 'launcher' &&
    platform !== 'win32'

  return (
    <div className="gameActions">
      {!hideMainButton && (
        <MainButton
          gameInfo={gameInfo}
          handlePlay={handlePlay}
          handleInstall={handleInstall}
        />
      )}

      <DotsMenu gameInfo={gameInfo} handleUpdate={handleUpdate} />

      {showScanGames && preset && (
        <ScanGamesButton presetId={preset.id} launcherTitle={preset.title} />
      )}

      <SettingsButton gameInfo={gameInfo} />

      <Tooltip
        content={isFavourite ? t('button.unfavourite') : t('button.favourite')}
        asChild
      >
        <Button
          variant="ghost"
          className="gameActions__favourite"
          aria-label={
            isFavourite ? t('button.unfavourite') : t('button.favourite')
          }
          aria-pressed={isFavourite}
          onClick={() =>
            isFavourite
              ? favouriteGames.remove(appName)
              : favouriteGames.add(appName, title)
          }
          icon={
            <Icon
              glyph={Heart}
              size="lg"
              fill={isFavourite ? 'currentColor' : 'none'}
            />
          }
        />
      </Tooltip>

      {hasUpdate && (
        <Tooltip content={t('status.hasUpdates')} asChild>
          <Button
            variant="ghost"
            className="gameActions__update"
            aria-label={t('status.hasUpdates')}
            onClick={handleUpdate}
            icon={<Icon glyph={RefreshCw} size="lg" />}
          />
        </Tooltip>
      )}

      <CloudSyncStatus gameInfo={gameInfo} className="gamePageCloudSync" />
    </div>
  )
}

export default GameActions
