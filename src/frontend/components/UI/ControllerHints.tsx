import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { ButtonGlyph } from './basics'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  GAMEPAD_MAPPING_CHANGED_EVENT,
  getMappedButton
} from 'frontend/helpers/gamepad'
import { detectGamepadLayout } from 'frontend/helpers/gamepadLayouts'
import { detectControllerLayout } from 'frontend/screens/ConsoleMode/controller'
import {
  GAMEPAD_TABLIST_EVENT,
  hasSwitchableTablist
} from 'frontend/helpers/settingsFocus'

const readBoundButtons = () => ({
  main: getMappedButton('mainAction'),
  back: getMappedButton('back'),
  context: getMappedButton('rightClick'),
  alt: getMappedButton('altAction'),
  prev: getMappedButton('prevPage'),
  next: getMappedButton('nextPage'),
  prevTab: getMappedButton('prevTab'),
  nextTab: getMappedButton('nextTab')
})

// There are images for buttons 0 to 11 only
const Bound = ({ button }: { button: number | null }) =>
  button === null || button > 11 ? null : <ButtonGlyph button={button} />

// What the buttons do at the moment, empty when they do nothing
interface Hints {
  main?: string // A / Cross
  back?: string // B / Circle
  context?: string // X / Square
  alt?: string // Y / Triangle
}

/** What it does, and the buttons for it */
type Hint = [label: string | undefined, ...buttons: (number | null)[]]

/** Follows the focus only while a controller is in use */
export default function ControllerHints() {
  const { activeController } = useContext(ContextProvider)
  return activeController ? <HintBar controller={activeController} /> : null
}

