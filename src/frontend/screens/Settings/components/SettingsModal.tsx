import '../index.scss'
import { GameInfo } from 'common/types'
import { Modal, ModalContent, ModalHeader } from 'frontend/components/UI/Modal'
import GamesSettings from '../sections/GamesSettings'
import SettingsContext from '../SettingsContext'
import { useSettingsContext } from 'frontend/hooks/useSettingsContext'
import { useTranslation } from 'react-i18next'
import useGlobalState from 'frontend/state/GlobalStateV2'

type Props = {
  gameInfo: GameInfo
  tab?: string
}

function SettingsModal({ gameInfo, tab }: Props) {
  const { t } = useTranslation()
  const { closeSettingsModal } = useGlobalState.keys('closeSettingsModal')

  const { app_name: appName, runner, title, overrides } = gameInfo

  const contextValues = useSettingsContext({
    appName,
    gameInfo,
    runner
  })

  if (!contextValues) {
    return null
  }

  return (
    <Modal onClose={closeSettingsModal} showCloseButton size="lg" fullHeight>
      <ModalHeader>
        <span className="settingsModal__title">{t('game.settings')}</span>
        <span className="settingsModal__subtitle">
          {overrides?.title || title}
        </span>
      </ModalHeader>
      <ModalContent className="settingsDialogContent">
        <SettingsContext.Provider value={contextValues}>
          <GamesSettings initialTab={tab} />
        </SettingsContext.Provider>
      </ModalContent>
    </Modal>
  )
}

export function SettingsModalWrapper() {
  const { settingsModalProps } = useGlobalState.keys('settingsModalProps')

  if (!settingsModalProps.isOpen) {
    return <></>
  }

  return <SettingsModal {...settingsModalProps} />
}
