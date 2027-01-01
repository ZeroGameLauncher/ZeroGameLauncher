import {
  AppSettings,
  RemappableGamepadAction,
  ValidGamepadAction
} from 'common/types'
import {
  ButtonMapping,
  detectGamepadLayout,
  getMappedButtonFrom,
  readGamepad
} from './gamepadLayouts'
import { VirtualKeyboardController } from './virtualKeyboard'
import { closeGameMenu } from './history'
import {
  clearGamepadRowFocus,
  GAMEPAD_TAB_EVENT,
  getActiveSettingsScope,
  getDialog,
  isTabSwitchingBlocked,
  keepFocusInDialog,
  moveFocusSequentially,
  moveInTabsRow,
  moveSettingsFocus,
  moveSettingsFocusHorizontal,
  MODAL_SELECTOR
} from './settingsFocus'

const SCROLL_REPEAT_DELAY = 50
/** L2/R2 turn pages while they are held, slower at first */
export const PAGE_REPEAT_START = 300
export const PAGE_REPEAT_DELAY = 100
/** Height the header of the library covers, see its `scroll-margin` */
const LIBRARY_HEADER = 220

/*
 * For more documentation, check here https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/wiki/Gamepad-Navigation
 */

let controllerIsDisabled = false
let controllerEnabledInConsole = true
let currentController = -1
let webviewHasFocus = false
let gamepadPassthrough = false
let lastGamepadActionAt = 0

const clearGamepadActive = () => {
  document.body.classList.remove('gamepad-active')
  clearGamepadRowFocus()
}

export const toggleWebviewFocus = (focused: boolean) => {
  webviewHasFocus = focused
  if (focused) clearGamepadActive()
}

export const setGamepadPassthrough = (enabled: boolean) => {
  gamepadPassthrough = enabled
}

export const isUsingGamepad = () => currentController !== -1
export const isGamepadConnected = () =>
  Array.from(navigator.getGamepads()).some(Boolean)

export type NavigateDirection = 'up' | 'down' | 'left' | 'right'
type ScrollDirection = 'up' | 'down'

/**
 * High-level commands the host forwards to the focused store webview's
 * preload script (see `src/webviewPreload/index.ts`). The host reads the
 * controller, the guest only acts on these commands.
 */
export type WebviewCommand =
  | { type: 'navigate'; direction: NavigateDirection }
  | { type: 'scroll'; direction: ScrollDirection }
  | { type: 'click' }
  | { type: 'goBack' }
  | { type: 'goForward' }
  | { type: 'focusSearch' }
  | { type: 'enter' }
  | { type: 'exit' }

/**
 * Registered by `WebView/index.tsx` when a store webview mounts. Lets the
 * gamepad handler forward processed inputs to the guest and trigger host-side
 * actions: exit back to the host sidebar, or focus the URL bar. Note we never
 * move real focus into the webview (that would blur the host and kill gamepad
 * polling): arming just sends an `enter` command via `send`.
 */
interface WebviewInputTarget {
  send: (cmd: WebviewCommand) => void
  exit: () => void
  focusUrlBar: () => void
}

let webviewTarget: WebviewInputTarget | null = null

export const setWebviewInputTarget = (target: WebviewInputTarget | null) => {
  webviewTarget = target
}

const NAVIGATION_ACTIONS: ValidGamepadAction[] = [
  'padUp',
  'padDown',
  'padLeft',
  'padRight',
  'leftStickUp',
  'leftStickDown',
  'leftStickLeft',
  'leftStickRight'
]

/**
 * Whether a gamepad press on a store screen hands control to the webview: when
 * the user got here with the mouse and nothing of the host is focused.
 */
function shouldEnterWebview(action: ValidGamepadAction): boolean {
  if (!webviewTarget || webviewHasFocus) return false
  // Actions that can hand control to a store webview when it isn't driving yet
  if (action !== 'mainAction' && !NAVIGATION_ACTIONS.includes(action)) {
    return false
  }
  const el = document.querySelector<HTMLElement>(':focus')
  return !el || el === document.body || el.tagName === 'WEBVIEW'
}

