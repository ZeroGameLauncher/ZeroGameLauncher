import {
  Download,
  HardDrive,
  LoaderCircle,
  type LucideIcon
} from 'lucide-react'

import {
  GameInfo,
  InstallProgress,
  InstallInfo,
  InstallPlatform,
  Runner,
  WineInstallation
} from 'common/types'
import {
  SelectiveDownload,
  DLCInfo as LegendaryDLCInfo
} from 'common/types/legendary'
import { DLCInfo as GOGDLCInfo } from 'common/types/gog'
import { ZoomInstallInfo } from 'common/types/zoom'
import {
  canInstallZoomSelection,
  carryZoomSelection,
  hasSelectedGameFile,
  selectedZoomFileGroups,
  shouldShowZoomCollections,
  ZoomFileGroups,
  zoomFilesBytes
} from 'common/zoomFiles'
import {
  PathSelectionBox,
  SettingsCard,
  TabPanel,
  Tabs,
  ToggleSwitch
} from 'frontend/components/UI'
import type { TabItem } from 'frontend/components/UI/Tabs'
import Anticheat, {
  getFortniteLinuxConfirmOptions
} from 'frontend/components/UI/Anticheat'
import {
  ModalHeader,
  ModalFooter,
  ModalContent
} from 'frontend/components/UI/Modal'
import Button from 'frontend/components/UI/Button'
import {
  getProgress,
  size,
  getInstallInfo,
  getPreferredInstallLanguage
} from 'frontend/helpers'
import { install } from 'frontend/helpers/library'
import { isUsingGamepad } from 'frontend/helpers/gamepad'
import {
  GAMEPAD_TABLIST_EVENT,
  rememberGamepadTabListForFocus
} from 'frontend/helpers/settingsFocus'
import ContextProvider from 'frontend/state/ContextProvider'
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { AvailablePlatforms } from '../index'
import {
  getDefaultInstallPath,
  PlatformIcons,
  saveWineSettings
} from '../shared'
import {
  BuildSelector,
  GameLanguageSelector,
  SteamLibrarySelector,
  BranchSelector,
  AnticheatDisabledMessage
} from './options'
import {
  getVisibleInstallTabs,
  InstallTab,
  selectedInstallSize
} from './installTabs'
import { DLCDownloadListing } from './DLCDownloadListing'
import {
  SteamInstallDlcInfo,
  SteamInstallLibrary,
  SteamWindowsRuntimeStatus
} from 'common/types/steam'
import { useAnticheatInfo } from 'frontend/hooks/game'
import { anticheatConfirmationFor } from 'frontend/helpers/games'
import ZoomCollections, { type ZoomCollectionsStatus } from './ZoomCollections'
import { openInstallGameModal } from 'frontend/state/InstallGameModal'

interface Props {
  backdropClick: () => void
  appName: string
  runner: Runner
  platformToInstall: InstallPlatform
  setPlatformToInstall: (platform: InstallPlatform) => void
  availablePlatforms: AvailablePlatforms
  winePrefix: string
  crossoverBottle: string
  wineVersion: WineInstallation | undefined
  wineSelectionValid: boolean
  platformSelection: React.ReactNode
  wineSelector?: React.ReactNode
  gameInfo: GameInfo
}

const storage: Storage = window.localStorage

const HUMBLE_WIN_WARNING_KEY = 'humble-windows-install-warning-hidden'
const NO_ZOOM_FILES: ZoomFileGroups = { game: [], extras: [] }

type DLC = GOGDLCInfo | LegendaryDLCInfo | SteamInstallDlcInfo
type Sizes = { download_size: number; disk_size: number }

const getSdlKey = ({ tags }: SelectiveDownload) => tags?.join(',') ?? ''

