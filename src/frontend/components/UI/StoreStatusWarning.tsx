import { useTranslation } from 'react-i18next'
import Button from 'frontend/components/UI/Button'
import {
  Modal,
  ModalContent,
  ModalFooter,
  ModalHeader
} from 'frontend/components/UI/Modal'
import {
  closeStoreStatusWarning,
  useStoreStatusWarning
} from 'frontend/state/StoreStatusWarning'

/**
 * Warning before using abandoned games
 */
export default function StoreStatusWarning() {
  const { t } = useTranslation('gamepage')
  const gameInfo = useStoreStatusWarning((state) => state.gameInfo)

  if (!gameInfo) return null

  const title = gameInfo.overrides?.title || gameInfo.title
  const text =
    gameInfo.storeStatus === 'removed'
      ? t('store_status_warning.removed', { title })
      : t('store_status_warning.delisted', { title })

  return (
    <Modal
      key={`${gameInfo.runner}_${gameInfo.app_name}`}
      size="sm"
      onClose={() => closeStoreStatusWarning(false)}
    >
      <ModalHeader>{t('store_status_warning.title')}</ModalHeader>
      <ModalContent>
        <p className="storeStatusWarning__text">{text}</p>
      </ModalContent>
      <ModalFooter>
        <Button
          variant="secondary"
          onClick={() => closeStoreStatusWarning(false)}
        >
          {t('button.cancel')}
        </Button>
        <Button variant="primary" onClick={() => closeStoreStatusWarning(true)}>
          {t('store_status_warning.agree')}
        </Button>
      </ModalFooter>
    </Modal>
  )
}