function enterWebview() {
  if (!webviewTarget) return
  // Arm forwarding and tell the guest to show its cursor. We deliberately do
  // NOT focus the webview element, see `WebviewInputTarget` docs.
  webviewHasFocus = true
  webviewTarget.send({ type: 'enter' })
}

const WEBVIEW_COMMANDS: Partial<Record<ValidGamepadAction, WebviewCommand>> = {
  mainAction: { type: 'click' },
  enter: { type: 'click' },
  altAction: { type: 'focusSearch' },
  prevPage: { type: 'goBack' },
  nextPage: { type: 'goForward' },
  padUp: { type: 'navigate', direction: 'up' },
  padDown: { type: 'navigate', direction: 'down' },
  padLeft: { type: 'navigate', direction: 'left' },
  padRight: { type: 'navigate', direction: 'right' },
  leftStickUp: { type: 'navigate', direction: 'up' },
  leftStickDown: { type: 'navigate', direction: 'down' },
  leftStickLeft: { type: 'navigate', direction: 'left' },
  leftStickRight: { type: 'navigate', direction: 'right' },
  rightStickUp: { type: 'scroll', direction: 'up' },
  rightStickDown: { type: 'scroll', direction: 'down' }
}

/**
 * Handles an action while a webview has the controller. Returns `false` for
 * actions the host must keep handling itself: `guide` toggles Console Mode.
 */
function handleWebviewAction(action: ValidGamepadAction): boolean {
  if (!webviewTarget || action === 'guide') return false
  const command = WEBVIEW_COMMANDS[action]
  // X focuses the URL bar, which lives in the host's WebviewControls. B hands
  // control back to the host sidebar.
  if (action === 'rightClick') webviewTarget.focusUrlBar()
  else if (action === 'back') webviewTarget.exit()
  else if (command) webviewTarget.send(command)
  return true
}

interface ActionState {
  /** When it was pressed or repeated last. 0: not pressed */
  triggeredAt?: number
  hasRepeated?: boolean
}

/** The state of every action, per controller */
let actionStates: Partial<Record<ValidGamepadAction, ActionState>>[] = []
let repeatDelay = 0
let initialRepeatDelay = 0

// user preferences, refreshed by `updateGamepadActions`
let stickDeadzone = 0.15
let buttonMapping: ButtonMapping = {}
let guideButtonDisabled = false

export const GAMEPAD_MAPPING_CHANGED_EVENT = 'gamepad-mapping-changed'
/** The library changes its order, or what it shows */
export const GAMEPAD_LIBRARY_EVENT = 'gamepad-library'

// physical button currently bound to an action (user mapping over defaults)
export const getMappedButton = (action: RemappableGamepadAction) =>
  getMappedButtonFrom(buttonMapping, action)

/**
 * Chromium scrolls a newly focused element into view, but it has no idea about
 * sticky headers, so focus can end up hidden behind them. The library and
 * settings items declare a `scroll-margin-block-start` and this call makes the
 * browser honour it after a d-pad/stick move.
 */
function scrollFocusedIntoView() {
  // two frames: the first lets Chromium apply the injected key event and move
  // focus, the second measures the final layout
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body || el.id === 'app') return
      // scroll the item container so its `scroll-margin` clears sticky chrome
      const target =
        el.closest<HTMLElement>('.gameCard, .gameListItem, .SettingRow') ?? el
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  })
}

/** Whether the library is shown, without a dialog on top */
const isInLibrary = () =>
  !!document.querySelector('.libraryFilters') && !getDialog()

/** The game that gets the focus as soon as it is loaded */
let nextCard: HTMLElement | null = null

function focusCard(card: HTMLElement) {
  const before = document.activeElement
  nextCard = card
  const tryFocus = () => {
    if (nextCard !== card) return
    // It is gone, or the user went somewhere else meanwhile
    if (!card.isConnected || document.activeElement !== before) {
      nextCard = null
      return
    }
    const link = card.querySelector('a')
    if (!link) return void requestAnimationFrame(tryFocus)
    nextCard = null
    link.focus({ preventScroll: true })
  }
  tryFocus()
}

