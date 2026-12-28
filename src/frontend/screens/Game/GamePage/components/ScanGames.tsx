import { useCallback, useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LoaderCircle, ScanSearch } from 'lucide-react'

import type {
  MissingSideloadGame,
  ScannedSideloadGame
} from 'common/sideload_presets'
import { Alert, Badge, Button, Icon, Tooltip } from 'frontend/components/UI'
import { Checkbox } from 'frontend/components/UI/fields'
import {
  Modal,
  ModalContent,
  ModalFooter,
  ModalHeader
} from 'frontend/components/UI/Modal'
import ContextProvider from 'frontend/state/ContextProvider'
import { useLocation, useNavigate } from 'react-router-dom'

type Props = {
  presetId: string
  launcherTitle: string
}

function ScanGamesButton({ presetId, launcherTitle }: Props) {
  const { t } = useTranslation('gamepage')
  const location = useLocation()
  const navigate = useNavigate()
  const autoScan = Boolean(
    (location.state as { autoScanGames?: boolean } | null)?.autoScanGames
  )
  const [open, setOpen] = useState(false)
  const [autoOpened, setAutoOpened] = useState(false)

  useEffect(() => {
    if (!autoScan) {
      return
    }
    setAutoOpened(true)
    setOpen(true)
    navigate(location.pathname, {
      replace: true,
      state: { ...location.state, autoScanGames: false }
    })
  }, [autoScan])

  return (
    <>
      <Tooltip content={t('scan-games.button')} asChild>
        <Button
          variant="secondary"
          aria-label={t('scan-games.button')}
          onClick={() => setOpen(true)}
          icon={<Icon glyph={ScanSearch} size="md" />}
        >
          {t('scan-games.button-short')}
        </Button>
      </Tooltip>
      {open && (
        <ScanGamesDialog
          presetId={presetId}
          launcherTitle={launcherTitle}
          autoOpened={autoOpened}
          onClose={() => {
            setOpen(false)
            setAutoOpened(false)
          }}
        />
      )}
    </>
  )
}

