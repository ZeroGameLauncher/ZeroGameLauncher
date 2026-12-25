import { CircleCheck } from 'lucide-react'
import { type GameDialogProps, PlatformIcons, saveWineSettings } from './shared'
import Anticheat from 'frontend/components/UI/Anticheat'
import {
  ModalFooter,
  ModalHeader,
  ModalContent
} from 'frontend/components/UI/Modal'
import Button from 'frontend/components/UI/Button'
import { install } from 'frontend/helpers/library'
import { useAnticheatInfo } from 'frontend/hooks/game'
import { useTranslation } from 'react-i18next'

export default function ThirdPartyDialog({
  appName,
  runner,
  backdropClick,
  gameInfo,
  availablePlatforms,
  wineVersion,
  children,
  crossoverBottle,
  winePrefix,
  platformToInstall
}: GameDialogProps) {
  const { t } = useTranslation('gamepage')
  const anticheatInfo = useAnticheatInfo(gameInfo)

  const handleInstall = async () => {
    await saveWineSettings(appName, {
      winePrefix,
      wineVersion,
      wineCrossoverBottle: crossoverBottle
    })
    backdropClick()
    return install({
      gameInfo,
      progress: { eta: '', percent: 0 },
      installPath: 'thirdParty',
      isInstalling: false,
      t,
      platformToInstall,
      showDialogModal: () => backdropClick()
    })
  }

  return (
    <>
      <ModalHeader>
        {gameInfo.overrides?.title || gameInfo.title}
        <PlatformIcons platforms={availablePlatforms} />
      </ModalHeader>
      <ModalContent>
        <div className="thirdPartyNotice">
          <div className="noticeIcon">
            <CircleCheck size={26} />
          </div>
          <div className="noticeInfo">
            <h4>{t('third-party-managed.header')}</h4>
            <p>
              {t('third-party-managed.notice1', {
                application_name: gameInfo.isEAManaged
                  ? 'EA app'
                  : gameInfo.thirdPartyManagedApp
              })}
            </p>
            <p>{t('third-party-managed.notice2')}</p>
          </div>
        </div>
        <Anticheat anticheatInfo={anticheatInfo} />
        {children}
      </ModalContent>
      <ModalFooter>
        <Button onClick={handleInstall} disabled={runner !== 'legendary'}>
          {t('button.install')}
        </Button>
      </ModalFooter>
    </>
  )
}
