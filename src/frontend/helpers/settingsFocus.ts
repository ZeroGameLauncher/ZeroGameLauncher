/*
 * DOM focus helpers for gamepad navigation. Settings and tab panels are
 * vertical forms, so the gamepad walks focus in DOM order instead of relying
 * on spatial navigation, which prefers nearby columns.
 */

export const GAMEPAD_SKIP_ATTR = 'data-gamepad-skip'
export const GAMEPAD_TAB_EVENT = 'gamepad-tab'
export const GAMEPAD_TABLIST_EVENT = 'gamepad-tablist-changed'

const CONTROL_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), ' +
  'select:not([disabled]), textarea:not([disabled]), ' +
  '[tabindex]:not([tabindex="-1"])'

export const MODAL_SELECTOR = '[role="dialog"], [aria-modal="true"]'

function isGamepadFocusable(element: HTMLElement): boolean {
  if (element.closest(`[${GAMEPAD_SKIP_ATTR}]`)) return false
  if (element.hasAttribute('disabled')) return false
  if (element.getAttribute('aria-disabled') === 'true') return false
  if (element.hidden || element.getClientRects().length === 0) return false

  return element.tabIndex >= 0
}

export function getFocusableControls(scope: HTMLElement): HTMLElement[] {
  return Array.from(
    scope.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)
  ).filter(isGamepadFocusable)
}

export function getActiveSettingsScope(): HTMLElement | null {
  const modal =
    document.querySelector<HTMLElement>('.settingsDialogContent') ??
    document.querySelector<HTMLElement>('.InstallModal__content')
  const pane =
    modal && modal.getClientRects().length > 0
      ? modal
      : document.querySelector<HTMLElement>('.settingsPane')
  if (!pane) return null

  // Games settings can nest tab panels; the last visible one is the active
  // panel in DOM order.
  const panels = Array.from(
    pane.querySelectorAll<HTMLElement>('[role="tabpanel"]')
  ).filter((panel) => !panel.hidden && panel.getClientRects().length > 0)

  return panels.at(-1) ?? pane
}

export function clearGamepadRowFocus() {
  document
    .querySelectorAll('.SettingRow.gamepad-focus')
    .forEach((row) => row.classList.remove('gamepad-focus'))
  for (const attribute of [
    'data-gamepad-focused',
    'data-gamepad-tab-focused'
  ]) {
    document
      .querySelectorAll(`[${attribute}]`)
      .forEach((element) => element.removeAttribute(attribute))
  }
}

function focusMarked(element: HTMLElement, attribute: string) {
  clearGamepadRowFocus()
  element.focus()
  element.setAttribute(attribute, 'true')
  element.addEventListener(
    'focusout',
    () => element.removeAttribute(attribute),
    { once: true }
  )
}

function focusControl(element: HTMLElement) {
  focusMarked(element, 'data-gamepad-focused')

  const row = element.closest<HTMLElement>('.SettingRow')
  row?.classList.add('gamepad-focus')
  element.addEventListener(
    'focusout',
    () => row?.classList.remove('gamepad-focus'),
    { once: true }
  )
}

export function focusTabControl(tab: HTMLElement) {
  focusMarked(tab, 'data-gamepad-tab-focused')
}

/** Focuses the control before or after the current one, if there is one */
function focusNeighbour(scope: HTMLElement, direction: 1 | -1): boolean {
  const controls = getFocusableControls(scope)
  const current = controls.indexOf(document.activeElement as HTMLElement)
  const next = current === -1 ? undefined : controls[current + direction]
  if (next) focusControl(next)
  return !!next
}

export function focusFirstControlIn(scope: HTMLElement): boolean {
  const controls = getFocusableControls(scope)
  if (!controls.length) return false

  const target =
    controls.find((element) => element.closest('.ToggleSwitch')) ?? controls[0]

  focusControl(target)
  return true
}

export function focusFirstSettingsControl(): boolean {
  const scope = getActiveSettingsScope()
  return scope ? focusFirstControlIn(scope) : false
}

const getDialog = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]')).at(
    -1
  )

/** Whether a dialog covers the page, also while nothing in it has the focus */
export const isDialogOpen = () => !!getDialog()

let lastInDialog: { dialog: HTMLElement; control: HTMLElement; index: number }

/** Called for everything that gets the focus */
export function rememberDialogFocus(target: HTMLElement) {
  const dialog = target.closest<HTMLElement>('[aria-modal="true"]')
  if (!dialog) return
  const index = getFocusableControls(dialog).indexOf(target)
  if (index !== -1) lastInDialog = { dialog, control: target, index }
}

/**
 * A control that disappears or gets disabled when it is used loses the focus,
 * and the page behind the dialog would get it. Goes back to that control, or
 * to the one in its place.
 * @returns Whether the focus was lost
 */
