import './index.scss'

import { useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { isLink, removeSpecialcharacters } from 'common/utils'
import fallbackImage from 'frontend/assets/fallback_card.png'
import { Button } from 'frontend/components/UI'
import { Checkbox, TextInputField } from 'frontend/components/UI/fields'
import {
  Modal,
  ModalContent,
  ModalFooter,
  ModalHeader
} from 'frontend/components/UI/Modal'
import {
  addFiles,
  addTargets,
  changeNewGame,
  closeAddGames,
  useAddGames
} from 'frontend/state/AddGames'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  GAME_FILTERS,
  StoreAppField
} from './SideloadDialog/steps/WindowsTarget'

/** Whether it is a program or script made for Linux or macOS */
const isNative = (target: string) =>
  /\.(app|sh|appimage|x86_64|x86)$/i.test(target) && !isLink(target)
const nativePlatform = window.platform === 'darwin' ? 'Mac' : 'linux'

/** Adds several games at once */
export default function AddGamesDialog() {
  const { t } = useTranslation('gamepage')
  const { allGames } = useContext(ContextProvider)
  const { games = [] } = useAddGames()
  const [isAdding, setIsAdding] = useState(false)

  const added = useMemo(
    () =>
      new Set(
        allGames
          .filter(({ runner }) => runner === 'sideload')
          .map(
            ({ install, launchUrl }) =>
              // Apps for macOS are saved with the program inside of them
              install.executable?.replace(
                /(\.app)\/Contents\/MacOS\/.*$/,
                '$1'
              ) || launchUrl
          )
      ),
    [allGames]
  )
  const chosen = games.filter(
    ({ isChosen, target, title }) =>
      (isChosen ?? !added.has(target)) && title.trim()
  )

  const pickFiles = async () =>
    addFiles(
      await window.api.openFilesDialog({
        buttonLabel: t('box.select.button'),
        properties: ['openFile', 'multiSelections'],
        title: t('add-games.files'),
        filters: GAME_FILTERS
      })
    )

  const addChosen = async () => {
    setIsAdding(true)
    const covers = await Promise.all(
      chosen.map(async ({ title }) => window.api.findCover(title))
    )
    chosen.forEach(({ target, title }, index) => {
      const cover = covers[index] ?? fallbackImage
      window.api.addNewApp({
        runner: 'sideload',
        app_name: crypto.randomUUID().replaceAll('-', ''),
        title: title.trim(),
        install: {
          executable: isLink(target) ? undefined : target,
          platform: isNative(target) ? nativePlatform : 'Windows'
        },
        launchUrl: isLink(target) ? target : undefined,
        art_cover: cover,
        art_square: cover,
        is_installed: true,
        canRunOffline: true
      })
    })
    closeAddGames()
  }

  return (
    <Modal onClose={closeAddGames} showCloseButton className="addGames">
      <ModalHeader>{t('add-games.title')}</ModalHeader>
      <ModalContent>
        <p>{t('add-games.hint')}</p>
        {games.map(({ target, title }) => (
          <div key={target} className="addGames__row">
            <Checkbox
              checked={chosen.some((game) => game.target === target)}
              onChange={({ target: { checked } }) =>
                changeNewGame(target, { isChosen: checked })
              }
              aria-label={title}
            />
            <div className="addGames__game">
              <TextInputField
                htmlId={`add-game-${target}`}
                aria-label={t('sideload.info.title')}
                value={title}
                onChange={(value) =>
                  changeNewGame(target, {
                    title: removeSpecialcharacters(value)
                  })
                }
              />
              <span className="addGames__target">
                {added.has(target) && <b>{t('add-games.added')} </b>}
                {target}
              </span>
            </div>
          </div>
        ))}
        <StoreAppField
          value=""
          onPick={(app) =>
            app && addTargets([{ target: app.id, title: app.name }])
          }
        />
      </ModalContent>
      <ModalFooter>
        <Button variant="secondary" onClick={() => void pickFiles()}>
          {t('add-games.files')}
        </Button>
        <Button
          variant="primary"
          disabled={!chosen.length || isAdding}
          onClick={() => void addChosen()}
        >
          {isAdding
            ? t('scan-games.adding')
            : t('add-games.add', { count: chosen.length })}
        </Button>
      </ModalFooter>
    </Modal>
  )
}
