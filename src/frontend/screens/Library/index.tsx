import { ChevronUp } from 'lucide-react'
import './index.css'

import React, {
  useContext,
  useEffect,
  useMemo,
  useState,
  useLayoutEffect
} from 'react'

import { SectionHeader, Tooltip, UpdateComponent } from 'frontend/components/UI'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import Fuse from 'fuse.js'

import ContextProvider from 'frontend/state/ContextProvider'

import GamesList from './components/GamesList'
import type { GameInfo } from 'common/types'
import LibraryHeader from './components/LibraryHeader'
import { normalizeTitle, countGames } from 'frontend/helpers/library'
import { isGameHidden, normalizeStoresFilters } from 'frontend/helpers/games'
import { GAMEPAD_LIBRARY_EVENT } from 'frontend/helpers/gamepad'
import { nextSortMode, readSortMode, sortGames } from 'frontend/helpers/sorting'
import RecentlyPlayed from './components/RecentlyPlayed'
import LibraryContext, { SWITCHES, type Switches } from './LibraryContext'
import { matchesItchioFilters } from './itchioFilters'
import type {
  LibraryContextType,
  PlatformsFilters,
  StoresFilters
} from 'frontend/types'
import { useHelp } from 'frontend/hooks'
import { isKnownAsNonAvailable } from 'frontend/hooks/constants'
import EmptyLibraryMessage from './components/EmptyLibrary'
import CategoriesManager from './components/CategoriesManager'
import { LibraryTour } from 'frontend/components/Tour'
import AlphabetFilter, { getFirstLetter } from './components/AlphabetFilter'
import { openInstallGameModal } from 'frontend/state/InstallGameModal'

const storage = window.localStorage

const backToTop = () =>
  document
    .getElementById('top')
    ?.scrollIntoView({ behavior: 'smooth', block: 'center' })

const addGame = () =>
  openInstallGameModal({ appName: '', runner: 'sideload', gameInfo: null })

const gameId = ({ app_name, runner }: GameInfo) => `${app_name}_${runner}`

const readStored = <T,>(key: string, fallback: T): T => {
  const stored = storage.getItem(key)
  return stored === null ? fallback : (JSON.parse(stored) as T)
}

const readSwitches = () =>
  Object.fromEntries(
    Object.entries(SWITCHES).map(([name, [key, initial]]) => [
      name,
      readStored<boolean>(key, initial)
    ])
  ) as Switches

/** A state that is still there the next time */
function useStored<T>(key: string, fallback: T) {
  const [value, setValue] = useState(() => readStored(key, fallback))
  const store = (next: T) => {
    storage.setItem(key, JSON.stringify(next))
    setValue(next)
  }
  return [value, store] as const
}

function filterByPlatform(
  games: GameInfo[],
  filters: PlatformsFilters,
  platform: string
) {
  const all = Object.keys(filters) as (keyof PlatformsFilters)[]
  const usable = {
    win: true,
    browser: true,
    mac: platform === 'darwin',
    linux: platform === 'linux'
  }
  const chosen = all.filter((name) => filters[name] && usable[name])
  const names = {
    win: ['windows', 'win'],
    mac: ['mac', 'osx'],
    linux: ['linux'],
    browser: ['browser']
  }
  const shown = new Set(
    (chosen.length ? chosen : all).flatMap((name) => names[name])
  )

  return games.filter((game) =>
    game.is_installed
      ? shown.has(game.install.platform?.toLowerCase() || 'windows')
      : shown.has('windows') ||
        (usable.linux && game.is_linux_native && shown.has('linux')) ||
        (usable.mac && game.is_mac_native && shown.has('mac'))
  )
}

function searchByTitle(games: GameInfo[], text: string) {
  const searchable = games.map((game) => {
    const title = game.overrides?.title || game.title || ''
    return { game, title, normalizedTitle: normalizeTitle(title) }
  })
  return new Fuse(searchable, {
    minMatchCharLength: 1,
    threshold: 0.4,
    useExtendedSearch: true,
    keys: ['title', 'normalizedTitle']
  })
    .search(text)
    .map(({ item }) => item.game)
}