export function returnToDialog(): boolean {
  const dialog = getDialog()
  const active = document.activeElement
  if (!dialog) return false
  const isLost = dialog.contains(active)
    ? active === dialog
    : !active?.closest('.Menu, .simple-keyboard-wrapper')
  if (!isLost) return false

  const controls = getFocusableControls(dialog)
  if (lastInDialog?.dialog === dialog) {
    const { control, index } = lastInDialog
    const next = controls.includes(control)
      ? control
      : controls[Math.min(index, controls.length - 1)]
    if (next) focusControl(next)
  } else if (
    !dialog.querySelector('.settingsDialogContent') ||
    !focusFirstSettingsControl()
  ) {
    const first =
      controls.find((one) => !one.matches('.Modal__closeButton')) ?? controls[0]
    if (first) focusControl(first)
  }
  return true
}

export function moveSettingsFocus(direction: 1 | -1): boolean {
  const scope = getActiveSettingsScope()
  if (!scope) return false

  if (focusNeighbour(scope, direction)) return true

  // Empty search: Down enters the active panel. Other out-of-scope focus
  // (nav/tab bar) keeps spatial navigation.
  const active = document.activeElement
  const inEmptySearch =
    active instanceof HTMLInputElement &&
    !!active.closest('.settingsSearchRow') &&
    active.value === ''
  return direction === 1 && inEmptySearch && focusFirstControlIn(scope)
}

/**
 * Focus order step for a control the settings walk cannot reach. Sliders keep
 * the arrow keys for their value, so a slider outside the settings (the
 * Discounts price and rating filters) can only be left by walking the focus
 * order. That walk stays inside the settings pane whenever the pane owns the
 * focus, so a settings slider never jumps to the page behind it.
 */
export function moveFocusSequentially(direction: 1 | -1): boolean {
  const active = document.activeElement as HTMLElement | null
  const settingsScope = getActiveSettingsScope()
  const scope =
    settingsScope && active && settingsScope.contains(active)
      ? settingsScope
      : document.body

  return focusNeighbour(scope, direction)
}

function isTextEditingControl(element: HTMLElement | null): boolean {
  if (!element) return false

  if (element.tagName === 'TEXTAREA') return true
  if (element.tagName !== 'INPUT') return false

  const type = (element as HTMLInputElement).type
  return !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(type)
}

function isEditingControl(element: HTMLElement | null): boolean {
  if (!element) return false
  if (element.closest('[contenteditable="true"]')) return true
  return element.tagName === 'SELECT' || isTextEditingControl(element)
}

export function moveSettingsFocusHorizontal(direction: 1 | -1): boolean {
  const active = document.activeElement as HTMLElement | null
  const row = active?.closest<HTMLElement>('.SettingRow')
  if (!row || isTextEditingControl(active)) return false

  return focusNeighbour(row, direction)
}

const TABS_ROW = '.settingsTabsRow'

/** Moves between the tabs of a game's settings and the button next to them */
export function moveInTabsRow(direction: 1 | -1): boolean {
  const active = document.activeElement as HTMLElement | null
  const row = active?.closest(TABS_ROW)
  if (!row) return false

  const buttons = Array.from(
    row.querySelectorAll<HTMLElement>('button:not(:disabled)')
  )
  const next = buttons[buttons.indexOf(active!) + direction]
  if (next?.matches('[role="tab"]')) focusTabControl(next)
  else if (next) focusControl(next)
  return true
}

/** Between that row and the settings below it, without leaving the dialog */
export function moveAcrossTabsRow(direction: 1 | -1): boolean {
  const row = document.querySelector<HTMLElement>(TABS_ROW)
  if (!row) return false
  if (row.contains(document.activeElement)) {
    return direction === 1 && focusFirstSettingsControl()
  }
  const tab = row.querySelector<HTMLElement>('[aria-selected="true"]')
  // There can be a button below the settings
  if (direction === 1) focusNeighbour(row.parentElement!, 1)
  else if (tab) focusTabControl(tab)
  return true
}

export function getVisibleTabButtons(tablist: HTMLElement): HTMLElement[] {
  return Array.from(
    tablist.querySelectorAll<HTMLElement>('[role="tab"]')
  ).filter(
    (tab) =>
      !tab.hasAttribute('disabled') &&
      tab.getAttribute('aria-disabled') !== 'true' &&
      tab.getClientRects().length > 0
  )
}

const isGamepadTabList = (list: HTMLElement) =>
  list.dataset.gamepadTabs === 'true'

let lastGamepadTabList: HTMLElement | null = null

const isValidGamepadTabList = (list: HTMLElement | null): list is HTMLElement =>
  !!list &&
  list.isConnected &&
  isGamepadTabList(list) &&
  list.getClientRects().length > 0 &&
  getVisibleTabButtons(list).length > 1