/** A focused card stays loaded, even when it is far away */
const leaveCard = () => (document.activeElement as HTMLElement | null)?.blur()

const getCards = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.gameCardWrapper')).filter(
    (card) => card.offsetHeight
  )

// The page is loaded again after a game, and the library after a game page
const LAST_GAME = 'lastFocusedGame'

/** A game can be in the row at the top and in the list below */
const cardKey = (card: HTMLElement) =>
  [
    !!card.closest('.firstLane'),
    card.querySelector<HTMLElement>('[data-app-name]')?.dataset.appName
  ].join()

let lastGame = localStorage.getItem(LAST_GAME)

/** Written to the disk only when a game is opened or started */
function rememberGame({ target, type }: Event) {
  const card = (target as HTMLElement | null)?.closest<HTMLElement>(
    '.gameCardWrapper'
  )
  if (!card) return
  lastGame = cardKey(card)
  if (type === 'click') localStorage.setItem(LAST_GAME, lastGame)
}

/**
 * Selects the last game again, or the first one on screen if it is gone.
 * @returns Whether there is a game, or will be once the library is loaded
 */
function returnToGame(): boolean {
  if (nextCard?.isConnected) {
    // It is about to get the focus, and loads when it is near
    nextCard.scrollIntoView({ block: 'nearest' })
    return true
  }
  if (document.querySelector('.listing > .UpdateComponent')) return true
  const cards = getCards()
  const card =
    cards.find((one) => cardKey(one) === lastGame) ??
    cards.find((one) => one.getBoundingClientRect().top >= LIBRARY_HEADER) ??
    cards[0]
  if (!card) return false
  card.scrollIntoView({ block: 'nearest' })
  focusCard(card)
  return true
}

/** Opens the menu with the stores, or closes it */
function toggleFilters() {
  const menu = document.querySelector('.libraryFilters')
  const button = menu?.querySelector<HTMLButtonElement>('.dropdownButton')
  const isOpen = button?.getAttribute('aria-expanded') === 'true'
  // The menu selects its first entry when it is opened from its button
  button?.focus()
  button?.click()
  if (isOpen) returnToGame()
}

function goToFirstGame(skipTopRow = false) {
  const first = getCards().find(
    (card) => !skipTopRow || !card.closest('.firstLane')
  )
  leaveCard()
  document.body.scrollTo(0, 0)
  if (first) focusCard(first)
}

/**
 * Moves the focus from a game to the next row of its list, or a page further.
 * The browser would only look at what is visible and end up in the sidebar.
 * @returns Whether the press is dealt with
 */
function moveThroughGames(direction: 1 | -1, page = false): boolean {
  const focused = document.activeElement as HTMLElement | null
  const cards = Array.from(
    document.querySelectorAll<HTMLElement>('.gameCardWrapper'),
    (card) => ({ card, rect: card.getBoundingClientRect() })
  ).filter(({ rect }) => rect.height)
  type Card = (typeof cards)[number]
  const from =
    cards.find(({ card }) => card === nextCard) ??
    cards.find(({ card }) => card.contains(focused)) ??
    cards.find(({ rect }) => rect.top >= LIBRARY_HEADER)
  if (!from) return page

  const { left, top, height } = from.rect
  const step = page ? window.innerHeight - LIBRARY_HEADER - height : 0
  const down = ({ rect }: Card) => direction * (rect.top - top)
  const ahead = cards.filter((card) => down(card) > height / 2)
  // Up leads to the search and the filters
  if (!ahead.length) return page || direction === 1

  const closest = (list: Card[], distance: (card: Card) => number) =>
    list.reduce((a, b) => (distance(b) < distance(a) ? b : a))
  const row = closest(ahead, (card) => Math.abs(down(card) - step))
  const to = closest(
    ahead.filter((card) => Math.abs(down(card) - down(row)) < height / 2),
    ({ rect }) => Math.abs(rect.left - left)
  )

  if (page) {
    leaveCard()
    document.body.scrollBy(0, to.rect.top - top)
  } else {
    // There may be buttons between two lists
    if (to.card.parentElement !== from.card.parentElement) return false
    to.card.firstElementChild?.scrollIntoView({ block: 'nearest' })
  }

  focusCard(to.card)
  return true
}

