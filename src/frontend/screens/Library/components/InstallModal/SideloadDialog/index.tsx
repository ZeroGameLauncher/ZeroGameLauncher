import {
  InstallPlatform,
  WineInstallation,
  GameInfo,
  GameSettings,
  EnviromentVariable
} from 'common/types'
import {
  getSideloadPresetAppName,
  getSideloadPresetText,
  type SideloadPreset,
  type SideloadPresetPlatform
} from 'common/sideload_presets'
import { ModalContent, ModalFooter } from 'frontend/components/UI/Modal'
import Button from 'frontend/components/UI/Button'
import {
  Alert,
  Stepper,
  StepperStep,
  ToggleSwitch
} from 'frontend/components/UI'
import { PlatformGlyph } from 'frontend/components/UI/basics'
import { getGameInfo, getGameSettings, writeConfig } from 'frontend/helpers'
import { isLink } from 'common/utils'
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { AvailablePlatforms } from '..'
import fallbackImage from 'frontend/assets/fallback_card.png'
import ContextProvider from 'frontend/state/ContextProvider'
import MetadataStep from './steps/MetadataStep'
import InstallationStep from './steps/InstallationStep'
import FinishStep from './steps/FinishStep'
import ImagesStep from './steps/ImagesStep'
import PresetInstallStep, {
  type PresetInstallPhase
} from './steps/PresetInstallStep'
import { askToLeaveInstaller } from '../PresetPicker'
import SideloadAdvanced from '../SideloadAdvanced'
import Winetricks from 'frontend/components/UI/Winetricks'

type Props = {
  availablePlatforms: AvailablePlatforms
  winePrefix: string
  crossoverBottle: string
  wineVersion: WineInstallation | undefined
  wineSelectionValid: boolean
  platformToInstall: InstallPlatform
  platformSelection: React.ReactNode
  wineSelector?: React.ReactNode
  backdropClick: () => void
  appName?: string
  title: string
  setTitle: (title: string) => void
  preset?: SideloadPreset
  onBackToPresets?: () => void
  /** While an installer runs */
  onBusyChange?: (busy: boolean) => void
  /** Where an edit has its button to save */
  finishSlot?: HTMLElement | null
}

type SupportedSteps = 'meta' | 'images' | 'compat' | 'install' | 'finish'

const ALL_FILES = { name: 'All', extensions: ['*'] }
const OTHER_BINARIES = {
  name: 'Other Binaries',
  extensions: ['sh', 'py', 'bin']
}

function fileFilters(platform: InstallPlatform) {
  switch (platform) {
    case 'Windows':
    case 'windows':
    case 'Win32':
      return [
        { name: 'Executables', extensions: ['exe', 'msi'] },
        { name: 'Scripts', extensions: ['bat'] },
        ALL_FILES
      ]
    case 'linux':
      return [
        { name: 'AppImages', extensions: ['AppImage'] },
        OTHER_BINARIES,
        ALL_FILES
      ]
    case 'osx':
    case 'Mac':
      return [{ name: 'Apps', extensions: ['App'] }, OTHER_BINARIES, ALL_FILES]
    default:
      return []
  }
}

