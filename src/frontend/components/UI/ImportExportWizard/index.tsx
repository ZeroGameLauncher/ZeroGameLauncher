import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Modal,
  ModalContent,
  ModalFooter,
  ModalHeader
} from 'frontend/components/UI/Modal'
import { Button, Stepper } from 'frontend/components/UI'
import ContextProvider from 'frontend/state/ContextProvider'

import type {
  BackupApplyResult,
  BackupStageId,
  BackupValidationReport,
  PerGamePathOverride
} from 'common/types/importExport'

import {
  downloadableVersions,
  StepCredentials,
  StepDone,
  StepGlobalSettings,
  StepLibrarySystem,
  StepPerGame,
  StepPickFile,
  StepSummary,
  type ImportChoices,
  type WineProgress
} from './steps'

const LAST_STEP = 6

interface Props {
  open: boolean
  onClose: () => void
}

/** Mounted only while open, so every import starts from scratch */
export default function ImportExportWizard({ open, onClose }: Props) {
  return open ? <Wizard onClose={onClose} /> : null
}

const defaultChoices = (validation: BackupValidationReport): ImportChoices => ({
  globalSettings: true,
  overwriteGlobal: false,
  categories: true,
  playtime: true,
  apps: new Set(validation.perGameAppNames),
  credentials: Object.fromEntries(
    validation.credentials.map(({ runner, present }) => [runner, present])
  ),
  prefixes: {},
  downloadMissing: true,
  downloads: new Set(
    validation.pathIssues
      .filter(({ installBroken }) => installBroken)
      .map(({ appName }) => appName)
  ),
  wineVersions: downloadableVersions(validation)
})

function isIncluded(stage: BackupStageId, choices: ImportChoices) {
  switch (stage) {
    case 'globalSettings':
    case 'categories':
    case 'playtime':
      return choices[stage]
    case 'credentials':
      return Object.values(choices.credentials).some(Boolean)
    case 'perGameSettings':
      return choices.apps.size > 0
    default:
      return true
  }
}

const getOverrides = (
  { pathIssues }: BackupValidationReport,
  { downloadMissing, downloads, prefixes }: ImportChoices
) =>
  pathIssues.map(
    ({ appName }): PerGamePathOverride => ({
      appName,
      installAfterImport: downloadMissing && downloads.has(appName),
      prefixPath: prefixes[appName] || undefined,
      useDefaultPrefix: prefixes[appName] === ''
    })
  )

/** Undefined once every version of Wine and Proton is installed */
function useWineProgress(result?: BackupApplyResult): WineProgress | undefined {
  const [progress, setProgress] = useState<WineProgress>()
  const total = result?.wineVersionsQueuedForDownload.length ?? 0

  useEffect(() => {
    if (!total) return undefined
    const off = window.api.onWineImportProgress((_e, now) => setProgress(now))
    // It may have finished before this listened
    void window.api
      .getWineImportProgress()
      .then((now) => setProgress((known) => known ?? now))
    return off
  }, [total])

  const current = progress ?? { total, completed: 0 }
  return current.completed < current.total ? current : undefined
}

