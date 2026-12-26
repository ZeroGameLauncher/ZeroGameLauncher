import type { GameInfo } from 'common/types'
import { CachedImage } from 'frontend/components/UI'
import { getImageFormatting } from 'frontend/helpers/games'
import { useSteamCover } from 'frontend/screens/Library/components/GameCard/useSteamCover'

/** The cover the game has in the library */
export default function GameCover({ gameInfo }: { gameInfo: GameInfo }) {
  const { overrides, runner } = gameInfo
  const wideCover = overrides?.art_cover || gameInfo.art_cover
  const cover = overrides?.art_square || gameInfo.art_square
  const { replacement, onError, onFinalError } = useSteamCover(
    gameInfo,
    cover,
    wideCover
  )

  return (
    <CachedImage
      className="gamePage__cover"
      src={replacement || getImageFormatting(cover, runner)}
      fallback={wideCover}
      alt=""
      onError={onError}
      onFinalError={onFinalError}
    />
  )
}