export default function DownloadDialog({
  backdropClick,
  appName,
  runner,
  platformToInstall,
  setPlatformToInstall,
  availablePlatforms,
  winePrefix,
  wineVersion,
  wineSelectionValid,
  platformSelection,
  wineSelector,
  gameInfo,
  crossoverBottle
}: Props) {
  const { libraryStatus, platform, showDialogModal } =
    useContext(ContextProvider)
  const navigate = useNavigate()
  const { i18n, t } = useTranslation('gamepage')
  const { t: tr } = useTranslation()
  const isWin = platform === 'win32'
  const isMac = platform === 'darwin'
  const isSteam = runner === 'steam'
  const isZoom = runner === 'zoom'
  const needsWindowsSteam = isSteam && isMac && platformToInstall === 'Windows'
  const anticheatInfo = useAnticheatInfo(gameInfo)

  const [previousProgress] = useState(
    () => JSON.parse(storage.getItem(appName) || '{}') as InstallProgress
  )
  const [installInfo, setInstallInfo] = useState<InstallInfo | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [installPath, setInstallPath] = useState(
    previousProgress.folder || getDefaultInstallPath()
  )
  const [installLanguage, setInstallLanguage] = useState('')
  const [selectedBuild, setSelectedBuild] = useState<string | undefined>()
  const [savedBranchPassword, setSavedBranchPassword] = useState('')
  const [branch, setBranch] = useState<string | undefined>()
  const [dlcsToInstall, setDlcsToInstall] = useState<string[]>([])
  const [sdls, setSdls] = useState<SelectiveDownload[]>([])
  const [selectedSdls, setSelectedSdls] = useState<Record<string, boolean>>({})
  const [space, setSpace] =
    useState<Awaited<ReturnType<typeof window.api.checkDiskSpace>>>()
  const [activeTab, setActiveTab] = useState<InstallTab>('installation')
  const panelAreaRef = useRef<HTMLDivElement>(null)

  const [steamLibraries, setSteamLibraries] = useState<
    SteamInstallLibrary[] | null
  >(null)
  const [steamRuntime, setSteamRuntime] =
    useState<SteamWindowsRuntimeStatus | null>(null)
  const [steamRuntimeBusy, setSteamRuntimeBusy] = useState(false)
  const [steamRuntimeMessage, setSteamRuntimeMessage] = useState('')
  const [steamRuntimeError, setSteamRuntimeError] = useState('')
  const [steamSigningIn, setSteamSigningIn] = useState(false)

  const [zoomFiles, setZoomFiles] = useState(NO_ZOOM_FILES)
  const [selectedZoomFiles, setSelectedZoomFiles] = useState<string[]>([])
  const [zoomFilesError, setZoomFilesError] = useState<string | null>(null)
  const [zoomFilesLoaded, setZoomFilesLoaded] = useState(false)
  const [zoomRetryKey, setZoomRetryKey] = useState(0)

  const manifest = installInfo?.manifest
  const game = installInfo && 'game' in installInfo ? installInfo.game : null
  const DLCList: DLC[] = game?.owned_dlc ?? []
  const languages = useMemo(
    () =>
      manifest && 'languages' in manifest
        ? [...(manifest.languages ?? [])].sort()
        : [],
    [manifest]
  )
  const languageLocales =
    manifest && 'language_locales' in manifest
      ? manifest.language_locales
      : undefined
  const branches = (game && 'branches' in game && game.branches) || []
  const gameBuilds = useMemo(
    () =>
      ((manifest && 'builds' in manifest && manifest.builds) || [])
        .filter(
          (build) => (!branch && !build.branch) || build.branch === branch
        )
        .sort(
          (a, b) => Date.parse(b.date_published) - Date.parse(a.date_published)
        ),
    [manifest, branch]
  )

  const installFolder =
    libraryStatus.find((game) => game.appName === appName)?.folder ||
    installPath
  const isResuming = previousProgress.folder === installPath

  const sdlList = useMemo(
    () => [
      ...new Set(
        sdls
          .filter((sdl) => sdl.required || selectedSdls[getSdlKey(sdl)])
          .flatMap((sdl) => sdl.tags ?? [])
      )
    ],
    [selectedSdls, sdls]
  )

  useEffect(() => {
    void window.api
      .getPrivateBranchPassword(gameInfo.app_name)
      .then(setSavedBranchPassword)
  }, [])

  function focusPlatformPicker() {
    const picker = document.getElementById('platformPick')
    if (!picker) return
    picker.scrollIntoView({ block: 'center', behavior: 'smooth' })
    picker.focus({ preventScroll: true })
  }

  const handleZoomFileToggle = (fileId: string) =>
    setSelectedZoomFiles((current) =>
      current.includes(fileId)
        ? current.filter((id) => id !== fileId)
        : [...current, fileId]
    )

  async function confirmInstallBrokenAnticheat(path?: string) {
    const { allowInstallationBrokenAnticheat } =
      await window.api.requestAppSettings()

    showDialogModal({
      title: t('install.anticheat-warning.title'),
      message: allowInstallationBrokenAnticheat ? (
        t('install.anticheat-warning.multiplayer_message')
      ) : (
        <AnticheatDisabledMessage />
      ),
      buttons: allowInstallationBrokenAnticheat
        ? [
            {
              text: t('install.anticheat-warning.install_anyway'),
              onClick: async () => handleInstall(path, true)
            },
            { text: t('install.anticheat-warning.cancel') }
          ]
        : [{ text: t('install.anticheat-warning.ok') }]
    })
  }

  function confirmHumbleWindowsInstall(
    path: string | undefined,
    ignoreAnticheat: boolean
  ) {
    showDialogModal({
      title: t('install.humble-windows-warning.title'),
      message: (
        <div>
          <p>{t('install.humble-windows-warning.intro')}</p>
          <p>{t('install.humble-windows-warning.pick_folder')}</p>
          <code>{path || installFolder}</code>
        </div>
      ),
      type: 'MESSAGE',
      buttons: [
        {
          text: t('install.humble-windows-warning.continue'),
          onClick: () => handleInstall(path, ignoreAnticheat, true)
        },
        {
          text: t('install.humble-windows-warning.continue-no-again'),
          onClick: () => {
            storage.setItem(HUMBLE_WIN_WARNING_KEY, 'true')
            handleInstall(path, ignoreAnticheat, true)
          }
        },
        { text: t('button.cancel') }
      ]
    })
  }

  async function handleInstall(
    path?: string,
    ignoreAnticheat = false,
    skipHumbleWindowsWarning = false
  ) {
    if (!wineSelectionValid || (isZoom && !zoomSelectionReady)) return

    if (
      !skipHumbleWindowsWarning &&
      runner === 'humble-bundle' &&
      isWin &&
      storage.getItem(HUMBLE_WIN_WARNING_KEY) !== 'true'
    ) {
      confirmHumbleWindowsInstall(path, ignoreAnticheat)
      return
    }

    const confirmation = ignoreAnticheat
      ? null
      : anticheatConfirmationFor(anticheatInfo, platform, {
          appName: gameInfo.app_name,
          runner: gameInfo.runner
        })
    if (confirmation === 'fortnite') {
      showDialogModal(getFortniteLinuxConfirmOptions(tr, handleInstall, path))
      return
    }
    if (confirmation === 'generic') {
      void confirmInstallBrokenAnticheat(path)
      return
    }

    backdropClick()
    await saveWineSettings(appName, {
      winePrefix,
      wineVersion,
      wineCrossoverBottle: crossoverBottle
    })

    return install({
      gameInfo,
      installPath: path || installFolder,
      isInstalling: false,
      previousProgress,
      progress: previousProgress,
      t,
      sdlList,
      installDlcs: dlcsToInstall,
      skippedDlcs: isSteam
        ? DLCList.map(({ app_name }) => app_name).filter(
            (id) => !dlcsToInstall.includes(id)
          )
        : undefined,
      installLanguage,
      platformToInstall,
      build: selectedBuild,
      branch,
      zoomFileIds: selectedZoomFiles,
      showDialogModal: () => backdropClick()
    })
  }

  function handleSwitchToImport() {
    backdropClick()
    openInstallGameModal({ appName, runner, gameInfo, action: 'import' })
  }

  const applyInstallInfo = (info: InstallInfo | null) => {
    setInstallInfo(info)
    setDlcsToInstall(
      info && 'game' in info
        ? (info.game.owned_dlc ?? []).map(({ app_name }: DLC) => app_name)
        : []
    )

    const manifest = info?.manifest
    if (manifest && 'languages' in manifest && manifest.languages?.length) {
      const available = [...manifest.languages].sort()
      if (available.includes(installLanguage)) return
      // Steam: Aurelia's default goes first
      setInstallLanguage(
        ('default_language' in manifest
          ? manifest.default_language
          : undefined) ?? getPreferredInstallLanguage(available, i18n.languages)
      )
    } else if (isSteam) {
      // Older Aurelia lists no languages
      setInstallLanguage('')
    }
  }

  // Every platform has its own versions
  useEffect(() => setSelectedBuild(undefined), [platformToInstall])

  useEffect(() => {
    let isCurrent = true

    const load = async () => {
      setIsLoading(true)
      setZoomFilesError(null)
      setZoomFilesLoaded(false)

      try {
        const info = await getInstallInfo(
          appName,
          runner,
          platformToInstall,
          selectedBuild,
          branch
        )
        if (!isCurrent) return

        if (isZoom) {
          if (!info) throw new Error(`No install info for ${appName}`)
          const { files = NO_ZOOM_FILES, installedFileIds } =
            info as ZoomInstallInfo
          setZoomFiles(files)
          setSelectedZoomFiles((previous) =>
            carryZoomSelection(files, previous, installedFileIds)
          )
        } else if (
          info?.manifest?.disk_size === 0 &&
          info.manifest.download_size === 0
        ) {
          // Steam: the current platform was auto-selected, but this game has no
          // depots for it (dry-run reports 0 sizes). Fall back to Windows (run
          // via Proton) instead of declaring the game uninstallable.
          if (
            isSteam &&
            platformToInstall !== 'Windows' &&
            availablePlatforms.some((p) => p.value === 'Windows')
          ) {
            setPlatformToInstall('Windows')
            return
          }
          showDialogModal({
            title: t('label.game.not-installable-game'),
            message: t('status.gog-goodie'),
            buttons: [{ text: tr('box.ok') }],
            type: 'MESSAGE'
          })
          backdropClick()
          return
        }

        applyInstallInfo(info)
      } catch (error) {
        if (!isCurrent) return
        if (!isZoom) {
          showDialogModal({
            type: 'ERROR',
            title: tr('box.error.title'),
            message: String(error)
          })
          backdropClick()
          return
        }
        console.error(error)
        setZoomFilesError(tr('zoom.collections.loadError'))
      }
      setZoomFilesLoaded(true)
      setIsLoading(false)
    }
    void load()

    return () => {
      isCurrent = false
    }
  }, [
    appName,
    i18n.languages,
    isZoom,
    platformToInstall,
    selectedBuild,
    branch,
    savedBranchPassword,
    zoomRetryKey
  ])

  const loadSteamLibraries = useCallback(async () => {
    setSteamLibraries(null)
    try {
      const libraries =
        await window.api.getSteamInstallLibraries(platformToInstall)
      setSteamLibraries(libraries)
      if (!libraries.length) return
      const configuredPath = game && 'path' in game ? game.path : ''
      const preselected =
        libraries.find((lib) => configuredPath.startsWith(lib.path))?.path ??
        libraries.find((lib) => lib.source === 'windows')?.path ??
        libraries[0].path
      setInstallPath(preselected)
    } catch (error) {
      window.api.logError(`Could not load Steam libraries: ${error}`)
      setSteamLibraries([])
    }
  }, [installInfo, platformToInstall])

  useEffect(() => {
    if (!isSteam) return
    void loadSteamLibraries()
  }, [isSteam, loadSteamLibraries])

  useEffect(() => {
    if (!needsWindowsSteam) {
      setSteamRuntime(null)
      return
    }
    let cancelled = false
    void window.api
      .getSteamRuntimeStatus()
      .then((status) => {
        if (!cancelled) setSteamRuntime(status)
      })
      .catch(() => {
        if (!cancelled) setSteamRuntime(null)
      })
    return () => {
      cancelled = true
    }
  }, [needsWindowsSteam, steamLibraries])

  useEffect(() => {
    if (!needsWindowsSteam || !steamSigningIn) return
    const timer = setInterval(() => {
      void window.api
        .getSteamRuntimeStatus()
        .then((status) => {
          setSteamRuntime(status)
          if (status.loggedIn || status.savedLogin) {
            setSteamSigningIn(false)
            setSteamRuntimeMessage(t('install.steam.windows-signed-in'))
            void loadSteamLibraries()
          }
        })
        .catch(() => undefined)
    }, 3000)
    return () => clearInterval(timer)
  }, [needsWindowsSteam, steamSigningIn, loadSteamLibraries, t])

  const runSteamRuntimeAction = async (
    action: () => Promise<{ status: 'done' | 'error'; error?: string }>,
    doneMessage: string
  ): Promise<boolean> => {
    setSteamRuntimeBusy(true)
    setSteamRuntimeMessage('')
    setSteamRuntimeError('')
    try {
      const result = await action()
      if (result.status === 'error') {
        setSteamRuntimeError(result.error ?? '')
        return false
      }
      setSteamRuntimeMessage(doneMessage)
      setSteamRuntime(await window.api.getSteamRuntimeStatus())
      await loadSteamLibraries()
      return true
    } catch (error) {
      setSteamRuntimeError(String(error))
      return false
    } finally {
      setSteamRuntimeBusy(false)
    }
  }

  const installWindowsSteam = () =>
    runSteamRuntimeAction(
      () => window.api.installSteamWineRuntime(),
      t('install.steam.windows-installed')
    )

  const signInWindowsSteam = async () => {
    setSteamSigningIn(true)
    const started = await runSteamRuntimeAction(
      () => window.api.loginSteamWineRuntime(),
      t('install.steam.windows-sign-in-opened')
    )
    if (!started) setSteamSigningIn(false)
  }

  const openSteamSettings = () => {
    backdropClick()
    navigate('/settings/runners')
  }

  const steamSignedIn = steamRuntime?.loggedIn || steamRuntime?.savedLogin
  const steamButton = (label: string, onClick: () => unknown) => (
    <Button
      variant="secondary"
      disabled={steamRuntimeBusy}
      onClick={() => void onClick()}
    >
      {label}
    </Button>
  )

  const steamEmptyMessage =
    steamRuntimeError ||
    steamRuntimeMessage ||
    (needsWindowsSteam && !steamRuntime
      ? t('install.steam.checking-windows-steam')
      : needsWindowsSteam && !steamRuntime?.supported
        ? t('install.steam.windows-unsupported')
        : needsWindowsSteam && !steamRuntime?.installed
          ? t('install.steam.windows-not-installed')
          : needsWindowsSteam && !steamSignedIn
            ? t('install.steam.windows-not-signed-in')
            : t('install.steam-no-libraries'))

  const steamEmptyActions = (
    <>
      {steamRuntime?.supported &&
        !steamRuntime.installed &&
        steamButton(
          t('install.steam.install-windows-steam'),
          installWindowsSteam
        )}
      {steamRuntime?.installed &&
        !steamSignedIn &&
        !steamRuntime.running &&
        steamButton(
          t('install.steam.sign-in-windows-steam'),
          signInWindowsSteam
        )}
      {steamRuntime?.running && !steamSignedIn && (
        <span>{t('install.steam.windows-steam-open')}</span>
      )}
      {steamRuntime?.installed &&
        steamSignedIn &&
        steamButton(t('install.steam.open-windows-steam'), signInWindowsSteam)}
      {steamButton(t('install.steam.open-settings'), openSteamSettings)}
      {!needsWindowsSteam &&
        steamButton(t('install.steam.install-steam'), () =>
          window.api.openExternalUrl('https://store.steampowered.com/about/')
        )}
    </>
  )

  useEffect(() => {
    if (runner !== 'legendary') return
    const loadSdls = async () => {
      const { sdl_config } = await window.api.getGameOverride()
      if (sdl_config?.[appName]) setSdls(await window.api.getGameSdl(appName))
    }
    loadSdls().catch((error) =>
      window.api.logError(`Could not load the game components: ${error}`)
    )
  }, [appName, runner])

  useEffect(() => {
    if (!installPath) return
    let isCurrent = true
    window.api
      .checkDiskSpace(installPath)
      .catch(() => undefined)
      .then((result) => {
        if (isCurrent) setSpace(result)
      })
    return () => {
      isCurrent = false
    }
  }, [installPath])

  const sizes = useMemo<Sizes>(() => {
    if (isZoom) {
      const { game, extras } = selectedZoomFileGroups(
        zoomFiles,
        selectedZoomFiles
      )
      const bytes = zoomFilesBytes([...game, ...extras])
      return { download_size: bytes, disk_size: bytes }
    }
    if (!manifest) return { download_size: 0, disk_size: 0 }

    // Steam: base plus picked DLCs
    if ('base' in manifest && manifest.base) {
      return selectedInstallSize(
        manifest.base,
        DLCList as SteamInstallDlcInfo[],
        dlcsToInstall
      )
    }

    if ('perLangSize' in manifest && manifest.perLangSize) {
      const chosen = DLCList.filter(({ app_name }) =>
        dlcsToInstall.includes(app_name)
      )
      const total = (key: keyof Sizes) =>
        [manifest, ...chosen].reduce((sum, part) => {
          if (!('perLangSize' in part)) return sum
          const { [installLanguage]: language, '*': universal } =
            part.perLangSize
          return sum + (language?.[key] ?? 0) + (universal?.[key] ?? 0)
        }, 0)
      return {
        download_size: total('download_size'),
        disk_size: total('disk_size')
      }
    }

    const tagged = (tags: { tag: string; size: number }[] | undefined) =>
      (tags ?? [])
        .filter(({ tag }) => sdlList.includes(tag))
        .reduce((sum, { size }) => sum + size, 0)
    const withTags = 'tag_disk_size' in manifest ? manifest : undefined
    return {
      download_size:
        tagged(withTags?.tag_download_size) || (manifest.download_size ?? 0),
      disk_size: tagged(withTags?.tag_disk_size) || (manifest.disk_size ?? 0)
    }
  }, [
    installInfo,
    installLanguage,
    dlcsToInstall,
    isZoom,
    zoomFiles,
    selectedZoomFiles,
    sdlList
  ])

  const dlcSizes = isSteam
    ? Object.fromEntries(
        (DLCList as SteamInstallDlcInfo[])
          .filter((dlc) => dlc.download_size)
          .map((dlc) => [dlc.app_name, size(dlc.download_size!)])
      )
    : undefined

  const diskSize = sizes.disk_size
  const missing = isResuming ? (100 - getProgress(previousProgress)) / 100 : 1
  const spaceNeeded = missing * diskSize
  const notEnoughDiskSpace = !!space && space.free < spaceNeeded
  const { validPath = true, validFlatpakPath = true } = space ?? {}

  const isSizeKnown = isZoom ? zoomFilesLoaded : !!manifest
  const downloadSize = !isSizeKnown
    ? ''
    : zoomFilesError
      ? '-'
      : size(isResuming ? spaceNeeded : sizes.download_size)

  function getInstallLabel() {
    if (!installPath) return t('button.no-path-selected')
    if (notEnoughDiskSpace) {
      return t('button.force-innstall')
    }
    return isResuming ? t('button.continue') : t('button.install')
  }

  const zoomSelectionReady = canInstallZoomSelection(
    zoomFiles,
    selectedZoomFiles,
    zoomFilesError,
    zoomFilesLoaded
  )
  const zoomCollectionsStatus: ZoomCollectionsStatus = zoomFilesError
    ? 'error'
    : !zoomFilesLoaded
      ? 'loading'
      : !zoomFiles.game.length && !zoomFiles.extras.length
        ? 'empty'
        : 'ready'
  const zoomSelectionHint =
    isZoom &&
    zoomCollectionsStatus === 'ready' &&
    !hasSelectedGameFile(zoomFiles, selectedZoomFiles)
      ? tr('zoom.collections.selectOne')
      : ''

  const showInstallSpinner =
    isLoading ||
    (isZoom ? !zoomFilesLoaded : !diskSize) ||
    (isSteam && steamLibraries === null)
  const readyToInstall =
    !!installPath &&
    !isLoading &&
    validFlatpakPath &&
    wineSelectionValid &&
    (isZoom ? zoomSelectionReady : !!diskSize) &&
    (!isSteam || !!steamLibraries?.length)

  const haveSDL = sdls.length > 0
  const hasDlcs = DLCList.length > 0
  const hasWine = Boolean(wineSelector)
  const installTabs = getVisibleInstallTabs({
    hasComponents: haveSDL,
    hasDlcs,
    hasWine
  })

  useEffect(() => {
    if (!installTabs.includes(activeTab)) {
      setActiveTab('installation')
    }
  }, [activeTab, installTabs])

  // Hand the install tabs to the controller when the dialog opens with one in
  // use. Focus may sit on the close button, so seed the tablist instead of
  // moving focus: the first L2/R2 works and the hint shows right away.
  useEffect(() => {
    if (installTabs.length <= 1 || !isUsingGamepad()) return

    const frame = requestAnimationFrame(() => {
      const tablist = document.querySelector<HTMLElement>(
        '.InstallModal__tabs[role="tablist"]'
      )
      if (!tablist) return

      rememberGamepadTabListForFocus(tablist)
      window.dispatchEvent(new Event(GAMEPAD_TABLIST_EVENT))
    })

    return () => cancelAnimationFrame(frame)
  }, [installTabs.length])

  const changeTab = (value: InstallTab) => {
    setActiveTab(value)
    panelAreaRef.current?.scrollTo({ top: 0 })
  }

  const tabLabels: Record<InstallTab, string> = {
    installation: t('install.tabs.installation'),
    components: t('install.tabs.components'),
    dlcs: t('install.tabs.dlcs'),
    wine: t('install.tabs.wine')
  }

  const tabItems: Array<TabItem<InstallTab>> = installTabs.map((value) => ({
    value,
    label: tabLabels[value]
  }))

  const sizeChip = (SizeIcon: LucideIcon, label: string, value: string) => (
    <div className="InstallModal__size">
      <SizeIcon className="InstallModal__sizeIcon" />
      <div className="InstallModal__sizeLabel">{label}:</div>
      <div className="InstallModal__sizeValue">{value}</div>
    </div>
  )
  const loadingChip = (label: string) => (
    <div className="InstallModal__size">
      <LoaderCircle className="InstallModal__sizeIcon lucide-spin" />
      {label}...
    </div>
  )

  const sizeChips = (
    <>
      {downloadSize
        ? sizeChip(Download, t('game.downloadSize'), downloadSize)
        : loadingChip(t('game.getting-download-size'))}
      {!isZoom &&
        (downloadSize
          ? sizeChip(HardDrive, t('game.installSize'), size(diskSize))
          : loadingChip(t('game.getting-install-size')))}
      {isResuming &&
        sizeChip(
          LoaderCircle,
          t('status.totalDownloaded'),
          `${getProgress(previousProgress)}%`
        )}
    </>
  )

  const installationContent = (
    <>
      {platformSelection}
      {languages.length > 1 && (
        <GameLanguageSelector
          installLanguage={installLanguage}
          setInstallLanguage={setInstallLanguage}
          installLanguages={languages}
          languageLocales={languageLocales}
        />
      )}

      {isSteam ? (
        steamLibraries && (
          <SteamLibrarySelector
            libraries={steamLibraries}
            selectedPath={installPath}
            onChange={setInstallPath}
            emptyMessage={steamEmptyMessage}
            emptyActions={steamEmptyActions}
          />
        )
      ) : (
        <PathSelectionBox
          type="directory"
          onPathChange={setInstallPath}
          path={installPath}
          placeholder={getDefaultInstallPath()}
          pathDialogTitle={t('install.path')}
          pathDialogDefaultPath={getDefaultInstallPath()}
          htmlId="setinstallpath"
          label={t('install.path')}
          noDeleteButton
          afterInput={
            downloadSize && space ? (
              <span className="smallInputInfo">
                {validPath && validFlatpakPath && (
                  <>
                    {t('install.disk-space-left')}:{' '}
                    <strong>{space.message}</strong>
                    {!notEnoughDiskSpace && (
                      <>
                        {' - '}
                        {t('install.space-after-install')}
                        {': '}
                        <strong>{size(space.free - spaceNeeded)}</strong>
                      </>
                    )}
                  </>
                )}
                {!validPath && (
                  <span className="warning">
                    {t('install.path-not-writtable')}
                  </span>
                )}
                {validPath && !validFlatpakPath && (
                  <span className="error">
                    {t('install.flatpak-path-not-writtable')}
                  </span>
                )}
                {validPath && notEnoughDiskSpace && (
                  <span className="warning">
                    {' ('}
                    {t('install.not-enough-disk-space')})
                  </span>
                )}
              </span>
            ) : null
          }
        />
      )}

      {platformToInstall !== 'linux' && branches.length > 1 && (
        <div>
          <BranchSelector
            appName={gameInfo.app_name}
            branches={branches}
            branch={branch}
            setBranch={(value) => {
              setBranch(value)
              // The chosen version belongs to the branch before
              setSelectedBuild(undefined)
            }}
            savedBranchPassword={savedBranchPassword}
            onPasswordChange={setSavedBranchPassword}
          />
        </div>
      )}

      {platformToInstall !== 'linux' && !!gameBuilds.length && (
        <div>
          <BuildSelector
            gameBuilds={gameBuilds}
            selectedBuild={selectedBuild}
            setSelectedBuild={setSelectedBuild}
          />
        </div>
      )}

      {isZoom &&
        (zoomCollectionsStatus !== 'ready' ||
          shouldShowZoomCollections(zoomFiles)) && (
          <ZoomCollections
            files={zoomFiles}
            selectedIds={selectedZoomFiles}
            status={zoomCollectionsStatus}
            error={zoomFilesError}
            onToggle={handleZoomFileToggle}
            onRetry={() => setZoomRetryKey((key) => key + 1)}
            canChangePlatform={availablePlatforms.length > 1}
            onChangePlatform={focusPlatformPicker}
            onClose={backdropClick}
          />
        )}
    </>
  )

  const componentsContent = (
    <SettingsCard title={t('sdl.title')}>
      {sdls.map((sdl: SelectiveDownload, idx: number) => (
        <ToggleSwitch
          key={sdl.name}
          htmlId={`sdls-${idx}`}
          title={
            sdl.required
              ? `${sdl.name} (${t('install.components.required')})`
              : sdl.name
          }
          description={sdl.description}
          value={!!sdl.required || !!selectedSdls[getSdlKey(sdl)]}
          disabled={sdl.required}
          handleChange={(e) => {
            const { checked } = e.target
            setSelectedSdls((current) => ({
              ...current,
              [getSdlKey(sdl)]: checked
            }))
          }}
        />
      ))}
    </SettingsCard>
  )

  return (
    <>
      <ModalHeader
        meta={<div className="InstallModal__sizes">{sizeChips}</div>}
      >
        {gameInfo.title || '...'}
        <PlatformIcons platforms={availablePlatforms} />
      </ModalHeader>
      <Anticheat
        anticheatInfo={anticheatInfo}
        compact
        appName={gameInfo.app_name}
        runner={gameInfo.runner}
      />
      <ModalContent className="InstallModal__content">
        {installTabs.length > 1 && (
          <Tabs
            items={tabItems}
            value={activeTab}
            onChange={changeTab}
            aria-label={t('install.tabs.ariaLabel')}
            idPrefix="install-tab"
            className="InstallModal__tabs"
            gamepadNavigation
          />
        )}
        <div className="InstallModal__panelArea" ref={panelAreaRef}>
          {installTabs.length > 1 ? (
            <TabPanel
              value={activeTab}
              idPrefix="install-tab"
              index="installation"
            >
              {installationContent}
            </TabPanel>
          ) : (
            installationContent
          )}
          {haveSDL && (
            <TabPanel
              value={activeTab}
              idPrefix="install-tab"
              index="components"
            >
              {componentsContent}
            </TabPanel>
          )}
          {hasDlcs && (
            <TabPanel value={activeTab} idPrefix="install-tab" index="dlcs">
              <DLCDownloadListing
                DLCList={DLCList}
                dlcsToInstall={dlcsToInstall}
                setDlcsToInstall={setDlcsToInstall}
                dlcSizes={dlcSizes}
              />
            </TabPanel>
          )}
          {hasWine && (
            <TabPanel
              value={activeTab}
              idPrefix="install-tab"
              index="wine"
              keepMounted
            >
              {wineSelector}
            </TabPanel>
          )}
        </div>
      </ModalContent>
      {zoomSelectionHint && (
        <p
          className="InstallModal__zoomHint"
          id="zoom-select-hint"
          aria-live="polite"
        >
          {zoomSelectionHint}
        </p>
      )}
      <ModalFooter>
        <Button
          onClick={() => void handleInstall()}
          disabled={!readyToInstall}
          aria-describedby={zoomSelectionHint ? 'zoom-select-hint' : undefined}
          icon={
            showInstallSpinner ? <LoaderCircle className="lucide-spin" /> : null
          }
        >
          {getInstallLabel()}
        </Button>
        {!isSteam && (
          <Button variant="secondary" onClick={handleSwitchToImport}>
            {t('button.import')}
          </Button>
        )}
      </ModalFooter>
    </>
  )
}
