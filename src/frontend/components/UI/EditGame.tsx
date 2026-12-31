import type { GameInfo } from 'common/types'
import {
  Button,
  Checkbox,
  SettingRow,
  TextInputField
} from 'frontend/components/UI'
import { getLogo } from 'frontend/helpers/games'
import { ModalFooter } from 'frontend/components/UI/Modal'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import SideloadDialog from 'frontend/screens/Library/components/InstallModal/SideloadDialog'
import ImagesStep from 'frontend/screens/Library/components/InstallModal/SideloadDialog/steps/ImagesStep'

type Props = {
  gameInfo: GameInfo
  onClose: () => void
  /** Next to the tabs, where the button to save is on every tab */
  finishSlot: HTMLElement | null
}

/** Zero keeps these for games from stores, next to what the store says */
function StoreGame({ gameInfo, onClose, finishSlot }: Props) {
  const { t } = useTranslation('gamepage')
  const { overrides } = gameInfo
  const [title, setTitle] = useState(overrides?.title || gameInfo.title)
  const [cover, setCover] = useState(overrides?.art_cover || gameInfo.art_cover)
  const [square, setSquare] = useState(
    overrides?.art_square || gameInfo.art_square
  )
  // Unset until the user decides, see `showsLogo`
  const [logo, setLogo] = useState(overrides?.show_logo)
  const isStoreCover = !square || square === gameInfo.art_square
  const logoUrl = getLogo(gameInfo)
  const hasLogo = logo ?? isStoreCover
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
      art_square: isStoreCover ? '' : square,
      show_logo: logo === isStoreCover ? undefined : logo
    })
    onClose()
  }

  const handleReset = () => {
    setTitle(gameInfo.title)
    setCover(gameInfo.art_cover)
    setSquare(gameInfo.art_square)
    setLogo(undefined)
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
        original={{ image: gameInfo.art_square, hero: gameInfo.art_cover }}
        logoUrl={hasLogo ? logoUrl : undefined}
      >
        {logoUrl && (
          <SettingRow label={t('edit-game.show-logo')} htmlFor="edit-game-logo">
            <Checkbox
              id="edit-game-logo"
              checked={hasLogo}
              onChange={({ target }) => setLogo(target.checked)}
            />
          </SettingRow>
        )}
      </ImagesStep>
      {overrides && (
        <ModalFooter>
          <Button variant="secondary" onClick={handleReset}>
            {t('edit-game.reset')}
          </Button>
        </ModalFooter>
      )}
      {finishSlot &&
        createPortal(
          <Button size="sm" onClick={handleSave}>
            {t('button.finish')}
          </Button>,
          finishSlot
        )}
    </>
  )
}

/** Name and covers, and the program of games that are not from a store */
export default function EditGame(props: Props) {
  const { gameInfo, onClose, finishSlot } = props
  const [title, setTitle] = useState('')
  if (gameInfo.runner !== 'sideload') {
    return <StoreGame {...props} />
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
      finishSlot={finishSlot}
    />
  )
}
