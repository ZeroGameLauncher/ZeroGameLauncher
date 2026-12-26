// Preload script injected into store webviews (Epic, GOG, Amazon, Zoom).
// Runs in the guest WebContents. The host parses gamepad input and forwards
// high-level commands here via `webview.send('zero-webview', cmd)` (see
// `src/frontend/helpers/gamepad.ts` → `handleWebviewAction`). This file only
// knows how to act on those commands against the guest DOM, it never polls
// gamepads or duplicates parsing logic from the frontend.
//
// IMPORTANT: we must NOT move real DOM focus into the guest. Chromium only
// delivers Gamepad API input to the *focused* document, so focusing the guest
// would blur the host and kill the host's gamepad polling, the input loop
// that feeds us these commands. Instead we track our own "virtual cursor"
// element and highlight it manually, leaving real focus in the host.
//
// Built by electron-vite into `build/preload/webviewPreload.js`; see
// `electron.vite.config.ts` and `src/backend/constants/paths.ts`.

// eslint-disable-next-line no-restricted-imports
import { ipcRenderer } from 'electron'
import { onHistoryStep } from 'common/history_step'
import { NavigateDirection, WebviewCommand } from 'frontend/helpers/gamepad'

// --- Back and forward keys and mouse buttons ---
// Zero goes back itself once this page cannot
onHistoryStep((step) => ipcRenderer.sendToHost('zero-history', step))

// --- Virtual cursor ---
// A custom highlight decoupled from native focus (see file header). Stores hide
// :focus outlines anyway, so a forced attribute-based ring is more reliable.

const CURSOR_ATTR = 'data-zero-cursor'

let cursorEl: HTMLElement | null = null

function injectCursorStyle() {
  const style = document.createElement('style')
  style.setAttribute('data-zero-cursor-style', '')
  style.textContent = `[${CURSOR_ATTR}] { outline: 3px solid #ffae00 !important; outline-offset: 2px !important; }`
  document.documentElement.appendChild(style)
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', injectCursorStyle, {
    once: true
  })
} else {
  injectCursorStyle()
}

function setCursor(el: HTMLElement | null) {
  if (cursorEl !== el) cursorEl?.removeAttribute(CURSOR_ATTR)
  cursorEl = el
  if (el) {
    el.setAttribute(CURSOR_ATTR, '')
    el.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'smooth'
    })
  }
}

// The cursor element, but only if it's still in the DOM and visible. Store
// pages swap content out from under us, so we can't trust a stale reference.
function currentCursor(): HTMLElement | null {
  return cursorEl?.isConnected && isVisible(cursorEl) ? cursorEl : null
}

// --- Spatial navigation helpers ---

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]),' +
  ' select:not([disabled]), textarea:not([disabled]),' +
  ' [tabindex]:not([tabindex="-1"]), [role="button"], [role="link"]'

function isVisible(el: HTMLElement): boolean {
  if (!el.offsetParent && el.tagName !== 'BODY') {
    const style = window.getComputedStyle(el)
    if (style.position !== 'fixed') return false
  }
  const r = el.getBoundingClientRect()
  if (r.width === 0 || r.height === 0) return false
  // include elements just off-screen so navigation can pull them in
  const vh = window.innerHeight
  const vw = window.innerWidth
  return (
    r.bottom > -200 && r.top < vh + 200 && r.right > -200 && r.left < vw + 200
  )
}

function getFocusables(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  ).filter(isVisible)
}

function pickInitialFocus(): HTMLElement | null {
  const [first] = getFocusables()
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)
  return first?.el ?? null
}

function navigate(direction: NavigateDirection) {
  const current = currentCursor() ?? pickInitialFocus()
  if (!current) return

  // No cursor yet (first move after entering): just show it where we are.
  if (current !== cursorEl) {
    setCursor(current)
    return
  }

  const curRect = current.getBoundingClientRect()
  const cx = curRect.left + curRect.width / 2
  const cy = curRect.top + curRect.height / 2

  let best: HTMLElement | null = null
  let bestScore = Infinity

  const horizontal = direction === 'left' || direction === 'right'
  const sign = direction === 'right' || direction === 'down' ? 1 : -1

  for (const cand of getFocusables()) {
    if (cand === current) continue
    const r = cand.getBoundingClientRect()
    const dx = r.left + r.width / 2 - cx
    const dy = r.top + r.height / 2 - cy
    const along = (horizontal ? dx : dy) * sign
    const across = Math.abs(horizontal ? dy : dx)
    if (along <= 8 || across > along * 1.5) continue

    const score = Math.hypot(dx, dy) + across * 2
    if (score < bestScore) {
      bestScore = score
      best = cand
    }
  }

  if (best) {
    setCursor(best)
  } else if (!horizontal) {
    // Nothing to select there: scroll instead
    window.scrollBy({ top: 400 * sign, behavior: 'smooth' })
  }
}

function activateCursor() {
  const el = currentCursor()
  if (!el) return
  // Text fields need real focus so the user can type; everything else is
  // driven by a synthetic click, which works without the frame being focused.
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable) {
    el.focus()
  } else if (typeof el.click === 'function') {
    el.click()
  }
}

function focusFirstSearchInput() {
  const candidates = document.querySelectorAll<HTMLElement>(
    'input[type="search"], input[type="text"], input[role="searchbox"], [role="search"] input'
  )
  const input = Array.from(candidates).find(isVisible)
  if (!input) return
  setCursor(input)
  input.focus()
}

// --- Command dispatch ---

function handleCommand(cmd: WebviewCommand) {
  switch (cmd.type) {
    case 'enter':
      // Arm the cursor when the host hands control to us.
      setCursor(currentCursor() ?? pickInitialFocus())
      break
    case 'exit':
      setCursor(null)
      break
    case 'click':
      activateCursor()
      break
    case 'goBack':
      if (history.length > 1) history.back()
      break
    case 'goForward':
      history.forward()
      break
    case 'focusSearch':
      focusFirstSearchInput()
      break
    case 'navigate':
      navigate(cmd.direction)
      break
    case 'scroll':
      window.scrollBy({ top: cmd.direction === 'down' ? 60 : -60 })
      break
  }
}

ipcRenderer.on('zero-webview', (_e, cmd: WebviewCommand) => {
  if (cmd && typeof cmd === 'object' && typeof cmd.type === 'string') {
    handleCommand(cmd)
  }
})
