import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { ButtonGlyph } from './basics'
import type { RemappableGamepadAction } from 'common/types'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  GAMEPAD_MAPPING_CHANGED_EVENT,
  getMappedButton
} from 'frontend/helpers/gamepad'
import { detectGamepadLayout } from 'frontend/helpers/gamepadLayouts'
import {
  BTN_R3,
  detectControllerLayout,
  type ControllerLayout
} from 'frontend/screens/ConsoleMode/controller'
import {
  GAMEPAD_TABLIST_EVENT,
  hasSwitchableTablist
} from 'frontend/helpers/settingsFocus'

// There are images for buttons 0 to 11 only
const getButton = (action: RemappableGamepadAction) => {
  const button = getMappedButton(action)
  return button === null || button > 11 ? null : button
}

const readBoundButtons = () => ({
  main: getButton('mainAction'),
  back: getButton('back'),
  context: getButton('rightClick'),
  alt: getButton('altAction'),
  prev: getButton('prevPage'),
  next: getButton('nextPage'),
  prevTab: getButton('prevTab'),
  nextTab: getButton('nextTab'),
  enter: getButton('enter')
})

// What the buttons do at the moment, empty when they do nothing
interface Hints {
  main?: string // A / Cross
  back?: string // B / Circle
  context?: string // X / Square
  alt?: string // Y / Triangle
  isTyping?: boolean
}

/** What it does, and the images for it: buttons 0 to 11, d-pad and sticks */
type Hint = [label: string | undefined, ...buttons: (number | null)[]]

/** Also the one of Console Mode */
export function HintList({
  hints,
  layout
}: {
  hints: Hint[]
  layout: ControllerLayout
}) {
  return (
    <div className={`buttonGlyphs controllerHints ${layout}`}>
      {hints.map(([label, ...buttons]) => {
        const shown = buttons.filter((button) => button !== null)
        if (!label || !shown.length) return null
        return (
          <div className="hint" key={label}>
            {shown.map((button) => (
              <ButtonGlyph button={button} key={button} />
            ))}
            {label}
          </div>
        )
      })}
    </div>
  )
}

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
        alt: t('controller.hints.space'),
        isTyping: true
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

  const hasAllButtons = ['standard', 'nintendo'].includes(
    detectGamepadLayout(controller)
  )
  const { main, back, context, alt, prev, next, prevTab, nextTab, enter } =
    boundButtons

  const shownHints: Hint[] = [
    [hints.main, main],
    [hints.back || (canGoBack ? t('button.back') : ''), back],
    [hints.context, context],
    [hints.alt, alt]
  ]
  if (inWebview) {
    shownHints.push(
      [t('controller.hints.previous_page'), prev],
      [t('controller.hints.next_page'), next]
    )
  } else if (location.pathname === '/' && !hasTablist && !hints.isTyping) {
    shownHints.push(
      [t('library.backToTop'), prev],
      [t('header.filters'), next],
      [t('console.hints.change_page'), prevTab, nextTab]
    )
    if (hasAllButtons) {
      shownHints.push(
        [t('console.hints.toggle_installed'), enter],
        [t('console.hints.sort'), BTN_R3]
      )
    }
  }
  if (
    !inWebview &&
    hasAllButtons &&
    hasTablist &&
    (prevTab ?? nextTab) !== null
  )
    shownHints.push([t('controller.hints.switch_tab'), prevTab, nextTab])
  else {
    const label = inWebview
      ? t('controller.hints.move_focus')
      : t('controller.hints.move_cursor')
    shownHints.push([label, 12, 13])
  }
  shownHints.push([t('controller.hints.scroll'), 14])

  return (
    <div className="controllerBar">
      <HintList
        hints={shownHints}
        layout={detectControllerLayout(controller)}
      />
    </div>
  )
}
