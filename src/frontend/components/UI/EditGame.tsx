import type { GameInfo } from 'common/types'
import { Button, TextInputField } from 'frontend/components/UI'
import { ModalFooter } from 'frontend/components/UI/Modal'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import SideloadDialog from 'frontend/screens/Library/components/InstallModal/SideloadDialog'
import ImagesStep from 'frontend/screens/Library/components/InstallModal/SideloadDialog/steps/ImagesStep'

type Props = {
  gameInfo: GameInfo
  onClose: () => void
}

/** Zero keeps these for games from stores, next to what the store says */
function StoreGame({ gameInfo, onClose }: Props) {
  const { t } = useTranslation('gamepage')
  const { overrides } = gameInfo
  const [title, setTitle] = useState(overrides?.title || gameInfo.title)
  const [cover, setCover] = useState(overrides?.art_cover || gameInfo.art_cover)
  const [square, setSquare] = useState(
    overrides?.art_square || gameInfo.art_square
  )
  const [hasSgdbKey, setHasSgdbKey] = useState(false)

  useEffect(() => {
    void window.api.steamgriddb.hasApiKey().then(setHasSgdbKey)
  }, [])

  const handleSave = () => {
    const name = title.trim()
    // Without any difference the backend deletes the entry
    window.api.setGameMetadataOverride({
      appName: gameInfo.app_name,
      title: name === gameInfo.title ? '' : name,
      art_cover: cover === gameInfo.art_cover ? '' : cover,
      art_square: square === gameInfo.art_square ? '' : square
    })
    onClose()
  }

  const handleReset = () => {
    setTitle(gameInfo.title)
    setCover(gameInfo.art_cover)
    setSquare(gameInfo.art_square)
  }

  return (
    <>
      <div className="sideloadMetadataForm">
        <TextInputField
          label={t('sideload.info.title')}
          placeholder={t('sideload.placeholder.title')}
          onChange={setTitle}
          htmlId="edit-game-title"
          value={title}
        />
      </div>
      <ImagesStep
        title={title}
        backdropClick={onClose}
        imageUrl={square}
        setImageUrl={setSquare}
        heroUrl={cover}
        setHeroUrl={setCover}
        hasSgdbKey={hasSgdbKey}
      />
      <ModalFooter>
        <Button onClick={handleSave}>{t('button.finish')}</Button>
        {overrides && (
          <Button variant="secondary" onClick={handleReset}>
            {t('edit-game.reset')}
          </Button>
        )}
      </ModalFooter>
    </>
  )
}

/** Name and covers, and the program of games that are not from a store */
export default function EditGame({ gameInfo, onClose }: Props) {
  const [title, setTitle] = useState('')
  if (gameInfo.runner !== 'sideload') {
    return <StoreGame gameInfo={gameInfo} onClose={onClose} />
  }

  const platform = gameInfo.install.platform ?? 'Windows'
  return (
    <SideloadDialog
      appName={gameInfo.app_name}
      title={title}
      setTitle={setTitle}
      availablePlatforms={[
        { name: platform, available: true, value: platform }
      ]}
      platformToInstall={platform}
      platformSelection={null}
      winePrefix=""
      crossoverBottle=""
      wineVersion={undefined}
      wineSelectionValid
      backdropClick={onClose}
    />
  )
}
