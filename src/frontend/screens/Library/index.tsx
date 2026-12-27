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
import { useTranslation } from 'react-i18next'
import Fuse from 'fuse.js'

import ContextProvider from 'frontend/state/ContextProvider'

import GamesList from './components/GamesList'
import type { GameInfo } from 'common/types'
import LibraryHeader from './components/LibraryHeader'
import { normalizeTitle, countGames } from 'frontend/helpers/library'
import { isGameHidden, normalizeStoresFilters } from 'frontend/helpers/games'
import RecentlyPlayed from './components/RecentlyPlayed'
import LibraryContext from './LibraryContext'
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

// Cached games can lack a title
function sortTitle(game: GameInfo): string {
  const title = game.overrides?.title || game.title || game.app_name || ''
  return title.toUpperCase().replace(/^THE /, '')
}

const collator = new Intl.Collator()
const compare = (a: string, b: string) => collator.compare(a, b)

function sortByTitle(games: GameInfo[], descending = false): GameInfo[] {
  const direction = descending ? -1 : 1
  return games
    .map((game) => ({ game, title: sortTitle(game) }))
    .sort((a, b) => direction * compare(a.title, b.title))
    .map(({ game }) => game)
}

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
  const [showHidden, setShowHidden] = useStored('show_hidden', false)
  const [showFavouritesLibrary, setShowFavourites] = useStored(
    'show_favorites',
    false
  )
  const [showInstalledOnly, setShowInstalledOnly] = useStored(
    'show_installed_only',
    false
  )
  const [showNonAvailable, setShowNonAvailable] = useStored(
    'show_non_available',
    true
  )
  const [showSupportOfflineOnly, setShowSupportOfflineOnly] = useStored(
    'show_support_offline_only',
    false
  )
  const [showThirdPartyManagedOnly, setShowThirdPartyManagedOnly] = useStored(
    'show_third_party_managed_only',
    false
  )
  const [showUpdatesOnly, setShowUpdatesOnly] = useStored(
    'show_updates_only',
    false
  )
  const [showSteamOwnedOnly, setShowSteamOwnedOnly] = useStored(
    'show_steam_owned_only',
    false
  )
  const [showFreeOnly, setShowFreeOnly] = useStored('show_free_only', false)
  const [showBundlesOnly, setShowBundlesOnly] = useStored(
    'show_bundles_only',
    false
  )
  const [showItchioSoftwareOnly, setShowItchioSoftwareOnly] = useStored(
    'show_itchio_software_only',
    false
  )
  const [showAlphabetFilter, setShowAlphabetFilter] = useStored(
    'showAlphabetFilter',
    true
  )
  const [sortDescending, setSortDescending] = useStored('sortDescending', false)
  const [sortInstalled, setSortInstalled] = useStored('sortInstalled', true)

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
    return sortByTitle(allGames.filter((game) => names.has(game.app_name)))
  }, [favouriteGames, showHidden, hiddenGames, allGames])

  const showRecentGames = libraryTopSection.startsWith('recently_played')
  const showFavourites =
    libraryTopSection === 'favourites' && !!favourites.length

  const usedStores = [
    'sideload',
    epic.username && 'legendary',
    gog.username && 'gog',
    (amazon.user_id || amazon.username) && 'nile',
    zoom.username && 'zoom',
    itchio.username && 'itchio',
    steam.enabled && 'steam',
    humbleBundle.email && 'humble-bundle',
    ea.library.length && 'ea',
    ubisoft.library.length && 'ubisoft'
  ].filter((store): store is keyof StoresFilters => !!store)
  const chosenStores = usedStores.filter((store) => storesFilters[store])
  const stores = (chosenStores.length ? chosenStores : usedStores).join()

  const gamesForAlphabetFilter = useMemo(() => {
    const conditions: ((game: GameInfo) => boolean | undefined)[] = [
      (game) => stores.split(',').includes(game.runner)
    ]

    if (showFavouritesLibrary) {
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
      if (showSupportOfflineOnly) conditions.push((game) => game.canRunOffline)
      if (showThirdPartyManagedOnly) {
        conditions.push((game) => !!game.thirdPartyManagedApp)
      }
      if (showUpdatesOnly) {
        conditions.push((game) => gameUpdates.includes(game.app_name))
      }
      if (showSteamOwnedOnly) conditions.push((game) => !game.isFamilyShare)
      if (itchio.username) {
        if (showFreeOnly) {
          conditions.push((game) => game.itchio_status === 'free')
        }
        conditions.push((game) =>
          matchesItchioFilters(game, showBundlesOnly, showItchioSoftwareOnly)
        )
      }
      if (showInstalledOnly) conditions.push((game) => game.is_installed)
      if (!showNonAvailable) {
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
    showHidden,
    hiddenGames,
    showFavouritesLibrary,
    favourites,
    currentCustomCategories,
    customCategories,
    showInstalledOnly,
    showNonAvailable,
    showSupportOfflineOnly,
    showThirdPartyManagedOnly,
    showUpdatesOnly,
    showSteamOwnedOnly,
    showFreeOnly,
    showBundlesOnly,
    showItchioSoftwareOnly,
    gameUpdates
  ])

  const libraryToShow = useMemo(() => {
    const games = sortByTitle(
      alphabetFilterLetter
        ? gamesForAlphabetFilter.filter(
            (game) => getFirstLetter(game) === alphabetFilterLetter
          )
        : gamesForAlphabetFilter,
      sortDescending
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
    sortDescending,
    sortInstalled,
    installing
  ])

  const isLoading = refreshing && !refreshingInTheBackground
  const gamesCount = (games: GameInfo[]) =>
    t('library.gamesCount', {
      count: countGames(games)
    })

  const context: LibraryContextType = {
    storesFilters,
    setStoresFilters,
    platformsFilters,
    setPlatformsFilters,
    layout,
    handleLayout,
    filterText,
    handleSearch: setFilterText,
    showHidden,
    setShowHidden,
    showFavourites: showFavouritesLibrary,
    setShowFavourites,
    showInstalledOnly,
    setShowInstalledOnly,
    showNonAvailable,
    setShowNonAvailable,
    showSupportOfflineOnly,
    setShowSupportOfflineOnly,
    showThirdPartyManagedOnly,
    setShowThirdPartyManagedOnly,
    showUpdatesOnly,
    setShowUpdatesOnly,
    showSteamOwnedOnly,
    setShowSteamOwnedOnly,
    showFreeOnly,
    setShowFreeOnly,
    showBundlesOnly,
    setShowBundlesOnly,
    showItchioSoftwareOnly,
    setShowItchioSoftwareOnly,
    sortDescending,
    setSortDescending,
    sortInstalled,
    setSortInstalled,
    handleAddGameButtonClick: addGame,
    setShowCategories,
    showAlphabetFilter,
    onToggleAlphabetFilter: () => {
      setShowAlphabetFilter(!showAlphabetFilter)
      // A letter that can't be seen must not filter
      setAlphabetFilterLetter(null)
    },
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

        {showFavourites && !showFavouritesLibrary && (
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
                showFavouritesLibrary ? t('favourites') : t('title.allGames')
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
