const KEYS: Record<string, number> = { BrowserBack: -1, BrowserForward: 1 }
const BUTTONS: Record<number, number> = { 3: -1, 4: 1 }

/** Calls back for the back (-1) and forward (1) keys and mouse buttons */
export function onHistoryStep(callback: (step: number) => void) {
  const handle = (event: Event, step?: number) => {
    if (!step) return
    event.preventDefault()
    callback(step)
  }
  const onKeyDown = (event: KeyboardEvent) =>
    handle(event, event.repeat ? undefined : KEYS[event.key])
  const onMouseUp = (event: MouseEvent) => handle(event, BUTTONS[event.button])

  // Before dialogs and menus, which keep keys to themselves
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('mouseup', onMouseUp, true)
  return () => {
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('mouseup', onMouseUp, true)
  }
}
