import { useContext, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Download, RotateCcw, Upload } from 'lucide-react'

import {
  Alert,
  Button,
  Icon,
  PathSelectionBox,
  SettingRow,
  SettingsCard
} from 'frontend/components/UI'
import { Checkbox } from 'frontend/components/UI/fields'
import { HeroicImportDialog } from 'frontend/components/UI/HeroicImport'
import ImportExportWizard from 'frontend/components/UI/ImportExportWizard'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  ALL_STAGES,
  stageLabels,
  timestampedBackupName
} from 'frontend/components/UI/ImportExportWizard/steps'

import type {
  BackupApplyResult,
  BackupStageId,
  BackupExportResult,
  BackupRollbackSnapshot
} from 'common/types/importExport'

interface ImportExportNavState {
  openImport?: boolean
}

export default function ImportExportSettings() {
  const { t } = useTranslation()
  const { showDialogModal } = useContext(ContextProvider)
  const location = useLocation()
  const navigate = useNavigate()
  const [openImportFromNav] = useState(() =>
    Boolean((location.state as ImportExportNavState | null)?.openImport)
  )

  const [selectedStages, setSelectedStages] = useState<Set<BackupStageId>>(
    new Set(ALL_STAGES)
  )
  const [outputDir, setOutputDir] = useState('')
  const [outputName, setOutputName] = useState(timestampedBackupName())
  const [exportInFlight, setExportInFlight] = useState(false)
  const [exportResult, setExportResult] = useState<BackupExportResult | null>(
    null
  )

  const [heroicFolders, setHeroicFolders] = useState<string[]>([])
  const [isHeroicOpen, setIsHeroicOpen] = useState(false)

  const [wizardOpen, setWizardOpen] = useState(openImportFromNav)

  const [rollbackSnapshot, setRollbackSnapshot] =
    useState<BackupRollbackSnapshot | null>(null)
  const [rollbackInFlight, setRollbackInFlight] = useState(false)
  const [rollbackResult, setRollbackResult] =
    useState<BackupApplyResult | null>(null)

  useEffect(() => {
    refreshRollback().catch(() => null)
    void window.api
      .findHeroic(false)
      .then(({ folders }) => setHeroicFolders(folders))
    window.api
      .getHomeDir()
      .then(setOutputDir)
      .catch(() => null)
  }, [])

  useEffect(() => {
    if (openImportFromNav) {
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [openImportFromNav, navigate, location.pathname])

  async function refreshRollback() {
    setRollbackSnapshot(await window.api.getRollbackSnapshot())
  }

  function toggleStage(stage: BackupStageId) {
    setSelectedStages((prev) => {
      const next = new Set(prev)
      if (next.has(stage)) next.delete(stage)
      else next.add(stage)
      return next
    })
  }

  async function runExport() {
    if (!outputDir) return
    setExportInFlight(true)
    setExportResult(null)
    try {
      const sep = outputDir.includes('\\') ? '\\' : '/'
      const dir = outputDir.endsWith(sep) ? outputDir.slice(0, -1) : outputDir
      const finalPath = `${dir}${sep}${outputName}`
      const result = await window.api.exportBackup({
        outputPath: finalPath,
        stages: Array.from(selectedStages)
      })
      setExportResult(result)
      // Refresh the auto-generated filename for the next export
      setOutputName(timestampedBackupName())
    } catch (err) {
      setExportResult({ success: false, error: String(err) })
    } finally {
      setExportInFlight(false)
    }
  }

  function confirmRollback() {
    showDialogModal({
      title: t('import-export.rollback.confirm-title'),
      message: t('import-export.rollback.confirm-message'),
      buttons: [
        { text: t('box.yes'), onClick: () => void runRollback() },
        { text: t('box.no') }
      ]
    })
  }

  async function runRollback() {
    setRollbackInFlight(true)
    setRollbackResult(null)
    try {
      const result = await window.api.rollbackBackup()
      setRollbackResult(result)
      if (result.ok) setRollbackSnapshot(null)
    } catch (err) {
      setRollbackResult({
        ok: false,
        stages: [],
        gamesQueuedForDownload: [],
        wineVersionsQueuedForDownload: [],
        warnings: [],
        errors: [String(err)]
      })
    } finally {
      setRollbackInFlight(false)
    }
  }

  return (
    <div className="settingsSections">
      <SettingsCard
        glyph={Download}
        title={t('import-export.export.title')}
        description={t('import-export.export.hint')}
        meta={t('import-export.export.summary', {
          count: selectedStages.size,
          total: ALL_STAGES.length
        })}
      >
        {ALL_STAGES.map((stage) => (
          <SettingRow
            key={stage}
            label={stageLabels(t)[stage]}
            htmlFor={`ie-export-${stage}`}
          >
            <Checkbox
              id={`ie-export-${stage}`}
              checked={selectedStages.has(stage)}
              onChange={() => toggleStage(stage)}
            />
          </SettingRow>
        ))}

        <PathSelectionBox
          htmlId="ie-export-dir"
          type="directory"
          label={t('import-export.export.output')}
          path={outputDir}
          onPathChange={setOutputDir}
          pathDialogTitle={t('import-export.export.pickDir')}
          pathDialogDefaultPath={outputDir}
          placeholder={t('import-export.export.output-placeholder')}
          noDeleteButton
        />

        <SettingRow
          label={t('import-export.export.filename')}
          description={outputName}
        >
          <Button
            variant="primary"
            disabled={exportInFlight || selectedStages.size === 0 || !outputDir}
            onClick={runExport}
          >
            {exportInFlight
              ? t('import-export.export.running')
              : t('import-export.export.run')}
          </Button>
        </SettingRow>

        {exportResult?.success && (
          <Alert variant="success">
            {t('import-export.export.done')}&nbsp;
            <code>{exportResult.path}</code>
          </Alert>
        )}
        {exportResult && !exportResult.success && (
          <Alert variant="error">
            {t('import-export.export.failed')}: {exportResult.error}
          </Alert>
        )}
      </SettingsCard>

      <SettingsCard glyph={Upload} title={t('import-export.import.title')}>
        <SettingRow
          label={t('import-export.import.row')}
          description={t('import-export.import.hint')}
        >
          <Button variant="primary" onClick={() => setWizardOpen(true)}>
            {t('import-export.import.open')}
          </Button>
        </SettingRow>

        <SettingRow
          label={t('import-export.heroic.title')}
          description={
            heroicFolders.length
              ? heroicFolders.join('\n')
              : t('import-export.heroic.none')
          }
        >
          <Button
            variant="primary"
            disabled={!heroicFolders.length}
            onClick={() => setIsHeroicOpen(true)}
          >
            {t('import-export.heroic.import')}
          </Button>
        </SettingRow>

        {rollbackSnapshot && (
          <SettingRow
            label={t('import-export.rollback.run')}
            description={
              <>
                {t('import-export.rollback.hint')}
                <span className="fieldCaption">
                  <span className="fieldCaption__label">
                    {t('import-export.rollback.saved')}
                  </span>
                  <span className="fieldCaption__value">
                    {new Date(rollbackSnapshot.createdAt).toLocaleString()}
                  </span>
                </span>
              </>
            }
          >
            <Button
              variant="dangerSubtle"
              icon={<Icon glyph={RotateCcw} size="md" />}
              onClick={confirmRollback}
              disabled={rollbackInFlight}
            >
              {rollbackInFlight
                ? t('import-export.rollback.running')
                : t('import-export.rollback.run')}
            </Button>
          </SettingRow>
        )}

        {rollbackResult?.ok && (
          <Alert variant="success">{t('import-export.rollback.done')}</Alert>
        )}
        {rollbackResult && !rollbackResult.ok && (
          <Alert variant="error">
            {t('import-export.rollback.failed')}:{' '}
            {rollbackResult.errors.join(', ')}
          </Alert>
        )}
      </SettingsCard>

      {isHeroicOpen && (
        <HeroicImportDialog
          folders={heroicFolders}
          isImported={false}
          onClose={() => setIsHeroicOpen(false)}
        />
      )}

      <ImportExportWizard
        open={wizardOpen}
        onClose={async () => {
          setWizardOpen(false)
          await refreshRollback()
        }}
      />
    </div>
  )
}
