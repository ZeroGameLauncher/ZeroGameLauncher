import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject
} from 'react'
import { useNavigate } from 'react-router-dom'

import {
  isConsoleEntryDisabled,
  isControllerNavDisabled,
  PAGE_REPEAT_DELAY,
  PAGE_REPEAT_START
} from 'frontend/helpers/gamepad'
import {
  BTN_R2,
  BTN_SELECT,
  detectControllerLayout,
  type ControllerLayout
} from './controller'

const getGamepads = () =>
  Array.from(navigator.getGamepads()).filter((gp): gp is Gamepad => !!gp)

const isPressed = (btn: GamepadButton | undefined) =>
  !!btn && (btn.pressed || btn.value > 0.5)

const areHeld = (buttons: number[]) =>
  getGamepads().some((gp) => buttons.every((i) => isPressed(gp.buttons[i])))

// Same gate the global gamepad helper applies: ignore input while the window
// is in the background (e.g. a game is running) or the user disabled it.
const isInputBlocked = () => isControllerNavDisabled() || !document.hasFocus()

// One loop for all hooks below, running only while a gamepad is connected
const checks = new Set<() => void>()
let isPolling = false

const poll = () => {
  checks.forEach((check) => check())
  isPolling = !!checks.size && getGamepads().length > 0
  if (!isPolling) return
  // Only the quit combo counts without the focus, and that one is held
  if (document.hasFocus()) requestAnimationFrame(poll)
  else setTimeout(poll, 100)
}

const startPolling = () => {
  if (isPolling) return
  isPolling = true
  requestAnimationFrame(poll)
}

window.addEventListener('gamepadconnected', startPolling)

/** Reports when all `buttons` of a controller get pressed or released */
function useHeldButtons(
  buttons: number[],
  onChange: (held: boolean) => void,
  enabled: boolean,
  isBlocked: () => boolean
) {
  const latest = useRef({ onChange, isBlocked })
  latest.current = { onChange, isBlocked }
  // Stable key avoids re-running on rerenders
  const key = buttons.join()

  useEffect(() => {
    if (!enabled) return
    const indices = key.split(',').map(Number)
    // A button still held from the press which mounted this hook does not
    // count: only a new press does.
    let held = areHeld(indices)

    const check = () => {
      const now = !latest.current.isBlocked() && areHeld(indices)
      if (now === held) return
      held = now
      latest.current.onChange(now)
    }
    checks.add(check)
    startPolling()
    return () => {
      checks.delete(check)
    }
  }, [key, enabled])
}

const never = () => false

export const useGamepadButtonPress = (
  button: number,
  onPress: () => void,
  enabled = true
) =>
  useHeldButtons(
    [button],
    (held) => {
      if (held && !isInputBlocked()) onPress()
    },
    enabled,
    never
  )

export const useGamepadButtonHold = (
  button: number,
  onChange: (held: boolean) => void,
  enabled = true
) => useHeldButtons([button], onChange, enabled, isInputBlocked)

/** Acts when the button gets pressed, and again and again while it is held */
export function useGamepadButtonRepeat(
  button: number,
  onPress: () => void,
  enabled = true
) {
  const [isHeld, setIsHeld] = useState(false)
  const latest = useRef(onPress)
  latest.current = onPress
  useGamepadButtonHold(button, setIsHeld, enabled)

  useEffect(() => {
    if (!enabled) setIsHeld(false)
    if (!enabled || !isHeld) return
    let timer: number
    const press = (delay: number) => {
      latest.current()
      timer = window.setTimeout(press, delay, PAGE_REPEAT_DELAY)
    }
    press(PAGE_REPEAT_START)
    return () => window.clearTimeout(timer)
  }, [isHeld, enabled])
}

/** View+R2, which also works while the window is in the background */
export const useQuitCombo = (
  onChange: (held: boolean) => void,
  enabled = true,
  isBlocked = isControllerNavDisabled
) => useHeldButtons([BTN_SELECT, BTN_R2], onChange, enabled, isBlocked)

export const isGamepadButtonHeld = (button: number) =>
  !isControllerNavDisabled() && areHeld([button])

export function useGamepadInfo() {
  const [connected, setConnected] = useState(false)
  const [layout, setLayout] = useState<ControllerLayout>('xbox')

  useEffect(() => {
    const refresh = () => {
      const [first] = getGamepads()
      setConnected(!!first)
      if (first) setLayout(detectControllerLayout(first.id))
    }

    refresh()
    window.addEventListener('gamepadconnected', refresh)
    window.addEventListener('gamepaddisconnected', refresh)
    return () => {
      window.removeEventListener('gamepadconnected', refresh)
      window.removeEventListener('gamepaddisconnected', refresh)
    }
  }, [])

  return { connected, layout }
}

export function useColumnCount(
  cardRefs: RefObject<Array<HTMLElement | null>>,
  cardsLength: number
) {
  const [columns, setColumns] = useState(1)

  useLayoutEffect(() => {
    const compute = () => {
      const cards = (cardRefs.current ?? []).filter((el) => !!el)
      const nextRow = cards.findIndex(
        (card) => card.offsetTop !== cards[0].offsetTop
      )
      setColumns(Math.max(1, nextRow < 0 ? cards.length : nextRow))
    }
    compute()
    window.addEventListener('resize', compute)
    return () => window.removeEventListener('resize', compute)
  }, [cardRefs, cardsLength])

  return columns
}

/** Runs `onComplete` once something was held for 3 seconds */
export function useHold(active: boolean, onComplete: () => void) {
  const [isHolding, setIsHolding] = useState(false)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete

  useEffect(() => {
    if (!active) setIsHolding(false)
    if (!active || !isHolding) return
    const timer = window.setTimeout(() => {
      setIsHolding(false)
      onCompleteRef.current()
    }, 3000)
    return () => window.clearTimeout(timer)
  }, [isHolding, active])

  return [isHolding, setIsHolding] as const
}

export function useEscapeHold(
  onChange: (held: boolean) => void,
  enabled = true
) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (e.type === 'keyup') return onChange(false)
      e.preventDefault()
      if (!e.repeat) onChange(true)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
    }
  }, [enabled, onChange])
}

/** Sees the keys before anything else, and swallows those it handles */
export function useDialogKeys(onKey: (key: string) => boolean) {
  const latest = useRef(onKey)
  latest.current = onKey

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || !latest.current(e.key)) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])
}

/** Classes read by helpers/gamepad.ts, to block the Guide and back buttons */
export function useBodyClass(...classes: string[]) {
  useEffect(() => {
    document.body.classList.add(...classes)
    return () => document.body.classList.remove(...classes)
  }, [])
}

/** Holding View+R2 enters console mode, from any screen */
export function ConsoleComboListener() {
  const navigate = useNavigate()
  const [, setIsHolding] = useHold(true, () => {
    // Focus only after full hold
    window.api.focusMainWindow()
    navigate('/console')
  })
  useQuitCombo(setIsHolding, true, isConsoleEntryDisabled)
  return null
}