export default function SideloadDialog({
  availablePlatforms,
  backdropClick,
  winePrefix,
  crossoverBottle,
  wineVersion,
  wineSelectionValid,
  platformToInstall,
  platformSelection,
  wineSelector,
  appName,
  title,
  setTitle,
  preset,
  onBackToPresets,
  onBusyChange,
  finishSlot
}: Props) {
  const { t } = useTranslation('gamepage')
  const navigate = useNavigate()
  const [activeStep, setActiveStep] = useState(0)
  const [selectedExe, setSelectedExe] = useState('')
  const [gameUrl, setGameUrl] = useState('')
  const [customUserAgent, setCustomUserAgent] = useState('')
  const [launchFullScreen, setLaunchFullScreen] = useState(false)
  const [imageUrl, setImageUrl] = useState('')
  const [heroUrl, setHeroUrl] = useState('')
  const [app_name] = useState(() =>
    preset
      ? getSideloadPresetAppName(preset)
      : appName || crypto.randomUUID().replaceAll('-', '')
  )
  const [runningSetup, setRunningSetup] = useState(false)
  const [gameInfo, setGameInfo] = useState<Partial<GameInfo>>({})
  const [addingApp, setAddingApp] = useState(false)
  const [hasSgdbKey, setHasSgdbKey] = useState(false)
  const [environmentOptions, setEnvironmentOptions] = useState<
    EnviromentVariable[]
  >([])
  const [umuGameId, setUmuGameId] = useState('')
  const [winetricksOpen, setWinetricksOpen] = useState(false)
  const [presetPhase, setPresetPhase] = useState<PresetInstallPhase>('idle')
  const [installSilently, setInstallSilently] = useState(true)
  const [presetDownloadProgress, setPresetDownloadProgress] = useState(0)
  const [presetError, setPresetError] = useState('')
  const editMode = Boolean(appName)
  // An edit keeps the Wine setup the app was added with, and the dialog has no
  // Wine selector for it, so the pick made during an install is not required.
  const wineReady = editMode || wineSelectionValid
  const presetStarted = useRef(false)
  const presetRunId = useRef(0)
  const installSubmitted = useRef(false)

  const { platform, showDialogModal } = useContext(ContextProvider)

  const appPlatform = gameInfo.install?.platform || platformToInstall
  const isPage = appPlatform === 'Browser'
  const activePresetId = preset?.id
  const presetText = preset ? getSideloadPresetText(t, preset) : undefined

  // Only write per-game values the user explicitly set. Empty values must
  // inherit the global configuration instead of freezing it.
  const perGameSettings = {
    winePrefix,
    wineVersion,
    wineCrossoverBottle: crossoverBottle,
    ...(environmentOptions.length
      ? { enviromentOptions: environmentOptions }
      : {}),
    ...(umuGameId.trim() ? { umuGameId } : {})
  }

  /** Stores the Wine setup and returns all settings to run something with */
  const saveSettings = async () => {
    const settings = await getGameSettings(app_name, 'sideload')
    if (!settings) return
    const own = {
      ...perGameSettings,
      wineVersion: wineVersion || settings.wineVersion
    }
    const config: Partial<GameSettings> = { ...settings }
    delete config.enviromentOptions
    delete config.umuGameId
    await writeConfig({ appName: app_name, config: { ...config, ...own } })
    return { ...settings, ...own }
  }

  useEffect(() => {
    void window.api.steamgriddb.hasApiKey().then(setHasSgdbKey)

    if (appName) {
      void getGameInfo(appName, 'sideload').then((info) => {
        if (!info || info.runner !== 'sideload') {
          return
        }
        setGameInfo(info)
        const {
          art_cover,
          art_square,
          install: { executable },
          launchUrl,
          title,
          browserUrl,
          customUserAgent,
          launchFullScreen
        } = info

        setSelectedExe(executable || launchUrl || '')
        setGameUrl(browserUrl ?? '')
        setCustomUserAgent(customUserAgent ?? '')
        setLaunchFullScreen(launchFullScreen ?? false)
        setTitle(title)
        setImageUrl(art_square || '')
        setHeroUrl(art_cover && art_cover !== art_square ? art_cover : '')
      })
      return
    }

    if (preset?.web) {
      setGameUrl(preset.web.url)
      setLaunchFullScreen(preset.web.launchFullScreen ?? false)
    }
    // Only run on mount: the dialog is remounted for every new app/preset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!activePresetId || appName) {
      return
    }

    let active = true
    window.api
      .getSideloadPresetArtwork(activePresetId)
      .then(({ square, hero }) => {
        if (!active) {
          return
        }
        setImageUrl(square)
        setHeroUrl(hero)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [activePresetId, appName])

  useEffect(() => {
    if (!activePresetId) {
      return
    }

    return window.api.onPresetDownloadProgress((_, { presetId, progress }) => {
      if (presetId === activePresetId) {
        setPresetDownloadProgress(progress)
      }
    })
  }, [activePresetId])

  useEffect(
    () => () => {
      // Invalidate any download/install chain that is still in flight when
      // the dialog closes.
      presetRunId.current++
    },
    []
  )

  const suggestedTitle = useRef(t('sideload.field.title'))
  const suggestTitle = (name: string) => {
    if (title && title !== suggestedTitle.current) return
    suggestedTitle.current = name
    setTitle(name)
  }

  async function handleInstall(): Promise<void> {
    if (addingApp || installSubmitted.current) return
    if (!wineReady) return

    installSubmitted.current = true
    setAddingApp(true)
    // What was entered for another platform is left out, a page would open
    // instead of the program. Paths copied in Windows have quotes around them.
    const target = isPage ? '' : selectedExe.trim().replace(/^"(.*)"$/, '$1')
    window.api.addNewApp({
      runner: 'sideload',
      app_name,
      title: title.trim(),
      install: {
        executable: isLink(target) ? undefined : target,
        platform: gameInfo.install?.platform ?? platformToInstall
      },
      launchUrl: isLink(target) ? target : undefined,
      art_cover: heroUrl || imageUrl || fallbackImage,
      is_installed: true,
      art_square: imageUrl || heroUrl || fallbackImage,
      canRunOffline: true,
      browserUrl: isPage ? gameUrl : undefined,
      customUserAgent,
      launchFullScreen,
      presetId: preset?.id
    })

    if (!editMode) {
      await window.api
        .writeConfig({ appName: app_name, config: perGameSettings })
        .catch((error) =>
          window.api.logError(`Could not save the settings: ${error}`)
        )
    }

    setAddingApp(false)

    const openGamePage = async (state: object = {}) => {
      const info = await window.api.getGameInfo(app_name, 'sideload')
      if (info) {
        void navigate(`/gamepage/sideload/${app_name}`, {
          state: { gameInfo: info, ...state }
        })
      }
    }

    // When a launcher preset is added, check right away whether the prefix
    // already contains games. If it does, take the user to the launcher page
    // with the scan dialog open; if not, just close without an empty dialog.
    const isLauncher = !editMode && preset?.kind === 'launcher'
    try {
      const hasGames =
        isLauncher &&
        !!(await window.api.scanSideloadPresetGames(preset.id)).games.length
      backdropClick()
      if (hasGames) await openGamePage({ autoScanGames: true })
      else if (!editMode && !preset) await openGamePage()
    } catch (error) {
      window.api.logError(String(error))
      if (isLauncher) backdropClick()
    }
  }

  const handleRunExe = async () => {
    const path = await window.api.openDialog({
      buttonLabel: t('box.select.button'),
      properties: ['openFile'],
      title: t('box.runexe.title'),
      filters: fileFilters(appPlatform)
    })
    if (!path) return
    setRunningSetup(true)
    try {
      const gameSettings = await saveSettings()
      if (!gameSettings) return
      await window.api.runWineCommand({
        commandParts: [path],
        wait: true,
        protonVerb: 'run',
        gameSettings,
        logToApp: { appName: app_name, runner: 'sideload' }
      })
      handleNextStepClick()
    } catch (error) {
      console.log('finished with error', error)
    } finally {
      setRunningSetup(false)
    }
  }

  async function detectAndContinue() {
    if (!preset) {
      return
    }

    const runId = presetRunId.current
    setPresetPhase('detecting')
    const executable = await window.api
      .detectSideloadPresetExecutable(preset.id)
      .catch((error) => {
        window.api.logError(`Could not look for the launcher: ${error}`)
        return undefined
      })
    // Cancelled in the meantime
    if (presetRunId.current !== runId) return

    if (executable) {
      setSelectedExe(executable)
      setPresetPhase('done')
      goToStep('finish')
      return
    }

    setPresetError('not-found')
    setPresetPhase('error')
  }

  async function startPresetInstall(silent = installSilently) {
    if (!preset?.launcher) {
      return
    }
    presetStarted.current = true
    const runId = ++presetRunId.current
    const isStale = () => presetRunId.current !== runId
    setPresetError('')
    setPresetDownloadProgress(0)
    setPresetPhase('downloading')
    try {
      await window.api.downloadSideloadPresetInstaller(preset.id)
      if (isStale()) return

      // Windows installers run natively, so no Wine settings are needed there.
      if (platform !== 'win32' && !(await saveSettings())) {
        throw new Error('Missing game settings')
      }
      if (isStale()) return

      setPresetPhase('running')
      const result = await window.api.runSideloadPresetInstaller(
        preset.id,
        silent
      )
      if (isStale()) return
      if (result.status === 'error') {
        throw new Error(result.error ?? 'installer-failed')
      }
      await detectAndContinue()
    } catch (error) {
      if (isStale()) return
      setPresetError(String(error))
      setPresetPhase('error')
    }
  }

  function handlePresetContinue() {
    presetRunId.current++
    void detectAndContinue()
  }

  function handlePresetRetryInteractive() {
    setInstallSilently(false)
    void startPresetInstall(false)
  }

  async function handleOpenWinetricks() {
    if (app_name && (await saveSettings())) setWinetricksOpen(true)
  }

  const platformIcon = () =>
    availablePlatforms.some((p) => p.value === appPlatform) && (
      <PlatformGlyph
        className="InstallModal__platformIcon"
        platform={appPlatform}
      />
    )

  const shouldShowRunExe = platform !== 'win32' && appPlatform === 'Windows'

  const stepInfo: Record<SupportedSteps, StepperStep> = {
    meta: {
      title: t('sideload.step.meta'),
      description: t('sideload.step.meta-desc')
    },
    images: {
      title: t('sideload.step.images'),
      description: t('sideload.step.images-desc')
    },
    compat: {
      title: t('sideload.step.compat'),
      description: t('sideload.step.compat-desc')
    },
    install: {
      title: t('sideload.step.install'),
      description: t('sideload.step.install-desc')
    },
    finish: {
      title: t('sideload.step.finish'),
      description: t('sideload.step.finish-desc')
    }
  }

  const presetStepInfo: Record<SupportedSteps, StepperStep> = {
    ...stepInfo,
    compat: {
      title:
        platform === 'win32'
          ? t('sideload.presets.step.install-options')
          : t('sideload.presets.step.setup'),
      description:
        platform === 'win32'
          ? t('sideload.presets.step.install-options-desc')
          : t('sideload.presets.step.setup-desc')
    },
    install: {
      title: t('sideload.presets.step.install'),
      description: t('sideload.presets.step.install-desc')
    },
    finish: {
      title: t('sideload.presets.step.options'),
      description: t('sideload.presets.step.options-desc')
    }
  }

  // Without a Wine setup or an installer to run, everything fits on one page
  const isOnePage = editMode || (platform === 'win32' && !preset)

  const flowSteps = useMemo<SupportedSteps[]>(() => {
    if (isOnePage) return ['finish']
    if (preset) {
      if (preset.kind !== 'launcher') return ['finish']
      return platform !== 'win32' || preset.launcher?.installer.silentArgs
        ? ['compat', 'install', 'finish']
        : ['install', 'finish']
    }
    return shouldShowRunExe
      ? ['meta', 'images', 'compat', 'install', 'finish']
      : ['meta', 'images', 'finish']
  }, [isOnePage, preset, platform, shouldShowRunExe])

  useEffect(() => {
    if (flowSteps[activeStep] === 'install' && !presetStarted.current) {
      void startPresetInstall()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep, flowSteps, preset])

  const lastStepIndex = flowSteps.length - 1

  function goToStep(step: SupportedSteps) {
    const index = flowSteps.indexOf(step)
    if (index !== -1) {
      setActiveStep(index)
    }
  }

  function handlePreviousStepClick() {
    setActiveStep(Math.max(activeStep - 1, 0))
  }

  function handleNextStepClick() {
    if (activeStep === lastStepIndex) {
      void handleInstall()
      return
    }
    // An installer that was skipped can end when another step is open
    setActiveStep((step) => (step === activeStep ? step + 1 : step))
  }

  const metadata = (
    <MetadataStep
      title={title}
      setTitle={setTitle}
      platformSelection={platformSelection}
    />
  )
  const images = (
    <ImagesStep
      title={title}
      backdropClick={backdropClick}
      imageUrl={imageUrl}
      setImageUrl={setImageUrl}
      heroUrl={heroUrl}
      setHeroUrl={setHeroUrl}
      hasSgdbKey={hasSgdbKey}
    />
  )

  function renderDialogContent(step: SupportedSteps) {
    switch (step) {
      case 'meta':
        return metadata
      case 'images':
        return images
      case 'compat':
        return (
          <div className="sideloadCompatForm">
            {preset?.requiresCrossover?.includes(
              platform as SideloadPresetPlatform
            ) && (
              <Alert variant="warning" className="sideloadPresetNote">
                {t('sideload.presets.macos-requires-crossover')}
              </Alert>
            )}
            {preset?.launcher?.installer.silentArgs && (
              <ToggleSwitch
                htmlId="sideload-silent-install"
                title={t('sideload.presets.silent-install.title')}
                description={t('sideload.presets.silent-install.description')}
                value={installSilently}
                handleChange={() => setInstallSilently(!installSilently)}
              />
            )}
            {platform !== 'win32' && (
              <>
                {wineSelector}
                <SideloadAdvanced
                  canRunWinetricks={Boolean(
                    wineVersion && winePrefix && winePrefix !== '...'
                  )}
                  onOpenWinetricks={() => void handleOpenWinetricks()}
                  environmentOptions={environmentOptions}
                  onEnvironmentOptionsChange={setEnvironmentOptions}
                  umuGameId={umuGameId}
                  onUmuGameIdChange={setUmuGameId}
                  showUmuOptions={
                    platform === 'linux' && wineVersion?.type === 'proton'
                  }
                />
              </>
            )}
          </div>
        )
      case 'install':
        if (preset?.launcher) {
          return (
            <PresetInstallStep
              appName={app_name}
              presetTitle={preset.title}
              phase={presetPhase}
              downloadProgress={presetDownloadProgress}
              error={presetError}
              onContinue={handlePresetContinue}
              onRetry={() => void startPresetInstall()}
              onCheckAgain={() => void detectAndContinue()}
              onSelectManually={() => goToStep('finish')}
              onCancel={handleCancelPreset}
              showInstallerNotice={Boolean(
                preset?.installerOpensApp?.includes(
                  platform as SideloadPresetPlatform
                )
              )}
              canRetryInteractive={Boolean(
                preset?.launcher?.installer.silentArgs
              )}
              onRetryInteractive={handlePresetRetryInteractive}
            />
          )
        }
        return (
          <InstallationStep
            appName={app_name}
            title={title}
            runningSetup={runningSetup}
            handleRunExe={handleRunExe}
            onSkip={() => {
              setRunningSetup(false)
              handleNextStepClick()
            }}
          />
        )
      case 'finish':
        return (
          <>
            {isOnePage && metadata}
            {editMode && images}
            {presetText?.note && (
              <Alert variant="info" className="sideloadPresetNote">
                {presetText.note}
              </Alert>
            )}
            {preset?.kind === 'launcher' && (
              <Alert variant="info" className="sideloadPresetNote">
                {t('sideload.presets.next-steps', { title: preset.title })}
              </Alert>
            )}
            {preset?.kind === 'launcher' && platform === 'win32' && (
              <Alert variant="warning" className="sideloadPresetNote">
                {t('sideload.presets.scan-platform-note')}
              </Alert>
            )}
            <FinishStep
              appPlatform={appPlatform}
              gameUrl={gameUrl}
              setGameUrl={setGameUrl}
              customUserAgent={customUserAgent}
              setCustomUserAgent={setCustomUserAgent}
              launchFullScreen={launchFullScreen}
              setLaunchFullScreen={setLaunchFullScreen}
              winePrefix={winePrefix}
              wineVersion={wineVersion}
              selectedExe={selectedExe}
              setSelectedExe={setSelectedExe}
              fileFilters={fileFilters}
              suggestTitle={suggestTitle}
              launcherMode={preset?.kind === 'launcher'}
              presetTitle={preset?.title}
            />
            {isOnePage && !editMode && images}
          </>
        )
    }
  }

  // When the executable was already detected, allow going back to Options.
  const showNextButton =
    flowSteps[activeStep] !== 'install' ||
    (preset?.kind === 'launcher' && presetPhase === 'done')

  const noAppEntryPoint = isPage ? !gameUrl : !selectedExe

  const lastStep = lastStepIndex === activeStep

  const presetBusy =
    preset?.kind === 'launcher' &&
    (presetPhase === 'downloading' ||
      presetPhase === 'running' ||
      presetPhase === 'detecting')

  useEffect(() => {
    onBusyChange?.(presetBusy || runningSetup)
  }, [presetBusy, runningSetup, onBusyChange])

  const cancelPresetRun = () => {
    presetRunId.current++
    presetStarted.current = false
    setPresetPhase('idle')
    setPresetError('')
    setPresetDownloadProgress(0)

    if (activeStep > 0) {
      setActiveStep(activeStep - 1)
    } else if (onBackToPresets) {
      onBackToPresets()
    } else {
      backdropClick()
    }
  }

  const handleCancelPreset = () => {
    if (!presetBusy) {
      cancelPresetRun()
      return
    }

    askToLeaveInstaller(t, showDialogModal, cancelPresetRun)
  }

  const presetInstallStep =
    preset?.kind === 'launcher' && flowSteps[activeStep] === 'install'

  const canReturnToPresets = Boolean(
    preset && onBackToPresets && activeStep === 0
  )

  const nextButton = showNextButton && (
    <Button
      size={editMode ? 'sm' : 'md'}
      onClick={handleNextStepClick}
      disabled={
        (lastStep && (noAppEntryPoint || !wineReady || !title.trim())) ||
        addingApp ||
        runningSetup ||
        presetBusy
      }
    >
      {lastStep ? t('button.finish') : t('button.next')}
    </Button>
  )

  return (
    <>
      <ModalContent className="sideloadDialog">
        {flowSteps.length > 1 && (
          <Stepper
            className="sideloadStepper"
            activeStep={activeStep}
            steps={flowSteps.map((step) =>
              preset ? presetStepInfo[step] : stepInfo[step]
            )}
          />
        )}
        <div className="stepContentRenderer">
          {renderDialogContent(flowSteps[activeStep])}
        </div>
      </ModalContent>
      {editMode ? (
        finishSlot && createPortal(nextButton, finishSlot)
      ) : (
        <ModalFooter className="sideload">
          <div className="sideloadFooterMetadata">
            {title}
            {platformIcon()}
          </div>
          <div className="sideloadFooterButtons">
            <Button
              variant="ghost"
              onClick={() => {
                if (presetInstallStep) {
                  handleCancelPreset()
                  return
                }
                if (canReturnToPresets && onBackToPresets) {
                  onBackToPresets()
                  return
                }
                handlePreviousStepClick()
              }}
              disabled={
                addingApp ||
                runningSetup ||
                (activeStep === 0 && !canReturnToPresets)
              }
            >
              {t('button.back')}
            </Button>
            {nextButton}
          </div>
        </ModalFooter>
      )}
      {winetricksOpen && (
        <Winetricks
          appName={app_name}
          runner="sideload"
          onClose={() => setWinetricksOpen(false)}
        />
      )}
    </>
  )
}