function HintBar({ controller }: { controller: string }) {
  const [hints, setHints] = useState<Hints>({})
  const [canGoBack, setCanGoBack] = useState(false)
  const [hasTablist, setHasTablist] = useState(false)
  const [boundButtons, setBoundButtons] = useState(readBoundButtons)
  const location = useLocation()
  const { t } = useTranslation()

  const inWebview = ['/store/', '/loginweb/', '/store-page'].some((path) =>
    location.pathname.startsWith(path)
  )

  const getHintsFor = (target: HTMLElement): Hints => {
    const classes = target.classList
    const select = t('controller.hints.select')
    const card = target.closest('.gameCard, .gameListItem')

    if (card) {
      // focusing a card/list item or an icon inside a card/list item
      const context = t('controller.hints.options')
      if (classes.contains('GameActionButton--update')) {
        return {
          main: t('controller.hints.update_game'),
          context
        }
      }
      if (classes.contains('settingsIcon')) {
        return {
          main: t('controller.hints.game_settings'),
          context
        }
      }
      const play = t('controller.hints.play_game')
      const install = t('controller.hints.install_game')
      if (classes.contains('GameActionButton--play')) {
        return { main: play, context }
      }
      if (classes.contains('GameActionButton--install')) {
        return { main: install, context }
      }
      return {
        main: card.classList.contains('installed') ? play : install,
        context,
        alt: t('controller.hints.game_details')
      }
    }
    if (target.closest('.ToggleSwitch')) {
      return { main: t('controller.hints.toggle') }
    }
    if (target.id === 'search') {
      return {
        main: t('controller.hints.open_virtual_keyboard')
      }
    }
    if (target.closest('.Menu')) {
      return {
        main: select,
        back: t('button.back'),
        context: t('controller.hints.close_options')
      }
    }
    if (classes.contains('hg-button')) {
      return {
        main: select,
        back: t('controller.hints.close_keyboard'),
        context: t('controller.hints.backspace'),
        alt: t('controller.hints.space')
      }
    }
    if (target.closest('.InstallModal__dialog')) {
      return {
        main: select,
        back: t('controller.hints.close_dialog')
      }
    }
    if (target.tagName === 'OPTION') {
      return {
        main: select,
        back: t('controller.hints.close_options')
      }
    }
    return { main: select }
  }

  useEffect(() => {
    const refreshButtons = () => setBoundButtons(readBoundButtons())
    const refreshTabs = () => setHasTablist(hasSwitchableTablist())
    refreshTabs()
    window.addEventListener(GAMEPAD_MAPPING_CHANGED_EVENT, refreshButtons)
    window.addEventListener(GAMEPAD_TABLIST_EVENT, refreshTabs)
    return () => {
      window.removeEventListener(GAMEPAD_MAPPING_CHANGED_EVENT, refreshButtons)
      window.removeEventListener(GAMEPAD_TABLIST_EVENT, refreshTabs)
    }
  }, [])

  useEffect(() => {
    setCanGoBack(history?.state?.idx !== 0)
    if (inWebview) {
      // The actions are forwarded to the page by the gamepad helper, focus
      // changes outside of the page (URL bar, sidebar, ...) do not matter
      setHints({
        main: t('controller.hints.select'),
        back: t('controller.hints.exit'),
        context: t('controller.hints.url_bar'),
        alt: t('controller.hints.search')
      })
      return
    }

    const update = (target: EventTarget | null) => {
      setHasTablist(hasSwitchableTablist())
      setHints(target instanceof HTMLElement ? getHintsFor(target) : {})
    }
    const onFocus = ({ target }: FocusEvent) => update(target)
    update(document.querySelector(':focus'))
    window.addEventListener('focus', onFocus, true)
    return () => window.removeEventListener('focus', onFocus, true)
  }, [location, inWebview])

  const layoutName = detectGamepadLayout(controller)
  const showTabHint =
    !inWebview &&
    ['standard', 'nintendo'].includes(layoutName) &&
    hasTablist &&
    (boundButtons.prevTab !== null || boundButtons.nextTab !== null)

  // Each entry is one place in the bar, two hints in it are above each other
  const buttonHints: Hint[][] = [
    [[hints.main, boundButtons.main]],
    [[hints.back || (canGoBack ? t('button.back') : ''), boundButtons.back]],
    [[hints.context, boundButtons.context]],
    [[hints.alt, boundButtons.alt]]
  ]
  if (inWebview) {
    buttonHints.push([
      [t('controller.hints.previous_page'), boundButtons.prev],
      [t('controller.hints.next_page'), boundButtons.next]
    ])
  } else if (location.pathname === '/' && !hasTablist) {
    buttonHints.push(
      [
        [t('library.backToTop'), boundButtons.prev],
        [t('header.filters'), boundButtons.next]
      ],
      [
        [
          t('console.hints.change_page'),
          boundButtons.prevTab,
          boundButtons.nextTab
        ]
      ]
    )
  }
  const shownHints = buttonHints
    .map((stack) =>
      stack.filter(
        ([label, ...buttons]) =>
          label && buttons.some((button) => button !== null)
      )
    )
    .filter((stack) => stack.length)

  return (
    <div className={`controller-hints ${detectControllerLayout(controller)}`}>
      {shownHints.map((stack, place) => (
        <div className="hintStack" key={place}>
          {stack.map(([label, ...buttons]) => (
            <div className="hint" key={label}>
              {buttons.map((button, index) => (
                <Bound button={button} key={index} />
              ))}
              {label}
            </div>
          ))}
        </div>
      ))}
      {showTabHint ? (
        <div className="hint">
          <Bound button={boundButtons.prevTab} />
          <Bound button={boundButtons.nextTab} />
          {t('controller.hints.switch_tab')}
        </div>
      ) : (
        <div className="hint">
          <ButtonGlyph button={12} />
          <ButtonGlyph button={13} />
          {inWebview
            ? t('controller.hints.move_focus')
            : t('controller.hints.move_cursor')}
        </div>
      )}
      <div className="hint">
        <ButtonGlyph button={14} />
        {t('controller.hints.scroll')}
      </div>
    </div>
  )
}
