import { useContext, useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { LoaderCircle } from 'lucide-react'
import type { GameInfo, MissingPath } from 'common/types'
import { gamePaths } from 'common/utils'
import ContextProvider from 'frontend/state/ContextProvider'
import { Icon } from './basics'
import { Modal, ModalContent, ModalHeader } from './Modal'

/** Stays on top until all games were checked, nothing else can be used */
export function GameCheckWindow() {
  const { isCheckingGames } = useContext(ContextProvider)
  return isCheckingGames ? <BlockingWindow /> : null
}

function BlockingWindow() {
  const { t } = useTranslation()

  // Also for the keyboard, windows are outside of this element
  useLayoutEffect(() => {
    const page = document.getElementById('root')
    page?.setAttribute('inert', '')
    return () => page?.removeAttribute('inert')
  }, [])

  return (
    <Modal size="sm" onClose={() => false}>
      <ModalHeader>{t('settings.advanced.title.refreshGames')}</ModalHeader>
      <ModalContent className="gameCheck">
        <Icon glyph={LoaderCircle} size="lg" className="lucide-spin" />
        <p>{t('settings.advanced.refreshGames.running')}</p>
      </ModalContent>
    </Modal>
  )
}

interface Props {
  /** Installed games, or the only one that was checked */
  games: GameInfo[]
  missing: MissingPath[]
}

export function GameCheckResult({ games, missing }: Props) {
  const { t } = useTranslation()
  const missingPaths = new Map(missing.map((entry) => [entry.path, entry]))

  const reasons: [title: string, reason: string][] = []
  const unknown: string[] = []
  const sorted = games
    .map((game) => ({
      title: game.overrides?.title || game.title,
      paths: gamePaths(game)
    }))
    .sort((a, b) => a.title.localeCompare(b.title))
  for (const { title, paths } of sorted) {
    if (!paths.length) unknown.push(title)
    const path = paths.find((it) => missingPaths.has(it))
    if (!path) continue
    const drive = missingPaths.get(path)?.drive
    reasons.push([
      title,
      drive
        ? t('settings.advanced.refreshGames.noDrive', { drive })
        : t('settings.advanced.refreshGames.notFound', { path })
    ])
  }

  const isOnlyOne = games.length === 1
  if (isOnlyOne && !reasons.length && !unknown.length) {
    reasons.push([sorted[0].title, sorted[0].paths[0]])
  }

  return (
    <div className="gameCheckResult">
      {!isOnlyOne && (
        <p>
          {reasons.length
            ? t('settings.advanced.refreshGames.except')
            : t('settings.advanced.refreshGames.allFound')}
        </p>
      )}
      {!!reasons.length && (
        <ul>
          {reasons.map(([title, reason], index) => (
            <li key={index}>
              <b>{title}</b>
              <br />
              {reason}
            </li>
          ))}
        </ul>
      )}
      {!!unknown.length && (
        <p>
          {t('settings.advanced.refreshGames.unknown')} {unknown.join(', ')}
        </p>
      )}
    </div>
  )
}