function ScanGamesDialog({
  presetId,
  launcherTitle,
  autoOpened = false,
  onClose
}: Props & { autoOpened?: boolean; onClose: () => void }) {
  const { t } = useTranslation('gamepage')
  const { showDialogModal } = useContext(ContextProvider)
  const [games, setGames] = useState<ScannedSideloadGame[]>([])
  const [missing, setMissing] = useState<MissingSideloadGame[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)
  const [removeError, setRemoveError] = useState('')
  const [error, setError] = useState('')

  const scan = useCallback(async () => {
    setLoading(true)
    const result = await window.api
      .scanSideloadPresetGames(presetId)
      .catch((error) => ({ games: [], missing: [], error: String(error) }))
    const found = result.error ? [] : result.games
    setError(result.error ?? '')
    setGames(found)
    setMissing((!result.error && result.missing) || [])
    setSelected(
      (current) =>
        new Set(
          found
            .filter((game) => !game.added && current.has(game.id))
            .map((game) => game.id)
        )
    )
    setLoading(false)
  }, [presetId])

  useEffect(() => {
    void scan()
  }, [scan])

  useEffect(() => {
    if (
      autoOpened &&
      !loading &&
      !error &&
      games.length === 0 &&
      missing.length === 0
    ) {
      onClose()
    }
  }, [autoOpened, loading, error, games.length, missing.length, onClose])

  const toggle = ({ id }: ScannedSideloadGame) =>
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const tell = (type: 'ERROR' | 'MESSAGE', message: string | JSX.Element) =>
    showDialogModal({
      title:
        type === 'ERROR'
          ? t('scan-games.error.title')
          : t('scan-games.success.title'),
      message,
      type,
      buttons: [{ text: t('box.ok') }]
    })

  const addSelected = async () => {
    setAdding(true)
    try {
      const { error, added } = await window.api.addScannedSideloadGames(
        presetId,
        [...selected]
      )
      if (error) {
        tell('ERROR', t('scan-games.error.add', { error }))
        return
      }

      onClose()
      tell(
        'MESSAGE',
        added.length ? (
          <div>
            <p>{t('scan-games.success.message', { count: added.length })}</p>
            <ul>
              {games
                .filter((game) => selected.has(game.id))
                .map((game) => (
                  <li key={game.id}>{game.title}</li>
                ))}
            </ul>
          </div>
        ) : (
          t('scan-games.success.none')
        )
      )
    } catch (error) {
      tell('ERROR', String(error))
    } finally {
      setAdding(false)
    }
  }

  const removeMissing = async () => {
    setRemoving(true)
    setRemoveError('')
    try {
      for (const game of missing) {
        await window.api.uninstall(game.appName, 'sideload', false, false)
      }
      setConfirmingRemoval(false)
      await scan()
    } catch (error) {
      setRemoveError(t('scan-games.missing.failed', { error: String(error) }))
    } finally {
      setRemoving(false)
    }
  }

  const askRemoveMissing = () => {
    setRemoveError('')
    setConfirmingRemoval(true)
  }

  const errorMessage = () => {
    switch (error) {
      case 'prefix-not-found':
        return t('scan-games.error.prefix-not-found', {
          launcher: launcherTitle
        })
      case 'registry-not-found':
        return t('scan-games.error.registry-not-found')
      case 'unsupported-platform':
        return t('scan-games.error.unsupported-platform')
      default:
        return t('scan-games.error.generic', { error })
    }
  }

  const isLoaded = !loading && !error
  const missingTitles = (
    <ul>
      {missing.map((game) => (
        <li key={game.appName}>{game.title}</li>
      ))}
    </ul>
  )

  return (
    <Modal showCloseButton onClose={onClose} className="scanGamesDialog">
      <ModalHeader>{t('scan-games.title')}</ModalHeader>
      <ModalContent>
        <p className="scanGamesDialog__subtitle">
          {t('scan-games.subtitle', { launcher: launcherTitle })}
        </p>

        {loading && (
          <div className="scanGamesDialog__status">
            <Icon glyph={LoaderCircle} size="lg" className="lucide-spin" />
            {t('scan-games.loading')}
          </div>
        )}

        {!loading && error && <Alert variant="error">{errorMessage()}</Alert>}

        {isLoaded && missing.length > 0 && !confirmingRemoval && (
          <div className="scanGamesDialog__missing">
            <div>
              <strong>{t('scan-games.missing.title')}</strong>
              <p>
                {t('scan-games.missing.banner', { launcher: launcherTitle })}
              </p>
              {missingTitles}
            </div>
            <Button variant="dangerSubtle" onClick={askRemoveMissing}>
              {t('scan-games.missing.remove')}
            </Button>
          </div>
        )}

        {isLoaded && confirmingRemoval && (
          <div className="scanGamesDialog__confirm">
            <strong>{t('scan-games.missing.confirm-title')}</strong>
            <p>
              {t('scan-games.missing.confirm-message', {
                launcher: launcherTitle
              })}
            </p>
            {missingTitles}
            {removeError && <Alert variant="error">{removeError}</Alert>}
            <div className="scanGamesDialog__confirmActions">
              <Button
                variant="danger"
                onClick={() => void removeMissing()}
                disabled={removing}
              >
                {removing
                  ? t('scan-games.missing.removing')
                  : t('scan-games.missing.remove')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => setConfirmingRemoval(false)}
                disabled={removing}
              >
                {t('box.cancel')}
              </Button>
            </div>
          </div>
        )}

        {isLoaded &&
          games.length === 0 &&
          missing.length === 0 &&
          !confirmingRemoval && (
            <Alert variant="neutral">
              {t('scan-games.empty', { launcher: launcherTitle })}
            </Alert>
          )}

        {isLoaded && games.length > 0 && (
          <div className="scanGamesDialog__list">
            {games.map((game) => (
              <label
                key={game.id}
                className="scanGamesDialog__row"
                data-testid={`scan-game-${game.id}`}
              >
                <Checkbox
                  checked={selected.has(game.id)}
                  disabled={game.added}
                  onChange={() => toggle(game)}
                  aria-label={t('scan-games.select', { title: game.title })}
                />
                <span className="scanGamesDialog__game">
                  <span className="scanGamesDialog__gameTitle">
                    {game.title}
                  </span>
                  {game.installDir && (
                    <span className="scanGamesDialog__path">
                      {game.installDir}
                    </span>
                  )}
                  <span className="scanGamesDialog__badges">
                    <Badge variant="neutral">
                      {game.source === 'ubisoft'
                        ? 'Ubisoft Connect'
                        : game.source === 'ea'
                          ? 'EA app'
                          : 'Battle.net'}
                    </Badge>
                    <Badge variant={game.launchUrl ? 'info' : 'neutral'}>
                      {game.launchUrl
                        ? t('scan-games.launch-via', {
                            launcher: launcherTitle
                          })
                        : t('scan-games.launch-direct')}
                    </Badge>
                    {game.added && (
                      <Badge variant="success">{t('scan-games.added')}</Badge>
                    )}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}
      </ModalContent>
      <ModalFooter className="scanGamesDialog__footer">
        <Button
          variant="secondary"
          onClick={() => void scan()}
          disabled={loading || adding}
          icon={<Icon glyph={ScanSearch} size="md" />}
        >
          {t('scan-games.rescan')}
        </Button>
        <div className="scanGamesDialog__footerRight">
          <Button variant="ghost" onClick={onClose} disabled={adding}>
            {t('scan-games.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void addSelected()}
            disabled={!selected.size || adding}
          >
            {adding ? t('scan-games.adding') : t('scan-games.add-selected')}
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  )
}

export default ScanGamesButton
