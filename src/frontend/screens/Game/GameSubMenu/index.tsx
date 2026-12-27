import { useContext, useEffect, useState } from 'react'

import { canUpdateAndRepair, GameInfo, MoveUnify, Runner } from 'common/types'

import { EOS_OVERLAY, isExternal } from 'common/utils'
import { createNewWindow } from 'frontend/helpers'
import { repair } from 'frontend/helpers/library'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import { NavLink } from 'react-router-dom'

import UninstallModal from 'frontend/components/UI/UninstallModal'
import SteamMoveModal from './SteamMoveModal'
import { steamCompatdataPrefix } from 'common/steamPrefix'
import GameContext from '../GameContext'

import {
  ArrowUpCircle,
  CircleCheck,
  ExternalLink,
  FileSearch,
  FolderOpen,
  HardDriveDownload,
  Info,
  LoaderCircle,
  MonitorX,
  PictureInPicture,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Wine
} from 'lucide-react'
import { Icon, MenuItem, BrandIcon } from 'frontend/components/UI'

interface Props {
  appName: string
  isInstalled: boolean
  title: string
  storeUrl: string
  changelog?: string
  runner: Runner
  handleUpdate: () => void
  handleChangeLog: () => void
  disableUpdate: boolean
  onShowRequirements?: () => void
  onShowModifyInstall?: () => void
  gameInfo: GameInfo
}

