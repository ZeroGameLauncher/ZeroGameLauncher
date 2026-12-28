import {
  ModalContent,
  ModalFooter,
  Modal,
  ModalHeader
} from 'frontend/components/UI/Modal'
import Button from 'frontend/components/UI/Button'
import { getInstallInfo } from 'frontend/helpers'
import { GameLanguageSelector } from 'frontend/screens/Library/components/InstallModal/DownloadDialog/options'
import { useEffect, useState } from 'react'
import { UpdateComponent } from 'frontend/components/UI'
import { GameInfo, InstallInfo } from 'common/types'
import { useTranslation } from 'react-i18next'
import DLCList from 'frontend/components/UI/DLCList'
import GOGModifyInstallModal from './GOG'

interface SteamModifyInstallModalProps {
  gameInfo: GameInfo
  onClose: () => void
}

function SteamModifyInstallModal({
  gameInfo,
  onClose
}: SteamModifyInstallModalProps) {
  const { t } = useTranslation('gamepage')
  const { t: tr } = useTranslation()
  const platform = gameInfo.install.platform ?? 'Windows'
  const [installInfo, setInstallInfo] = useState<InstallInfo | null>()
  const [language, setLanguage] = useState('')

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const info = await getInstallInfo(
        gameInfo.app_name,
        'steam',
        platform
      ).catch(() => null)
      if (cancelled) return
      setInstallInfo(info)
      const manifest = info?.manifest
      setLanguage(
        manifest?.installed_language ?? manifest?.default_language ?? ''
      )
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [gameInfo.app_name, platform])

  if (installInfo === undefined) {
    return (
      <ModalContent>
        <UpdateComponent />
      </ModalContent>
    )
  }

  const manifest = installInfo?.manifest
  const languages = manifest?.languages ?? []
  // One language leaves nothing to switch
  const unchanged =
    languages.length < 2 ||
    !language ||
    language === manifest?.installed_language

  const handleConfirm = () => {
    // Runs set-language through the queue
    void window.api.updateGame({
      gameInfo,
      appName: gameInfo.app_name,
      runner: gameInfo.runner,
      installLanguage: language
    })
    onClose()
  }

  return (
    <>
      <ModalContent>
        <div className="ModifyInstall__languages">
          {languages.length > 1 ? (
            <GameLanguageSelector
              installLanguages={languages}
              installLanguage={language}
              setInstallLanguage={setLanguage}
              languageLocales={manifest?.language_locales}
            />
          ) : (
            <p className="ModifyInstall__hint">
              {languages.length === 1
                ? t('modifyInstall.steam.oneLanguage')
                : installInfo
                  ? t('modifyInstall.steam.noLanguages')
                  : t('modifyInstall.steam.noInfo')}
            </p>
          )}
        </div>
      </ModalContent>
      <ModalFooter>
        <Button onClick={handleConfirm} disabled={unchanged}>
          {tr('box.apply')}
        </Button>
      </ModalFooter>
    </>
  )
}

interface ModifyInstallProps {
  gameInfo: GameInfo
  gameInstallInfo: InstallInfo | null
  onClose: () => void
}

export default function ModifyInstallModal({
  gameInfo,
  gameInstallInfo,
  onClose
}: ModifyInstallProps) {
  const { t } = useTranslation()

  return (
    <Modal
      showCloseButton
      size="lg"
      onClose={onClose}
      className="ModifyInstall__dialog"
    >
      <ModalHeader>{t('game.modify')}</ModalHeader>
      {gameInfo.runner === 'steam' ? (
        // Fetches its own install info
        <SteamModifyInstallModal gameInfo={gameInfo} onClose={onClose} />
      ) : gameInstallInfo ? (
        <>
          {gameInfo.runner === 'gog' && (
            <GOGModifyInstallModal gameInfo={gameInfo} onClose={onClose} />
          )}
          {gameInfo.runner === 'legendary' && (
            <ModalContent>
              <DLCList
                dlcs={gameInstallInfo.game.owned_dlc}
                runner="legendary"
                mainAppInfo={gameInfo}
                onClose={onClose}
              />
            </ModalContent>
          )}
        </>
      ) : (
        <ModalContent>
          <UpdateComponent />
        </ModalContent>
      )}
    </Modal>
  )
}
