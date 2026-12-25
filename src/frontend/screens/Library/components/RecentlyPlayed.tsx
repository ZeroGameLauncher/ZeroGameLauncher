import { memo, useContext, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import type { GameInfo } from 'common/types'
import GamesList from './GamesList'
import { SectionHeader } from 'frontend/components/UI'
import LibraryContext from '../LibraryContext'
import { isGameHidden } from 'frontend/helpers/games'
import { configStore } from 'frontend/helpers/electronStores'

const getRecentNames = () =>
  configStore.get('games.recent', []).map((game) => game.appName)

interface Props {
  onlyInstalled: boolean
  showHidden: boolean
}

export default memo(function RecentlyPlayed({
  onlyInstalled,
  showHidden
}: Props) {
  const { t } = useTranslation()
  const { allGames, hiddenGames } = useContext(ContextProvider)
  const { layout } = useContext(LibraryContext)
  const [names, setNames] = useState(getRecentNames)

  useEffect(
    () => window.api.handleRecentGamesChanged(() => setNames(getRecentNames())),
    []
  )

  const recentGames = useMemo(
    () =>
      names
        .map((name) => allGames.find((game) => game.app_name === name))
        .filter(
          (game): game is GameInfo =>
            !!game &&
            !game.install.is_dlc &&
            (!onlyInstalled || game.is_installed)
        )
        .filter((game) => showHidden || !isGameHidden(game, hiddenGames)),
    [names, allGames, hiddenGames, onlyInstalled, showHidden]
  )

  if (!recentGames.length) {
    return null
  }

  return (
    <>
      <SectionHeader className="librarySectionHeader" title={t('Recent')} />
      <GamesList
        library={recentGames}
        layout={layout}
        isFirstLane
        onlyInstalled={onlyInstalled}
        isRecent
        // A line of the list is much lower than a card
        rows={layout === 'list' ? 3 : 1}
      />
    </>
  )
})
