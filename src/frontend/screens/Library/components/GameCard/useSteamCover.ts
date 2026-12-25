import { useReducer, useRef } from 'react'
import type { GameInfo } from 'common/types'
import fallBackImage from 'frontend/assets/fallback_card.png'

// What is shown for covers Steam does not have. Cards only exist near the
// screen, so they would look for it again every time they come back.
const replacements = new Map<string, string>()

/**
 * Many older Steam games have no portrait cover. Shows the wide one until the
 * wiki answered, and keeps it when the wiki has no cover either.
 */
export function useSteamCover(
  { app_name, runner }: GameInfo,
  cover: string,
  wideCover: string
) {
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const errors = useRef(0)

  const replace = (url: string) => {
    replacements.set(cover, url)
    rerender()
  }

  // The second error is the one of the real address, after the image cache
  const onError = () => {
    if (runner !== 'steam' || replacements.has(cover)) return
    errors.current += 1
    if (errors.current !== 2) return
    window.api
      .getWikiGameInfo(app_name, runner)
      .then((info) => replace(info?.pcgamingwiki?.cover || wideCover))
      .catch(() => replace(wideCover))
  }

  // No art anywhere: Zero's card
  const onFinalError = () => {
    if (runner === 'steam' && replacements.get(cover) !== fallBackImage) {
      replace(fallBackImage)
    }
  }

  return { replacement: replacements.get(cover), onError, onFinalError }
}