export default React.memo(function Library(): JSX.Element {
  const { t } = useTranslation()

  const {
    allGames,
    libraryStatus,
    refreshing,
    refreshingInTheBackground,
    epic,
    gog,
    amazon,
    zoom,
    ea,
    ubisoft,
    itchio,
    steam,
    humbleBundle,
    favouriteGames,
    libraryTopSection,
    platform,
    currentCustomCategories,
    customCategories,
    hiddenGames,
    gameUpdates
  } = useContext(ContextProvider)

  useHelp(
    'library',
    t('help.title.library'),
    <p>{t('help.content.library')}</p>
  )

  const [layout, setLayout] = useState(storage.getItem('layout') || 'grid')
  const handleLayout = (layout: string) => {
    storage.setItem('layout', layout)
    setLayout(layout)
  }

  const [storedStores, setStoresFilters] = useStored<Partial<StoresFilters>>(
    'storesFilters',
    {}
  )
  const storesFilters = normalizeStoresFilters(storedStores)
  const [platformsFilters, setPlatformsFilters] = useStored<PlatformsFilters>(
    'platformsFilters',
    { win: true, linux: true, mac: true, browser: true }
  )
  const [switches, setAllSwitches] = useState(readSwitches)
  const setSwitches = (changes: Partial<Switches>) => {
    for (const name of Object.keys(changes) as (keyof Switches)[]) {
      storage.setItem(SWITCHES[name][0], JSON.stringify(changes[name]))
    }
    setAllSwitches((others) => ({ ...others, ...changes }))
    // A letter that can't be seen must not filter
    if (changes.showAlphabetFilter === false) setAlphabetFilterLetter(null)
  }
  const { showHidden, showAlphabetFilter, sortInstalled } = switches

  const [sortMode, setSortMode] = useState(readSortMode)
  const cycleSort = () => setSortMode(nextSortMode(sortMode))
  useEffect(() => {
    // At once, since the first game gets the focus after it
    const onButton = (event: Event) =>
      flushSync(() => {
        if ((event as CustomEvent<string>).detail === 'sort') cycleSort()
        else setSwitches({ showInstalledOnly: !switches.showInstalledOnly })
      })
    window.addEventListener(GAMEPAD_LIBRARY_EVENT, onButton)
    return () => window.removeEventListener(GAMEPAD_LIBRARY_EVENT, onButton)
  }, [sortMode, switches])

  // Counts the finished games, for the last played order
  const [played, setPlayed] = useState(0)
  useEffect(
    () => window.api.handleRecentGamesChanged(() => setPlayed((n) => n + 1)),
    []
  )

  const [filterText, setFilterText] = useState('')
  const [showCategories, setShowCategories] = useState(false)
  const [alphabetFilterLetter, setAlphabetFilterLetter] = useState<
    string | null
  >(null)

  //Remember scroll position
  useLayoutEffect(() => {
    const scrollPosition = parseInt(storage?.getItem('scrollPosition') || '0')

    // Not on every scroll event: reading the position and writing it to disk
    // slow down scrolling. Not on `pagehide` either: the process of the
    // interface is ended without it when the window is hidden.
    let scrolled = false
    let timer: number | undefined
    const markScrolled = () => (scrolled = true)
    const storePosition = () => {
      if (!scrolled) return
      storage?.setItem('scrollPosition', document.body.scrollTop.toString())
      // The covers scrolled past stay in memory otherwise
      window.clearTimeout(timer)
      timer = window.setTimeout(window.api.releaseImages, 3000)
    }

    document.body.addEventListener('scroll', markScrolled, { passive: true })
    document.body.addEventListener('scrollend', storePosition)
    document.body.scrollTo(0, scrollPosition || 0)

    return () => {
      document.body.removeEventListener('scroll', markScrolled)
      document.body.removeEventListener('scrollend', storePosition)
      storePosition()
    }
  }, [])

  // bind back to top button
  useEffect(() => {
    const btn = document.getElementById('backToTopBtn')
    const topSpan = document.getElementById('top')

    if (!btn || !topSpan) return

    const observer = new IntersectionObserver(
      ([{ isIntersecting }]) => {
        btn.style.visibility = isIntersecting ? 'hidden' : 'visible'
      },
      { root: document.body, rootMargin: '450px 0px 0px 0px' }
    )
    observer.observe(topSpan)
    return () => observer.disconnect()
  }, [])

  // As text, since every progress report comes with a new list
  const installing = libraryStatus
    .filter(({ status }) => status === 'installing')
    .map(({ appName }) => appName)
    .join()

  const favourites = useMemo(() => {
    const hidden = new Set(
      showHidden ? [] : hiddenGames.list.map(({ appName }) => appName)
    )
    const names = new Set(
      favouriteGames.list
        .map(({ appName }) => appName)
        .filter((appName) => !hidden.has(appName))
    )
    return sortGames(
      allGames.filter((game) => names.has(game.app_name)),
      'alpha_asc'
    )
  }, [favouriteGames, showHidden, hiddenGames, allGames])

  const showRecentGames = libraryTopSection.startsWith('recently_played')
  const showFavourites =
    libraryTopSection === 'favourites' && !!favourites.length

  const usedStores = [
    epic.username && 'legendary',
    gog.username && 'gog',
    steam.enabled && 'steam',
    (amazon.user_id || amazon.username) && 'nile',
    zoom.username && 'zoom',
    itchio.username && 'itchio',
    humbleBundle.email && 'humble-bundle',
    ea.library.length && 'ea',
    ubisoft.library.length && 'ubisoft',
    'sideload'
  ].filter((store): store is keyof StoresFilters => !!store)
  const chosenStores = usedStores.filter((store) => storesFilters[store])
  const stores = (chosenStores.length ? chosenStores : usedStores).join()

  const gamesForAlphabetFilter = useMemo(() => {
    const shownStores = stores.split(',')
    const conditions: ((game: GameInfo) => boolean | undefined)[] = [
      (game) => shownStores.includes(game.runner)
    ]

    if (switches.showFavourites) {
      const favouriteIds = new Set(favourites.map(gameId))
      conditions.push((game) => favouriteIds.has(gameId(game)))
    } else {
      conditions.push((game) => !game.install.is_dlc)

      if (currentCustomCategories?.length) {
        const chosen = new Set(
          currentCustomCategories.flatMap(
            (category) => customCategories.list[category] ?? []
          )
        )
        const withUncategorized = currentCustomCategories.includes(
          'preset_uncategorized'
        )
        const categorized = new Set(
          withUncategorized ? Object.values(customCategories.list).flat() : []
        )
        conditions.push(
          (game) =>
            chosen.has(gameId(game)) ||
            (withUncategorized && !categorized.has(gameId(game)))
        )
      }
      if (switches.showUpdatesOnly) {
        conditions.push((game) => gameUpdates.includes(game.app_name))
      }
      if (itchio.username) {
        if (switches.showFreeOnly) {
          conditions.push((game) => game.itchio_status === 'free')
        }
        conditions.push((game) =>
          matchesItchioFilters(
            game,
            switches.showBundlesOnly,
            switches.showItchioSoftwareOnly
          )
        )
      }
      if (switches.showInstalledOnly)
        conditions.push((game) => game.is_installed)
      if (!switches.showNonAvailable) {
        conditions.push((game) => !isKnownAsNonAvailable(game.app_name))
      }
    }
    if (!showHidden) conditions.push((game) => !isGameHidden(game, hiddenGames))

    const games = filterByPlatform(
      allGames.filter((game) => conditions.every((matches) => matches(game))),
      platformsFilters,
      platform
    )
    return filterText ? searchByTitle(games, filterText) : games
  }, [
    allGames,
    stores,
    platformsFilters,
    itchio.username,
    platform,
    filterText,
    switches,
    hiddenGames,
    favourites,
    currentCustomCategories,
    customCategories,
    gameUpdates
  ])

  const libraryToShow = useMemo(() => {
    const games = sortGames(
      alphabetFilterLetter
        ? gamesForAlphabetFilter.filter(
            (game) => getFirstLetter(game) === alphabetFilterLetter
          )
        : gamesForAlphabetFilter,
      sortMode
    )
    if (!sortInstalled) return games

    // Installed ones first, then the ones being installed
    const names = installing.split(',')
    const rank = (game: GameInfo) =>
      game.is_installed ? 0 : names.includes(game.app_name) ? 1 : 2
    return [0, 1, 2].flatMap((place) =>
      games.filter((game) => rank(game) === place)
    )
  }, [
    gamesForAlphabetFilter,
    alphabetFilterLetter,
    sortMode,
    sortInstalled,
    installing,
    played
  ])

  const isLoading = refreshing && !refreshingInTheBackground
  const gamesCount = (games: GameInfo[]) =>
    t('library.gamesCount', {
      count: countGames(games)
    })

  const context: LibraryContextType = {
    usedStores,
    storesFilters,
    setStoresFilters,
    platformsFilters,
    setPlatformsFilters,
    layout,
    handleLayout,
    filterText,
    handleSearch: setFilterText,
    switches,
    setSwitches,
    sortMode,
    cycleSort,
    handleAddGameButtonClick: addGame,
    setShowCategories,
    gamesForAlphabetFilter,
    alphabetFilterLetter,
    setAlphabetFilterLetter
  }

  return (
    <LibraryContext.Provider value={context}>
      <LibraryTour />

      <div className="listing">
        <span id="top" />
        <div className="libraryStickyTop">
          <LibraryHeader />

          {showAlphabetFilter && <AlphabetFilter />}
        </div>

        {showRecentGames && (
          <RecentlyPlayed
            onlyInstalled={libraryTopSection.endsWith('installed')}
            showHidden={showHidden}
          />
        )}

        {showFavourites && !switches.showFavourites && (
          <>
            <SectionHeader
              className="librarySectionHeader"
              title={t('favourites')}
              subtitle={gamesCount(favourites)}
            />
            <GamesList library={favourites} isFirstLane />
          </>
        )}

        {isLoading ? (
          <UpdateComponent />
        ) : (
          <>
            <SectionHeader
              className="librarySectionHeader"
              title={
                switches.showFavourites ? t('favourites') : t('title.allGames')
              }
              subtitle={gamesCount(libraryToShow)}
            />
            {libraryToShow.length ? (
              <GamesList library={libraryToShow} layout={layout} />
            ) : (
              <EmptyLibraryMessage />
            )}
          </>
        )}
      </div>

      <Tooltip content={t('library.backToTop')} asChild>
        <button
          id="backToTopBtn"
          type="button"
          aria-label={t('library.backToTop')}
          onClick={backToTop}
        >
          <ChevronUp size={28} />
        </button>
      </Tooltip>

      {showCategories && <CategoriesManager />}
    </LibraryContext.Provider>
  )
})
