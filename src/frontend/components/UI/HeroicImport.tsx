import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HeroicData } from 'common/types/importExport'
import { configStore } from 'frontend/helpers/electronStores'
import Button from './Button'
import { Alert } from './basics'
import { Modal, ModalContent, ModalFooter, ModalHeader } from './Modal'
import { ProgressBar } from './UpdateComponent'

interface Props extends HeroicData {
  /** The user did not ask for it */
  isStart?: boolean
  onClose: () => void
}

export function HeroicImportDialog({
  folders,
  isImported,
  isStart,
  onClose
}: Props) {
  const { t } = useTranslation()
  const [isCopying, setIsCopying] = useState(false)
  const [problem, setProblem] = useState('')

  async function run(folder: string) {
    setProblem('')
    setIsCopying(true)
    const result = await window.api.importHeroic(folder)
    setIsCopying(false)
    if (result === 'running') setProblem(t('import-export.heroic.running'))
    else if (result.error)
      setProblem(`${t('import-export.heroic.failed')}: ${result.error}`)
  }

  return (
    <Modal
      className="heroicImport"
      showCloseButton={!isCopying}
      onClose={() => (isCopying ? false : onClose())}
    >
      <ModalHeader>{t('import-export.heroic.title')}</ModalHeader>
      <ModalContent>
        {isImported ? (
          <p>{t('import-export.heroic.done')}</p>
        ) : (
          <>
            <p>{t('import-export.heroic.question')}</p>
            <p>{t('import-export.heroic.replaces')}</p>
          </>
        )}
        {isCopying ? (
          <>
            <p>{t('import-export.heroic.copying')}</p>
            <ProgressBar />
          </>
        ) : (
          folders.map((folder) => (
            <div key={folder} className="heroicImport__folder">
              <code>{folder}</code>
              {!isImported && (
                <Button variant="primary" onClick={() => void run(folder)}>
                  {t('import-export.heroic.import-restart')}
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => window.api.openFolder(folder)}
              >
                {t('import-export.heroic.open')}
              </Button>
            </div>
          ))
        )}
        {problem && <Alert variant="error">{problem}</Alert>}
      </ModalContent>
      {!isCopying && (
        <ModalFooter>
          {isStart && !isImported && (
            <Button
              variant="ghost"
              onClick={() => {
                configStore.set('heroicImport', 'never')
                onClose()
              }}
            >
              {t('import-export.heroic.never')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {isImported
              ? t('import-export.close')
              : t('import-export.heroic.later')}
          </Button>
        </ModalFooter>
      )}
    </Modal>
  )
}

/** Asks at the start, and tells about it after the restart */
export default function HeroicImport() {
  const [data, setData] = useState<HeroicData>()

  useEffect(() => {
    void window.api.findHeroic(true).then(setData)
  }, [])

  if (!data?.isImported && !data?.folders.length) return null
  return (
    <HeroicImportDialog {...data} isStart onClose={() => setData(undefined)} />
  )
}
