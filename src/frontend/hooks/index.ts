import { useEffect, useState, RefObject, useContext } from 'react'
import SettingsContext from 'frontend/screens/Settings/SettingsContext'
import type { AppSettings, ControllerBattery } from 'common/types'
import ContextProvider from 'frontend/state/ContextProvider'

/**
 * Asynchronously invokes `getter` with `args` and returns either its return
 * value, or `null` (if the response is not there yet)
 *
 * NOTE: Make sure that `getter` has a fixed identity (that it is not a
 *       dynamically computed function expression (`() => { ... }`)). Either
 *       pass in a direct reference (e.g. `window.api.foo` instead of
 *       `() => window.api.foo()`) or memoize it first
 *       (`useCallback(() => { ... })`).
 *       If `getter` is not fixed, using this hook will cause infinite
 *       re-renders (`getter` returning a value triggers a re-render, which
 *       changes `getter`'s identity, which means it's called again and returns
 *       a new value... repeat).
 * @param getter The async function to invoke (potentially with `args`)
 * @param args The arguments to pass to `getter`
 */
export function useAwaited<T, Args extends unknown[]>(
  getter: (...args: Args) => Promise<T>,
  ...args: Args
): T | null {
  const [value, setValue] = useState<T | null>(null)

  useEffect(() => {
    let isCurrent = true
    getter(...args)
      .then((result) => {
        if (isCurrent) setValue(result)
      })
      .catch((error) => window.api.logError(`${error}`))
    return () => {
      isCurrent = false
    }
    // `args` is generated dynamically, so its identity will always change between function calls
    // Adding it to the dependency array directly will thus cause an infinite re-render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getter, ...args])

  return value
}

/**
 * Closes an open menu on Escape or on a click outside of it
 * @param close Is told whether it was Escape
 */
export function useDismiss(
  ref: RefObject<HTMLElement>,
  isOpen: boolean,
  close: (byKey: boolean) => void
) {
  useEffect(() => {
    if (!isOpen) return

    const onMouseDown = ({ target }: MouseEvent) => {
      if (!ref.current?.contains(target as Node)) close(false)
    }
    const onKeyDown = ({ key }: KeyboardEvent) => {
      if (key === 'Escape') close(true)
    }

    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen])
}

const MARGIN = 800
/** Pixels per millisecond at which the margin is passed in a sixth of a second */
const FAST = MARGIN / 160

type Callback = (isNear: boolean, height: number) => void

const callbacks = new WeakMap<Element, Callback>()
let observer: IntersectionObserver | undefined

/** What came close to the screen and has to wait while it only flies past */
const waiting = new Map<Element, number>()
let isLooking = false

/** Looks once per frame, and only while something waits */
function showWhenSlow(lastTop: number, lastTime: number) {
  isLooking = waiting.size > 0
  if (!isLooking) return
  requestAnimationFrame((time) => {
    const top = document.body.scrollTop
    if (Math.abs(top - lastTop) > FAST * (time - lastTime)) {
      showWhenSlow(top, time)
      return
    }
    isLooking = false
    const elements = [...waiting]
    waiting.clear()
    for (const [element, height] of elements) {
      callbacks.get(element)?.(true, height)
    }
  })
}

// One observer for every card. The body is what scrolls, so the margin only
// has an effect with it as the root.
function getObserver() {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting, boundingClientRect } of entries) {
        if (isIntersecting) waiting.set(target, boundingClientRect.height)
        else {
          waiting.delete(target)
          callbacks.get(target)?.(false, boundingClientRect.height)
        }
      }
      if (!isLooking) {
        showWhenSlow(document.body.scrollTop, performance.now())
      }
    },
    { root: document.body, rootMargin: `${MARGIN}px` }
  )
  return observer
}

/**
 * Tells whether an element is on screen or close to it, so that what is far
 * away does not have to exist. What flies past does not count.
 * @returns The height is the last one the element had while it was near
 */
export function useIsNearViewport(ref: RefObject<HTMLElement>) {
  const [state, setState] = useState<{ isNear: boolean; height?: number }>({
    isNear: false
  })

  useEffect(() => {
    const element = ref.current
    if (!element) return

    callbacks.set(element, (isNear, height) =>
      setState((current) => {
        if (current.isNear === isNear) return current
        if (isNear) return { isNear }
        // Keyboard and controller navigation continue from the focused card
        if (element.contains(document.activeElement)) return current
        return { isNear, height }
      })
    )
    getObserver().observe(element)

    return () => {
      getObserver().unobserve(element)
      waiting.delete(element)
      callbacks.delete(element)
    }
  }, [])

  return state
}

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])

  return matches
}

export const useSetting = <T extends keyof AppSettings>(
  key: T,
  fallback: NonNullable<AppSettings[T]>
): [NonNullable<AppSettings[T]>, (newVal: AppSettings[T]) => void] => {
  const { getSetting, setSetting } = useContext(SettingsContext)

  const currentValue = getSetting(key, fallback)

  const setSettingF = (newValue: AppSettings[T]) => {
    setSetting(key, newValue)
  }

  return [currentValue, setSettingF]
}

// Batteries last for hours, and Windows has to start a program to read them
const POLL_INTERVAL = 10 * 60_000

/** Batteries of connected controllers as reported by the system */
export const useControllerBattery = (enabled: boolean) => {
  const [batteries, setBatteries] = useState<ControllerBattery[]>([])

  useEffect(() => {
    if (!enabled) return setBatteries([])
    let cancelled = false

    const load = async () => {
      if (document.hidden) return
      const list = await window.api.getControllerBatteries()
      if (!cancelled) setBatteries(list)
    }

    void load()
    const interval = window.setInterval(() => void load(), POLL_INTERVAL)

    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [enabled])

  return batteries
}

export const useHelp = (
  helpItemId: string,
  title: string,
  content: JSX.Element
) => {
  const { help } = useContext(ContextProvider)

  useEffect(() => {
    help.addHelpItem(helpItemId, {
      title,
      content
    })

    return () => {
      help.removeHelpItem(helpItemId)
    }
  }, [])
}
