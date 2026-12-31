import { useReducer, useRef } from 'react'
import type { GameInfo } from 'common/types'
import fallBackImage from 'frontend/assets/fallback_card.png'

// What is shown for covers Steam does not have. Cards only exist near the
// screen, so they would look for it again every time they come back.
const replacements = new Map<string, string>()

/**
 * Many older Steam games have no portrait cover. Shows the wide one until the
 * wiki answered, and keeps it when the wiki has no cover either. The wiki is
 * not asked for games with a cover of the user.
 */
export function useSteamCover(
  { app_name, runner, overrides }: GameInfo,
  cover: string,
  wideCover: string
) {
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const errors = useRef({ key: '', count: 0 })
  // Another one once the user chose a wide cover
  const key = `${cover} ${overrides?.art_cover ?? ''}`

  const replace = (url: string) => {
    replacements.set(key, url)
    rerender()
  }

  // The second error is the one of the real address, after the image cache
  const onError = () => {
    if (runner !== 'steam' || replacements.has(key)) return
    if (errors.current.key !== key) errors.current = { key, count: 0 }
    errors.current.count += 1
    if (errors.current.count !== 2) return
    if (overrides?.art_cover || overrides?.art_square) {
      replace(wideCover)
      return
    }
    window.api
      .getWikiGameInfo(app_name, runner)
      .then((info) => replace(info?.pcgamingwiki?.cover || wideCover))
      .catch(() => replace(wideCover))
  }

  // No art anywhere: Zero's card
  const onFinalError = () => {
    if (runner === 'steam' && replacements.get(key) !== fallBackImage) {
      replace(fallBackImage)
    }
  }

  return { replacement: replacements.get(key), onError, onFinalError }
}