// called whenever we update the timings in the settings
export const updateGamepadActions = async () => {
  const settings = await window.api.requestAppSettings()

  stickDeadzone = settings.gamepadDeadzone ?? 0.15
  buttonMapping = settings.gamepadButtonMapping ?? {}
  guideButtonDisabled = settings.disableGuideButton ?? false

  window.dispatchEvent(new Event(GAMEPAD_MAPPING_CHANGED_EVENT))

  repeatDelay = settings.gamepadRepeatDelay
  initialRepeatDelay = settings.gamepadInitialRepeatDelay
  actionStates = []
}

export const initGamepad = () => {
  window.api
    .requestAppSettings()
    .then((settings: AppSettings) => {
      controllerIsDisabled = settings.disableController || false
      controllerEnabledInConsole =
        settings.enableControllerInConsoleMode ?? true
    })
    .catch(() => {})

  const controllers = new Set<number>()
  let isPolling = false

  void updateGamepadActions()

  // check if an action should be triggered
  function checkAction(
    action: ValidGamepadAction,
    pressed: boolean,
    controllerIndex: number
  ) {
    const states = (actionStates[controllerIndex] ??= {})
    const data = (states[action] ??= {})

    if (!pressed) {
      data.triggeredAt = 0
      data.hasRepeated = false
      return
    }

    // A button which was already held when this started does not count
    const { triggeredAt = NaN } = data
    const now = Date.now()
    const wasActive = triggeredAt !== 0

    let shouldRepeat = false
    const isNavigation = NAVIGATION_ACTIONS.includes(action)
    const isTab = action === 'prevTab' || action === 'nextTab'
    if (
      wasActive &&
      (isNavigation ||
        action.startsWith('rightStick') ||
        (isTab && isInLibrary()))
    ) {
      let delay = SCROLL_REPEAT_DELAY
      if (isTab)
        delay = data.hasRepeated ? PAGE_REPEAT_DELAY : PAGE_REPEAT_START
      if (isNavigation) delay = repeatDelay
      if (isNavigation && !data.hasRepeated) delay += initialRepeatDelay
      if (now - triggeredAt > delay) {
        shouldRepeat = true
        data.hasRepeated = true
      }
    }

    if (!wasActive || shouldRepeat) {
      // update timestamps for repeaters
      data.triggeredAt = now

      emitControllerEvent(controllerIndex)
      // Lets CSS draw focus rings for programmatic focus, which does not
      // necessarily match `:focus-visible`.
      document.body.classList.add('gamepad-active')
      lastGamepadActionAt = now

      // Guide / PS button toggles Console Mode. Many OSes (Steam, Game Bar)
      // intercept it, so the sidebar entry is the reliable fallback.
      // The shortcut can be turned off in Settings → Gamepad.
      if (action === 'guide') {
        if (guideButtonDisabled) return
        if (document.body.classList.contains('console-launching')) return
        const inConsole = window.location.hash.startsWith('#/console')
        window.location.hash = inConsole ? '#/' : '#/console'
        return
      }

      // Console Mode uses this button (L3) for its filter, A is enough there
      if (action === 'enter' && window.location.hash.startsWith('#/console')) {
        return
      }

      // Back must not leave Console Mode
      if (
        action === 'back' &&
        window.location.hash.startsWith('#/console') &&
        document.body.classList.contains('console-ignore-back')
      ) {
        return
      }

      // Store screens: the mounted webview is the gamepad target. Hand control
      // to it on a mouse→controller hand-off; once it's driving, forward
      // processed inputs to the guest preload (`src/webviewPreload/index.ts`)
      // instead of host DOM navigation.
      // `guide` stays host-side (Console Mode).
      if (shouldEnterWebview(action)) {
        enterWebview()
        return
      }
      if (webviewHasFocus && handleWebviewAction(action)) return

      // L2/R2 switch tabs, or pages in the library. Console Mode reads
      // both itself, so never take those presses there.
      if (isTab) {
        if (isTabSwitchingBlocked()) return
        if (isInLibrary()) {
          moveThroughGames(action === 'nextTab' ? 1 : -1, true)
          return
        }
        window.dispatchEvent(
          new CustomEvent(GAMEPAD_TAB_EVENT, {
            detail: { direction: action === 'nextTab' ? 1 : -1 }
          })
        )
        return
      }

      const usesFocus =
        isNavigation ||
        ['mainAction', 'altAction', 'rightClick'].includes(action)
      if (
        (usesFocus || action === 'back') &&
        !window.location.hash.startsWith('#/console') &&
        keepFocusInDialog()
      ) {
        scrollFocusedIntoView()
        // Closing the dialog needs no second press
        if (action !== 'back') return
      }
      const el = currentElement()

      // The keys these send elsewhere would scroll away from the selected game
      if (isInLibrary()) {
        if (action === 'prevPage') return goToFirstGame()
        if (action === 'nextPage') return toggleFilters()
        if (!el && usesFocus && returnToGame()) return
        // L3 and R3, the same as in Console Mode
        if (
          ['sort', 'enter'].includes(action) &&
          !el?.closest('.Menu') &&
          !VirtualKeyboardController.isActive()
        ) {
          const isOnGame = !el || !!el.closest('.gameCardWrapper')
          window.dispatchEvent(
            new CustomEvent(GAMEPAD_LIBRARY_EVENT, { detail: action })
          )
          if (isOnGame) goToFirstGame(true)
          return
        }
      }
      if (action === 'sort') return

      // check special cases for the different actions, more details on the wiki
      switch (action) {
        case 'mainAction':
          if (isSelect() || isOption()) {
            // Opens the select or picks the option, a synthetic click would not
            action = 'enter'
          } else if (isGameCard()) {
            // Without this button, for example while it runs, A opens the game
            const button = el?.parentElement?.querySelector<HTMLButtonElement>(
              '.GameActionButton--play, .GameActionButton--install'
            )
            if (button) {
              button.click()
              return
            }
          } else if (VirtualKeyboardController.isButtonFocused()) {
            action = 'keyboardClick'
          } else if (isTextInput()) {
            // open virtual keyboard if focusing a text input
            void VirtualKeyboardController.initOrFocus()
            return
          }
          break
        case 'back':
          if (VirtualKeyboardController.isActive()) {
            // closes the keyboard if present
            VirtualKeyboardController.destroy()
            return
          } else if (isOption() || el?.closest('.Menu')) {
            action = 'esc'
          } else if (closeGameMenu()) {
            return
          } else if (el?.closest('.Modal')) {
            closeDialog()
            return
          } else if (el?.closest('.dropdown')) {
            closeDropdown()
            return
          }
          break
        case 'altAction':
          if (isGameCard()) {
            // The game page
            el?.click()
            return
          } else if (VirtualKeyboardController.isActive()) {
            VirtualKeyboardController.space()
            return
          }
          break
        case 'rightClick':
          if (VirtualKeyboardController.isActive()) {
            VirtualKeyboardController.backspace()
            return
          }
          break
        case 'padLeft':
        case 'padRight':
        case 'padUp':
        case 'padDown':
        case 'leftStickDown':
        case 'leftStickLeft':
        case 'leftStickRight':
        case 'leftStickUp':
          if (!el) {
            // if we are not focusing anything, grab focus or we are stuck unable to move around
            document.getElementById('app')?.focus()
          } else {
            switch (action) {
              case 'padLeft':
              case 'leftStickLeft':
                if (moveInTabsRow(-1)) return
                if (isSettingsRow() && moveSettingsFocusHorizontal(-1)) return
                break
              case 'padRight':
              case 'leftStickRight':
                if (moveInTabsRow(1)) return
                if (isSettingsRow() && moveSettingsFocusHorizontal(1)) return
                break
              case 'padDown':
              case 'leftStickDown':
                if (moveVerticalFocus(1)) return
                // Selects open on arrow down, which is usually not your intention
                // when navigating down with the stick, so we change the action to tab
                if (isSelect() || hasClass('Modal__closeButton')) action = 'tab'
                break
              case 'padUp':
              case 'leftStickUp':
                if (moveVerticalFocus(-1)) return
                if (isSelect()) action = 'shiftTab'
                break
            }
          }
          break
      }

      // Console Mode dialogs handle A themselves (see ConfirmDialog /
      // InstallOverlay); clicking the focused button here too would run the
      // action twice.
      if (
        action === 'mainAction' &&
        document.body.classList.contains('console-modal-open')
      ) {
        return
      }

      if (action === 'mainAction') {
        currentElement()?.click()
      } else if (action === 'keyboardClick') {
        // we have to do this for the keyboard because:
        // simulated clicks break when zoomed in
        // normal `.click()` calls don't work because the buttons are divs
        const button = currentElement()
        const buttonCode = button?.dataset.skbtn
        if (buttonCode) VirtualKeyboardController.typeCharacter(buttonCode)
      } else {
        // we have to tell Electron to simulate key presses
        // so the spatial navigation works
        if (action !== 'rightClick') {
          void window.api.gamepadAction({ action }).then(() => {
            if (NAVIGATION_ACTIONS.includes(action)) scrollFocusedIntoView()
          })
        } else {
          const data = metadata()
          if (data) {
            void window.api.gamepadAction({ action, metadata: data })
          } else {
            console.error(
              'Got controller action that requires metadata, but we have no metadata'
            )
          }
        }
      }
    }
  }

  const currentElement = () => {
    // `<body>` can't be a focus target, so `:focus` would return null there.
    // Reading `activeElement` keeps the "nothing focused" state explicit.
    const el = document.activeElement as HTMLElement | null
    if (!el || el === document.body || el === document.documentElement) return

    // `#app` is only focused to give spatial navigation a starting point
    if (el.id === 'app') return

    // we can't call `click` in svg elements, so we use its parent
    if (el.tagName === 'svg') return el.parentElement

    return el
  }

  const hasClass = (name: string) =>
    !!currentElement()?.classList.contains(name)
  const parentHasClass = (name: string) =>
    !!currentElement()?.parentElement?.classList.contains(name)

  const isSelect = () => currentElement()?.tagName === 'SELECT'
  const isTextInput = () => {
    const el = currentElement()
    return el instanceof HTMLInputElement && el.type === 'text'
  }
  const isGameCard = () =>
    parentHasClass('gameCard') || parentHasClass('gameListItem')
  const isOption = () => currentElement()?.tagName === 'OPTION'
  const isSlider = () => hasClass('Slider')

  function isSettingsRow() {
    const el = currentElement()
    if (!el || isOption()) return false
    // Multi-line fields and sliders keep the arrow keys. Single-line text
    // fields navigate vertically: up/down only moves the caret there, which
    // left fields like the Legendary binary path as dead ends.
    if (el.tagName === 'TEXTAREA' || isSlider()) return false
    // In the dialog of a game, everything is walked through
    if (el.closest('.settingsDialogContent')) return true
    if (!el.closest('.Settings')) return false

    // An empty search field must not become a dead end: Down enters the
    // active panel, Up leaves it to the spatial navigation. With a query the
    // suggestions own the arrows.
    if (el.closest('.settingsSearchRow')) {
      return el.tagName === 'INPUT' && (el as HTMLInputElement).value === ''
    }

    // Nav and the tab bar keep their own/spatial navigation; only the active
    // settings pane should walk the form sequentially.
    if (
      el.closest('.settingsNav, .settingsSidebar') ||
      el.closest('[role="tablist"]')
    ) {
      return false
    }

    const scope = getActiveSettingsScope()
    return !!scope?.contains(el)
  }

  /**
   * Vertical focus step for games, the settings form and sliders. Returns
   * true when the press belongs to the focus order (whether or not it moved)
   * so the caller does not send the arrow key to the control.
   */
  function moveVerticalFocus(direction: 1 | -1): boolean {
    if (currentElement()?.closest('.gameCard, .gameListItem')) {
      return moveThroughGames(direction)
    }
    const onSlider = isSlider()
    if (!onSlider && !isSettingsRow()) return false

    if (moveSettingsFocus(direction)) {
      scrollFocusedIntoView()
      return true
    }
    if (!onSlider) return false

    // A slider outside the settings (the Discounts price and rating filters)
    // has no pane to walk and the arrow keys belong to the slider: keep the
    // sequential focus move, or the value changes and the focus stays trapped.
    if (moveFocusSequentially(direction)) scrollFocusedIntoView()
    return true
  }

  function closeDialog() {
    currentElement()
      ?.closest('.Modal')
      ?.querySelector<HTMLButtonElement>('.Modal__closeButton')
      ?.click()
  }

  function closeDropdown() {
    const button = currentElement()
      ?.closest('.dropdownContainer')
      ?.querySelector<HTMLButtonElement>('.dropdownButton')
    // close selection, return focus to button
    button?.click()
    button?.focus()
    if (isInLibrary()) returnToGame()
  }

  function metadata() {
    const el = currentElement()
    if (!el) return
    const rect = el.getBoundingClientRect()
    return {
      elementTag: el.tagName,
      x: Math.round(rect.x + rect.width / 2),
      y: Math.round(rect.y + rect.height / 2)
    }
  }

  // Chromium formats ids differently per platform
  // ("... Vendor: 28de ..." on Windows, "28de-11ff-name" on macOS)
  const isValveGamepad = (gamepad: Gamepad) => /28de/i.test(gamepad.id)

  /**
   * Steam Input adds a virtual gamepad for a real one, so without this each
   * press counts twice. Both have nearly the same timestamp.
   */
  const isMaskedGamepad = (gamepads: (Gamepad | null)[], gamepad: Gamepad) =>
    !isValveGamepad(gamepad) &&
    gamepads.some(
      (other) =>
        other &&
        isValveGamepad(other) &&
        Math.abs(other.timestamp - gamepad.timestamp) <= 10
    )

  // Per axis/controller latch so sticks engage and release with different
  // thresholds. Without it a worn stick parked near the threshold repeats the
  // same direction every frame.
  const STICK_ENGAGE_OFFSET = 0.35
  const STICK_RELEASE_OFFSET = 0.15
  const activeAxes = new Map<string, boolean>()

  function withStickHysteresis(
    axes: readonly number[],
    controllerIndex: number
  ) {
    return axes.map((value, axisIndex) => {
      // only the analog stick axes are normalised; d-pad axes (4+) must keep
      // their raw values because the clone layouts read exact positions
      if (axisIndex > 3) return value

      const key = `${controllerIndex}:${axisIndex}`
      const isActive = activeAxes.get(key) ?? false
      const threshold = isActive
        ? stickDeadzone + STICK_RELEASE_OFFSET
        : stickDeadzone + STICK_ENGAGE_OFFSET
      const nextActive = Math.abs(value) > threshold
      activeAxes.set(key, nextActive)

      // the layouts only compare against a fixed threshold, so a pressed axis
      // is reported as fully tilted
      return nextActive ? Math.sign(value) : 0
    })
  }

  function readControllers() {
    // `document.hasFocus()` (instead of a `window.blur` flag) is intentional:
    // focusing a store <webview> fires `blur` on the host but the window still
    // owns focus, and a blur flag would disable the pad.
    if (!document.hasFocus()) return
    if (isControllerNavDisabled() || gamepadPassthrough) return

    const gamepads = navigator.getGamepads()
    for (const index of controllers) {
      const controller = gamepads[index]
      if (!controller || isMaskedGamepad(gamepads, controller)) continue
      try {
        readGamepad(
          detectGamepadLayout(controller.id),
          controller.buttons,
          withStickHysteresis(controller.axes, index),
          (action, pressed) => checkAction(action, pressed, index),
          buttonMapping
        )
      } catch (error) {
        console.log('Gamepad error:', error)
      }
    }
  }

  // check all the buttons and axes every frame if gamepads are connected
  function updateStatus() {
    readControllers()
    isPolling = controllers.size > 0
    if (!isPolling) return
    // Input only counts with the focus, so there is no hurry without it, for
    // example while a game runs
    if (document.hasFocus()) requestAnimationFrame(updateStatus)
    else setTimeout(updateStatus, 250)
  }

  function addGamepad(gamepad: Gamepad) {
    // Ignore Logitech's G29 Driving Force Racing Wheel
    if (/046d.*c24f/i.test(gamepad.id)) return
    console.log(`Gamepad added: ${gamepad.id}`)
    controllers.add(gamepad.index)
    if (!isPolling) {
      isPolling = true
      requestAnimationFrame(updateStatus)
    }
  }

  function removeGamepad(gamepad: Gamepad) {
    console.log(`Gamepad removed: ${gamepad.id}`)
    controllers.delete(gamepad.index)

    // if controller was the current controller, reset, emit and drop the
    // controller focus styling even when another pad is still connected
    if (gamepad.index === currentController) {
      clearGamepadActive()
      emitControllerEvent(-1)
    }

    if (!controllers.size) clearGamepadActive()
  }

  const onKeyboardInput = () => {
    // Ignore the synthetic keys Zero sends right after a controller press.
    if (Date.now() - lastGamepadActionAt > 500) clearGamepadActive()
  }

  const onModalFocus = (event: FocusEvent) => {
    const dialog = (event.target as HTMLElement).closest(MODAL_SELECTOR)
    // The settings select their first control when they open with a controller
    if (dialog && !dialog.querySelector('.settingsDialogContent')) {
      clearGamepadActive()
    }
  }

  window.addEventListener('blur', clearGamepadActive)
  window.addEventListener('keydown', onKeyboardInput, true)
  document.addEventListener('focusin', onModalFocus, true)
  document.addEventListener('focusin', rememberGame)
  document.addEventListener('click', rememberGame, true)

  function onMouseMove() {
    clearGamepadActive()
    emitControllerEvent(-1)
  }

  /** Tells which controller is in use, -1 for none */
  function emitControllerEvent(controllerIndex: number) {
    if (currentController === controllerIndex) return
    const controllerId =
      controllerIndex === -1 ? '' : navigator.getGamepads()[controllerIndex]?.id
    if (controllerId === undefined) return

    currentController = controllerIndex
    window.dispatchEvent(
      new CustomEvent('controller-changed', { detail: { controllerId } })
    )
    if (controllerId) {
      window.addEventListener('mousemove', onMouseMove, { once: true })
    }
  }

  // Chromium does not always report the ones connected before this page
  for (const gamepad of navigator.getGamepads()) {
    if (gamepad) addGamepad(gamepad)
  }
  window.addEventListener('gamepadconnected', (e) => addGamepad(e.gamepad))
  window.addEventListener('gamepaddisconnected', (e) =>
    removeGamepad(e.gamepad)
  )

  window.addEventListener('pointerdown', clearGamepadActive, true)
}

// True when controller nav is blocked
export const isControllerNavDisabled = () => {
  const inConsoleMode = window.location.hash.startsWith('#/console')
  return controllerIsDisabled && !(controllerEnabledInConsole && inConsoleMode)
}

// Entry combo follows the override setting
export const isConsoleEntryDisabled = () =>
  controllerIsDisabled && !controllerEnabledInConsole

export const setControllerEnabledInConsole = (value: boolean) => {
  controllerEnabledInConsole = value
}

export const toggleControllerIsDisabled = (value = !controllerIsDisabled) => {
  controllerIsDisabled = value
}
