import { create } from 'zustand'
import { CircleHelp } from 'lucide-react'
import { Icon, Tooltip } from 'frontend/components/UI/basics'
import Button from 'frontend/components/UI/Button'
import type { TFunction } from 'i18next'
import React, {
  CSSProperties,
  KeyboardEvent,
  useContext,
  useLayoutEffect,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import ContextProvider from 'frontend/state/ContextProvider'

const useActiveTour = create<{ id?: string }>(() => ({}))

export const useIsTourActive = (tourId: string) =>
  useActiveTour(({ id }) => id === tourId)

interface TourStep {
  intro: string
  /** Selector of the element to point at, the middle of the window without */
  element?: string
  position?: 'top' | 'bottom' | 'left' | 'right'
  title: string
}

function Tour({ steps }: { steps: TourStep[] }) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [isAnchored, setIsAnchored] = useState(false)
  const { intro, title, element, position = 'bottom' } = steps[index]
  const isLast = index === steps.length - 1

  // The browser keeps the box next to the element, see .Tour in the styles
  useLayoutEffect(() => {
    const target = element && document.querySelector<HTMLElement>(element)
    setIsAnchored(!!target)
    if (!target) return
    target.style.setProperty('anchor-name', '--tour')
    target.scrollIntoView({ block: 'nearest' })
    return () => {
      target.style.removeProperty('anchor-name')
    }
  }, [element])

  const close = () => useActiveTour.setState({ id: undefined })
  const next = () => (isLast ? close() : setIndex(index + 1))
  const back = () => setIndex(Math.max(0, index - 1))

  const onKeyDown = (event: KeyboardEvent) => {
    const action = { Escape: close, ArrowRight: next, ArrowLeft: back }[
      event.key
    ]
    if (!action) return
    event.stopPropagation()
    action()
  }

  return createPortal(
    <div
      className={isAnchored ? 'Tour Tour--anchored' : 'Tour'}
      onKeyDown={onKeyDown}
    >
      <div className="Tour__backdrop" onClick={close} />
      <div className="Tour__highlight" />
      <div
        role="dialog"
        aria-label={title}
        className="Tour__box"
        style={{ '--tour-area': position } as CSSProperties}
      >
        <div className="Tour__title">
          {title}
          <Button variant="ghost" size="sm" onClick={close}>
            {t('tour.skip')}
          </Button>
        </div>
        <p>{intro}</p>
        <div className="Tour__buttons">
          <Button
            variant="secondary"
            size="sm"
            onClick={back}
            disabled={index === 0}
          >
            {t('button.back')}
          </Button>
          <span>
            {index + 1} / {steps.length}
          </span>
          <Button size="sm" onClick={next} autoFocus>
            {isLast ? t('tour.done') : t('button.next')}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}

interface TourButtonProps {
  tourId: string
  className?: string
}

export const TourButton: React.FC<TourButtonProps> = ({
  tourId,
  className = ''
}) => {
  const { t } = useTranslation()
  const label = t('tour.startTour')

  return (
    <Tooltip content={label} asChild>
      <button
        type="button"
        onClick={() => useActiveTour.setState({ id: tourId })}
        className={`tour-button ${className}`}
        data-tour-button={tourId}
        aria-label={label}
      >
        <Icon glyph={CircleHelp} size="lg" />
      </button>
    </Tooltip>
  )
}

// Alone, or as a part of the sidebar tour
const buildLibraryTourSteps = (
  t: TFunction<'translation'>,
  hasGames: boolean,
  isAlone: boolean
): TourStep[] => [
  ...(isAlone
    ? [
        {
          intro: t('tour.library.welcome.intro'),
          title: t('tour.library.welcomeTitle')
        }
      ]
    : []),
  ...(hasGames
    ? [
        {
          element: '[data-tour="library-search"]',
          intro: t('tour.library.search'),
          title: t('tour.library.searchTitle')
        },
        {
          element: '[data-tour="library-filter-controls"]',
          intro: t('tour.library.filterControls'),
          title: t('tour.library.filterControlsTitle')
        },
        {
          element: '[data-tour="library-actions"]',
          intro: t('tour.library.actions'),
          title: t('tour.library.actionsTitle')
        }
      ]
    : [
        {
          intro: t('tour.library.empty'),
          title: t('tour.library.emptyTitle')
        }
      ]),
  {
    element: '[data-tour="library-section-actions"]',
    intro: t('tour.library.sectionActions'),
    title: t('tour.library.sectionActionsTitle')
  },
  ...(hasGames
    ? [
        {
          element: '[data-tour="library-game-card"]',
          intro: t('tour.library.gameCard'),
          title: t('tour.library.gameCardTitle')
        }
      ]
    : []),
  ...(isAlone
    ? [
        {
          intro: t('tour.library.end.intro'),
          title: t('tour.library.endTitle')
        }
      ]
    : [])
]

export const LIBRARY_TOUR_ID = 'library-tour'

function LibrarySteps() {
  const { t } = useTranslation()
  const { allGames } = useContext(ContextProvider)

  return <Tour steps={buildLibraryTourSteps(t, !!allGames.length, true)} />
}

export const LibraryTour = () =>
  useIsTourActive(LIBRARY_TOUR_ID) ? <LibrarySteps /> : null

export const SIDEBAR_TOUR_ID = 'sidebar-tour'

interface SidebarTourProps {
  isCollapsed: boolean
}

function SidebarSteps({ isCollapsed }: SidebarTourProps) {
  const { t } = useTranslation()
  const location = useLocation()
  const { allGames, isRTL } = useContext(ContextProvider)

  const position = isRTL ? 'left' : 'right'
  const isLibrary = location.pathname === '/'

  const steps: TourStep[] = [
    {
      element: '[data-tour="sidebar-brand"]',
      intro: t('tour.sidebar.welcome.intro'),
      title: t('tour.sidebar.welcomeTitle'),
      position
    },
    {
      element: isCollapsed
        ? '[data-tour="sidebar-library"]'
        : '[data-tour="sidebar-general-label"]',
      intro: t('tour.sidebar.general'),
      title: t('tour.sidebar.generalTitle'),
      position
    },
    ...(isLibrary ? buildLibraryTourSteps(t, !!allGames.length, false) : []),
    {
      element: '[data-tour="sidebar-version"]',
      intro: t('tour.sidebar.version'),
      title: t('tour.sidebar.versionTitle'),
      position
    }
  ]

  return <Tour steps={steps} />
}

export const SidebarTour = (props: SidebarTourProps) =>
  useIsTourActive(SIDEBAR_TOUR_ID) ? <SidebarSteps {...props} /> : null