export default function GamesSubmenu({
  appName,
  isInstalled,
  title,
  storeUrl,
  changelog,
  runner,
  handleUpdate,
  handleChangeLog,
  disableUpdate,
  onShowRequirements,
  onShowModifyInstall,
  gameInfo
}: Props) {
  const {
    refreshing,
    refreshLibrary,
    checkGames,
    platform,
    libraryStatus,
    showDialogModal
  } = useContext(ContextProvider)
  const { is, gameSettings } = useContext(GameContext)
  const isLinux = platform === 'linux'

  const [steamRefresh, setSteamRefresh] = useState<boolean>(false)
  const [addedToSteam, setAddedToSteam] = useState<boolean>(false)
  const [hasShortcuts, setHasShortcuts] = useState(false)
  const [eosOverlayEnabled, setEosOverlayEnabled] = useState<boolean>(false)
  const [eosOverlayRefresh, setEosOverlayRefresh] = useState<boolean>(false)
  const [showUninstallModal, setShowUninstallModal] = useState(false)
  const [showSteamMoveModal, setShowSteamMoveModal] = useState(false)
  const [protonDBurl, setProtonDBurl] = useState(
    `https://www.protondb.com/search?q=${encodeURIComponent(title)}`
  )
  const { t } = useTranslation('gamepage')
  const isSideloaded = runner === 'sideload'
  const isThirdPartyManaged = !!gameInfo.thirdPartyManagedApp
  const canUpdate = canUpdateAndRepair(runner)

  const isManagedElsewhere = isExternal(runner)
  const notManaged =
    !isSideloaded && !isThirdPartyManaged && !isManagedElsewhere

  const confirm = (title: string, message: string, onClick: () => void) =>
    showDialogModal({
      showDialog: true,
      title,
      message,
      buttons: [{ text: t('box.yes'), onClick }, { text: t('box.no') }]
    })

  const pickFolder = async (title: string) => {
    const { defaultInstallPath } = await window.api.requestAppSettings()
    return window.api.openDialog({
      buttonLabel: t('box.choose'),
      properties: ['openDirectory'],
      title,
      defaultPath: defaultInstallPath
    })
  }

  async function moveSteamGame(path: string, unify?: MoveUnify) {
    const outcome = await window.api.moveInstall({
      appName,
      path,
      runner,
      // Required by the modal; only restarts a running Steam.
      restartSteam: true,
      unify
    })
    if (outcome?.warnings?.length) {
      showDialogModal({
        showDialog: true,
        title: t('box.warning.title'),
        message: (
          <div className="steamMoveMessage">
            {outcome.warnings.join('\n\n')}
          </div>
        ),
        buttons: [{ text: t('box.ok') }]
      })
      return
    }
    if (!outcome?.duplicate) return
    // Installed in both libraries: offer to keep the destination's copy.
    showDialogModal({
      showDialog: true,
      title: t('box.move.steam-duplicate.title'),
      message: (
        <div className="steamMoveMessage">
          {t('box.move.steam-duplicate.message', {
            game: title,
            destination: path
          })}
        </div>
      ),
      buttons: [
        {
          text: t('box.move.steam-duplicate.keep-destination'),
          onClick: () => void moveSteamGame(path, 'destination')
        },
        {
          text: t('box.move.steam-duplicate.keep-source'),
          onClick: () => void moveSteamGame(path, 'source')
        },
        { text: t('box.cancel', { ns: 'translation' }) }
      ]
    })
  }

  function handleMoveInstall() {
    if (runner === 'steam') {
      setShowSteamMoveModal(true)
      return
    }
    confirm(t('box.move.title'), t('box.move.message'), async () => {
      const path = await pickFolder(t('box.move.path'))
      if (path) await window.api.moveInstall({ appName, path, runner })
    })
  }

  const handleChangeInstall = () =>
    confirm(t('box.change.title'), t('box.change.message'), async () => {
      const path = await pickFolder(t('box.change.path'))
      if (!path) return
      await window.api.changeInstallPath({ appName, path, runner })
      await refreshLibrary({ library: runner })
    })

  const handleRepair = () =>
    confirm(t('box.repair.title'), t('box.repair.message'), () =>
      repair(appName, runner)
    )

  function handleShortcuts() {
    if (hasShortcuts) window.api.removeShortcut(appName, runner)
    else window.api.addShortcut(appName, runner, true)
    setHasShortcuts(!hasShortcuts)
  }

  async function handleEosOverlay() {
    setEosOverlayRefresh(true)
    try {
      if (eosOverlayEnabled) {
        await window.api.disableEosOverlay(appName)
        setEosOverlayEnabled(false)
        return
      }
      let result = await window.api.enableEosOverlay(appName)
      if (result.installNow) {
        await window.api.installEosOverlay()
        result = await window.api.enableEosOverlay(appName)
      }
      setEosOverlayEnabled(result.wasEnabled)
    } finally {
      setEosOverlayRefresh(false)
    }
  }

  async function handleAddToSteam() {
    setSteamRefresh(true)
    try {
      setAddedToSteam(
        addedToSteam
          ? !(await window.api.removeFromSteam(appName, runner))
          : await window.api.addToSteam(appName, runner)
      )
    } finally {
      setSteamRefresh(false)
    }
  }

  useEffect(() => {
    void window.api.isAddedToSteam(appName, runner).then(setAddedToSteam)
    if (!isInstalled) return

    void window.api.shortcutsExists(appName, runner).then(setHasShortcuts)

    if (isLinux && runner === 'legendary') {
      void window.api.isEosOverlayEnabled(appName).then(setEosOverlayEnabled)
    }
  }, [isInstalled])

  useEffect(() => {
    if (!isLinux) return
    // Get steam id and set direct proton db link
    void window.api.getWikiGameInfo(appName, runner).then((info) => {
      const steamID = info?.pcgamingwiki?.steamID ?? info?.gamesdb?.steamID
      if (steamID) {
        setProtonDBurl(`https://www.protondb.com/app/${steamID}`)
      }
    })
  }, [title, appName])

  const isOverlayInstalling = libraryStatus.some(
    (game) => game.appName === EOS_OVERLAY
  )

  const refreshCircle = (
    <Icon glyph={LoaderCircle} size="md" className="lucide-spin" />
  )

  const showModifyItem =
    !!onShowModifyInstall &&
    ['legendary', 'gog', 'steam'].includes(runner) &&
    isInstalled &&
    !isThirdPartyManaged

  const hasWine =
    isInstalled &&
    !is.win &&
    !is.native &&
    gameSettings?.wineVersion.type !== 'crossover'

  // Zero can look these up again, the others are where it installed them
  const canRefreshLocation =
    isInstalled &&
    (runner === 'steam' || (is.win && !!gameInfo.launchUrl?.includes('://')))

  const open = (path?: string) => {
    if (path) window.api.openFolder(path)
  }
  const { install_path } = gameInfo.install
  const onBrowseFiles = () => open(install_path || gameInfo.folder_name)
  const onBrowsePrefix = () =>
    open(
      runner === 'steam'
        ? gameSettings?.steamPrefix ||
            steamCompatdataPrefix(install_path, appName)
        : gameSettings?.winePrefix
    )

  return (
    <div className="gameTools subMenuContainer">
      {showUninstallModal && (
        <UninstallModal
          appName={appName}
          runner={runner}
          onClose={() => setShowUninstallModal(false)}
          isDlc={false}
        />
      )}
      {showSteamMoveModal && (
        <SteamMoveModal
          installPath={gameInfo.install.install_path}
          onMove={(destination) => void moveSteamGame(destination)}
          onClose={() => setShowSteamMoveModal(false)}
        />
      )}
      <div className="submenu">
        {isInstalled && (
          <>
            <MenuItem glyph={ExternalLink} onClick={handleShortcuts}>
              {hasShortcuts
                ? t('submenu.removeShortcut')
                : t('submenu.addShortcut')}
            </MenuItem>
            {!isManagedElsewhere && (
              <MenuItem
                glyph={Trash2}
                onClick={() => setShowUninstallModal(true)}
                disabled={is.playing}
              >
                {t('button.uninstall')}
              </MenuItem>
            )}
            {canUpdate && notManaged && (
              <MenuItem
                glyph={ArrowUpCircle}
                onClick={handleUpdate}
                disabled={disableUpdate}
              >
                {t('button.force_update')}
              </MenuItem>
            )}
            {notManaged && (
              <MenuItem glyph={HardDriveDownload} onClick={handleMoveInstall}>
                {t('submenu.move')}
              </MenuItem>
            )}
            {notManaged && (
              <MenuItem glyph={FileSearch} onClick={handleChangeInstall}>
                {t('submenu.change')}
              </MenuItem>
            )}
            {canUpdate && notManaged && (
              <MenuItem glyph={CircleCheck} onClick={handleRepair}>
                {t('submenu.verify')}
              </MenuItem>
            )}
            {isLinux &&
              runner === 'legendary' &&
              (eosOverlayRefresh || isOverlayInstalling ? (
                refreshCircle
              ) : (
                <MenuItem glyph={PictureInPicture} onClick={handleEosOverlay}>
                  {eosOverlayEnabled
                    ? t('submenu.disableEosOverlay')
                    : t('submenu.enableEosOverlay')}
                </MenuItem>
              ))}
          </>
        )}
        {/* Steam games already live in Steam */}
        {runner !== 'steam' &&
          (steamRefresh ? (
            refreshCircle
          ) : (
            <MenuItem
              icon={<BrandIcon name="steam" />}
              onClick={handleAddToSteam}
            >
              {addedToSteam
                ? t('submenu.removeFromSteam')
                : t('submenu.addToSteam')}
            </MenuItem>
          ))}
        {!isSideloaded && storeUrl && (
          <NavLink
            className="MenuItem"
            to={`/store-page?store-url=${encodeURIComponent(storeUrl)}`}
          >
            <span className="MenuItem__icon">
              <Icon glyph={ShoppingCart} size="md" />
            </span>
            <span className="MenuItem__label">{t('submenu.store')}</span>
          </NavLink>
        )}
        {!isSideloaded && !!changelog?.length && (
          <MenuItem glyph={Info} onClick={handleChangeLog}>
            {t('button.changelog')}
          </MenuItem>
        )}
        {!isSideloaded && isLinux && (
          <MenuItem
            icon={<BrandIcon name="linux" />}
            onClick={() => createNewWindow(protonDBurl)}
          >
            {t('submenu.protondb')}
          </MenuItem>
        )}
        {onShowRequirements && (
          <MenuItem glyph={MonitorX} onClick={onShowRequirements}>
            {t('game.requirements')}
          </MenuItem>
        )}
        {showModifyItem && (
          <MenuItem glyph={HardDriveDownload} onClick={onShowModifyInstall}>
            {t('game.modify')}
          </MenuItem>
        )}
        {isInstalled && (
          <MenuItem glyph={FolderOpen} onClick={onBrowseFiles}>
            {t('button.browse_files')}
          </MenuItem>
        )}
        {canRefreshLocation &&
          (refreshing ? (
            refreshCircle
          ) : (
            <MenuItem
              glyph={RefreshCw}
              onClick={async () => checkGames(gameInfo)}
            >
              {t('button.refresh_location')}
            </MenuItem>
          ))}
        {hasWine && (
          <MenuItem glyph={Wine} onClick={onBrowsePrefix}>
            {t('button.browse_wine_prefix')}
          </MenuItem>
        )}
      </div>
    </div>
  )
}