function getControllingTabList(panel: HTMLElement): HTMLElement | null {
  if (!panel.id) return null

  const pane = panel.closest<HTMLElement>(
    '.settingsPane, .settingsDialogContent'
  )
  const controllingTabs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="tab"]')
  ).filter((tab) => tab.getAttribute('aria-controls') === panel.id)

  // The narrow settings sidebar and the inner GamesSettings tabs can share the
  // same legacy ids. Prefer the tablist living in the panel's own pane.
  const controllingTab =
    controllingTabs.find((tab) => {
      const list = tab.closest<HTMLElement>('[role="tablist"]')
      return (
        pane &&
        list?.closest<HTMLElement>('.settingsPane, .settingsDialogContent') ===
          pane
      )
    }) ?? controllingTabs[0]

  return controllingTab?.closest<HTMLElement>('[role="tablist"]') ?? null
}

function resolveTabListForTarget(
  target: HTMLElement | null
): HTMLElement | null {
  if (!target) return null

  const focusedList = target.closest<HTMLElement>('[role="tablist"]')
  if (focusedList) return focusedList

  const panel = target.closest<HTMLElement>('[role="tabpanel"]')
  return panel ? getControllingTabList(panel) : null
}

export function rememberGamepadTabListForFocus(target: HTMLElement | null) {
  if (!target) return

  const modal = target.closest<HTMLElement>(MODAL_SELECTOR)
  if (modal && (!lastGamepadTabList || !modal.contains(lastGamepadTabList))) {
    // A different modal took focus: never carry the previous tablist across.
    lastGamepadTabList = null
  }

  const list = resolveTabListForTarget(target)
  if (isValidGamepadTabList(list)) {
    lastGamepadTabList = list
  }
}

export function forgetGamepadTabList(list: HTMLElement | null) {
  if (!list || lastGamepadTabList === list) lastGamepadTabList = null
}

export function getPreferredTabList(): HTMLElement | null {
  const active = document.activeElement as HTMLElement | null
  if (isEditingControl(active)) return null

  const fromFocus = resolveTabListForTarget(active)

  if (fromFocus) {
    if (isValidGamepadTabList(fromFocus)) {
      lastGamepadTabList = fromFocus
      return fromFocus
    }

    // Focus is inside a tablist or panel that is not opted in, so it must not
    // fall back to a different tablist elsewhere on the page.
    return null
  }

  const activeModal = active?.closest<HTMLElement>(MODAL_SELECTOR)

  // A modal that does not own the remembered tablist breaks the chain.
  if (
    activeModal &&
    lastGamepadTabList &&
    !activeModal.contains(lastGamepadTabList)
  ) {
    lastGamepadTabList = null
    return null
  }

  // No focus in a tablist or panel: only the last one that had focus may
  // respond. Without history (or if it disappeared) this is a no-op.
  if (isValidGamepadTabList(lastGamepadTabList)) return lastGamepadTabList

  return null
}

export function hasSwitchableTablist(): boolean {
  return getPreferredTabList() !== null
}

export function isTabSwitchingBlocked(): boolean {
  if (typeof window === 'undefined') return true
  if (window.location.hash.startsWith('#/console')) return true
  if (document.body.classList.contains('console-launching')) return true
  if (document.body.classList.contains('console-modal-open')) return true
  return !!document.querySelector('.consoleLaunchOverlay')
}

export function scrollTabPanelToTop(tab: HTMLElement) {
  const panelId = tab.getAttribute('aria-controls')
  const panel = panelId ? document.getElementById(panelId) : null
  if (!panel) return

  panel.scrollTop = 0

  let parent = panel.parentElement
  while (parent) {
    const overflow = getComputedStyle(parent).overflowY
    if (
      (overflow === 'auto' || overflow === 'scroll') &&
      parent.scrollHeight > parent.clientHeight
    ) {
      parent.scrollTop = 0
      return
    }
    parent = parent.parentElement
  }

  // The settings page itself scrolls the document rather than a pane.
  if (panel.closest('.Settings')) {
    window.scrollTo({ top: 0 })
  }
}

/**
 * Moves the focus into the settings for somebody with a controller, unless
 * mouse or keyboard were used since. Tries for a while, because the page may
 * still be loading. Returns a function which stops it.
 */
export function enterSettingsWithGamepad(
  tookOver: { current: boolean },
  isConnected: boolean
): (() => void) | undefined {
  const { body } = document
  const isActive = () => body.classList.contains('gamepad-active')
  const getFocused = () => {
    const active = document.activeElement
    return active === body || active?.id === 'app' ? null : active
  }

  const wasActive = isActive()
  if (!wasActive && (tookOver.current || !isConnected || getFocused())) return
  tookOver.current = false
  body.classList.add('gamepad-active')

  let timer: ReturnType<typeof setTimeout> | undefined
  const attempt = (retries: number) => {
    const focused = getFocused()
    // The focus stays on the section list after a normal page change. Search
    // and controls keep it.
    const mayMove = focused
      ? wasActive && isActive() && !!focused.closest('.settingsNav')
      : !wasActive || isActive()
    if (tookOver.current || !mayMove) return
    if (focusFirstSettingsControl() || !retries) return
    timer = setTimeout(() => attempt(retries - 1), 50)
  }
  attempt(40)
  return () => clearTimeout(timer)
}
