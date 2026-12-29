import { LoaderCircle } from 'lucide-react'

import { PathSelectionBox } from 'frontend/components/UI'
import {
  ModalHeader,
  ModalFooter,
  ModalContent
} from 'frontend/components/UI/Modal'
import Button from 'frontend/components/UI/Button'
import ContextProvider from 'frontend/state/ContextProvider'
import React, { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import {
  type GameDialogProps,
  getDefaultInstallPath,
  PlatformIcons
} from './shared'

export default function ImportDialog({
  backdropClick,
  appName,
  runner,
  platformToInstall,
  availablePlatforms,
  winePrefix,
  wineVersion,
  crossoverBottle,
  children,
  gameInfo
}: GameDialogProps) {
  const { libraryStatus } = useContext(ContextProvider)
  const { t } = useTranslation('gamepage')

  const [importPath, setImportPath] = React.useState('')

  const isImportingThisGame = libraryStatus.some(
    (game) => game.appName === appName && game.status === 'importing'
  )

  const pickFile = platformToInstall === 'Mac'

  async function handleImport() {
    if (!importPath) return

    backdropClick()

    await window.api.importGame({
      appName,
      path: importPath,
      runner,
      platform: platformToInstall,
      winePrefix,
      wineVersion,
      wineCrossoverBottle: crossoverBottle
    })
  }

  return (
    <>
      <ModalHeader>
        {gameInfo.overrides?.title || gameInfo.title || '...'}
        <PlatformIcons platforms={availablePlatforms} />
      </ModalHeader>
      <ModalContent>
        <PathSelectionBox
          type={pickFile ? 'file' : 'directory'}
          onPathChange={setImportPath}
          path={importPath}
          placeholder={getDefaultInstallPath()}
          pathDialogTitle={t('box.importpath')}
          pathDialogDefaultPath={getDefaultInstallPath()}
          htmlId="setimportpath"
          label={t('install.path')}
          noDeleteButton
        />
        {runner === 'itchio' && (
          <span className="warning">{t('itchio.import.warning')}</span>
        )}
        {children}
      </ModalContent>
      <ModalFooter>
        <Button
          onClick={handleImport}
          disabled={!importPath || isImportingThisGame}
          icon={
            isImportingThisGame ? (
              <LoaderCircle className="lucide-spin" />
            ) : null
          }
        >
          {t('button.import')}
        </Button>
      </ModalFooter>
    </>
  )
}
