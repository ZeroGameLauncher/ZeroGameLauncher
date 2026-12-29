import type { GameInfo } from 'common/types'
import classNames from 'classnames'
import React, {
  KeyboardEvent,
  useContext,
  useMemo,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import LibraryContext from '../LibraryContext'

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('')

/** The letter a game is listed under, '#' for numbers */
export function getFirstLetter({ overrides, title }: GameInfo) {
  const letter = (overrides?.title || title)
    ?.replace(/^the\s/i, '')
    // Without the accents, which come after their letter then
    .normalize('NFD')
    .match(/[a-zA-Z0-9]/)?.[0]
  return letter && /\d/.test(letter) ? '#' : letter?.toUpperCase()
}

const AlphabetFilter: React.FC = () => {
  const { t } = useTranslation()
  const {
    alphabetFilterLetter: currentFilter,
    setAlphabetFilterLetter: onFilterChange,
    gamesForAlphabetFilter: allGames
  } = useContext(LibraryContext)
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [lastFocused, setLastFocused] = useState<string | null>(null)

  const availableChars = useMemo(
    () => new Set(allGames.map(getFirstLetter)),
    [allGames]
  )

  const interactableChars = CHARS.filter(
    (char) => availableChars.has(char) || char === currentFilter
  )

  const tabStop =
    [lastFocused, currentFilter].find(
      (char): char is string => !!char && interactableChars.includes(char)
    ) ?? interactableChars[0]

  const handleClick = (value: string) => {
    if (value === currentFilter) {
      onFilterChange(null)
    } else if (availableChars.has(value)) {
      onFilterChange(value)
    }
  }

  const focusChar = (char: string | undefined) => {
    if (!char) return
    buttonRefs.current[char]?.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = interactableChars.indexOf(
      (event.target as HTMLElement).dataset.char ?? ''
    )
    if (current === -1) return

    const lastIndex = interactableChars.length - 1
    const targets: Record<string, number> = {
      ArrowRight: Math.min(current + 1, lastIndex),
      ArrowLeft: Math.max(current - 1, 0),
      Home: 0,
      End: lastIndex
    }
    if (!(event.key in targets)) return

    event.preventDefault()
    focusChar(interactableChars[targets[event.key]])
  }

  return (
    <div
      className="alphabet-filter-container"
      role="toolbar"
      aria-label={t('library.alphabetFilter')}
      onKeyDown={handleKeyDown}
    >
      {CHARS.map((char) => {
        const isInteractable = interactableChars.includes(char)
        return (
          <button
            key={char}
            type="button"
            ref={(element) => {
              buttonRefs.current[char] = element
            }}
            data-char={char}
            onClick={() => handleClick(char)}
            onFocus={() => setLastFocused(char)}
            className={classNames('alphabet-filter-button', {
              'alphabet-filter-button--active': char === currentFilter,
              'alphabet-filter-button--disabled': !isInteractable
            })}
            disabled={!isInteractable}
            aria-pressed={char === currentFilter}
            tabIndex={char === tabStop ? 0 : -1}
          >
            {char}
          </button>
        )
      })}
    </div>
  )
}

export default AlphabetFilter