function Wizard({ onClose }: Pick<Props, 'onClose'>) {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)

  const [step, setStep] = useState(0)
  const [filePath, setFilePath] = useState('')
  const [validation, setValidation] = useState<BackupValidationReport>()
  const [choices, setChoices] = useState<ImportChoices>()
  const [validating, setValidating] = useState(false)
  const [validateError, setValidateError] = useState<string>()

  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<BackupApplyResult>()
  const wineProgress = useWineProgress(result)

  async function pickBackupFile(path: string) {
    setFilePath(path)
    setValidating(true)
    setValidateError(undefined)
    setValidation(undefined)
    try {
      const report = await window.api.validateBackup(path)
      if (report.ok) {
        setValidation(report)
        setChoices(defaultChoices(report))
        setStep(1)
      } else {
        setValidateError(
          report.errors.join('; ') || t('import-export.invalid-backup')
        )
      }
    } catch (err) {
      setValidateError(String(err))
    } finally {
      setValidating(false)
    }
  }

  // Once applied there is no way back, unless it failed
  const isLocked = applying || (step === LAST_STEP && result?.ok !== false)

  const canSelect = (target: number) =>
    !isLocked && target <= step && (!!validation || target === 0)

  async function applyBackup() {
    if (!validation || !choices) return
    setApplying(true)
    try {
      setResult(
        await window.api.applyBackup({
          sourcePath: filePath,
          stages: validation.manifest.stages.filter((stage) =>
            isIncluded(stage, choices)
          ),
          overwriteGlobalSettings: choices.overwriteGlobal,
          includedAppNames: [...choices.apps],
          includedCredentials: choices.credentials,
          perGameOverrides: getOverrides(validation, choices),
          includedWineVersions: [...choices.wineVersions]
        })
      )
    } catch (err) {
      setResult({
        ok: false,
        stages: [],
        gamesQueuedForDownload: [],
        wineVersionsQueuedForDownload: [],
        warnings: [],
        errors: [String(err)]
      })
    } finally {
      setStep(LAST_STEP)
      setApplying(false)
    }
  }

  const isBusy = !!wineProgress || applying
  const props = validation &&
    choices && {
      validation,
      choices,
      update: (change: Partial<ImportChoices>) =>
        setChoices({ ...choices, ...change })
    }

  return (
    <Modal
      className="ImportExportWizard"
      size="lg"
      onClose={() => (isBusy ? false : onClose())}
      showCloseButton={!isBusy}
      disableBackdropClose
    >
      <ModalHeader>{t('import-export.wizard-title')}</ModalHeader>

      <ModalContent className="ImportExportWizard__body">
        <Stepper
          activeStep={step}
          steps={[
            { title: t('import-export.steps.pick-file') },
            { title: t('import-export.steps.summary') },
            { title: t('import-export.steps.global-settings') },
            { title: t('import-export.steps.per-game') },
            { title: t('import-export.steps.credentials') },
            { title: t('import-export.steps.library-system') },
            { title: t('import-export.steps.done') }
          ]}
          canSelect={canSelect}
          onSelect={setStep}
        />
        <div key={step} className="ImportExportWizard__stepContent">
          {step === 0 && (
            <StepPickFile
              filePath={filePath}
              onPick={(path) => void pickBackupFile(path)}
              validating={validating}
              error={validateError}
            />
          )}
          {props && step === 1 && (
            <StepSummary {...props} currentPlatform={platform} />
          )}
          {props && step === 2 && <StepGlobalSettings {...props} />}
          {props && step === 3 && <StepPerGame {...props} />}
          {props && step === 4 && <StepCredentials {...props} />}
          {props && step === 5 && <StepLibrarySystem {...props} />}
          {step === LAST_STEP && result && (
            <StepDone result={result} wineProgress={wineProgress} />
          )}
        </div>
      </ModalContent>

      <ModalFooter>
        <div className="ImportExportWizard__footer">
          <Button
            variant="secondary"
            onClick={() => setStep(step - 1)}
            disabled={step === 0 || isLocked}
          >
            {t('import-export.back')}
          </Button>
          {step < LAST_STEP - 1 && (
            <Button
              variant="primary"
              disabled={!validation || validating}
              onClick={() => setStep(step + 1)}
            >
              {t('import-export.next')}
            </Button>
          )}
          {step === LAST_STEP - 1 && (
            <Button variant="primary" onClick={applyBackup} disabled={applying}>
              {applying
                ? t('import-export.applying')
                : t('import-export.apply')}
            </Button>
          )}
          {step === LAST_STEP && (
            <Button
              variant="primary"
              onClick={onClose}
              disabled={!!wineProgress}
              title={
                wineProgress
                  ? t('import-export.step7.wine-busy-hint')
                  : undefined
              }
            >
              {t('import-export.close')}
            </Button>
          )}
        </div>
      </ModalFooter>
    </Modal>
  )
}
