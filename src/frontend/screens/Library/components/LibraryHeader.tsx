import React, {
  useContext,
  FocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useMemo
} from 'react'
import {
  Tv,
  Plus,
  LayoutGrid,
  ChevronDown,
  SlidersHorizontal,
  ArrowDownAZ,
  ArrowDownZA,
  HardDrive,
  List,
  ListFilter,
  FilterX,
  RefreshCw
} from 'lucide-react'
import LibraryContext from 'frontend/screens/Library/LibraryContext'
import { FilterOption, FilterOptionList } from 'frontend/components/UI/fields'
import { PlatformsFilters, StoresFilters } from 'frontend/types'
import {
  Button,
  CountBadge,
  FilterSection,
  Icon,
  ToggleSwitch,
  Tooltip
} from 'frontend/components/UI'
import {
  isItchioBundleGame,
  isItchioSoftwareGame
} from 'frontend/screens/Library/itchioFilters'
import { defaultStoresFilters } from 'frontend/helpers/games'
import { pressable } from 'frontend/helpers/pressable'
import { useDismiss } from 'frontend/hooks'
import { useNavigate } from 'react-router-dom'
import type { GameInfo } from 'common/types'
import { getStoreName, shortStoreNames } from 'frontend/helpers'
import SearchBar from 'frontend/components/UI/SearchBar'
import { normalizeTitle } from 'frontend/helpers/library'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import classNames from 'classnames'
import { TourButton, LIBRARY_TOUR_ID } from 'frontend/components/Tour'

const SKIP_CONSOLE_QUESTION = 'skip-console-question'

function ConsoleQuestion({ onSkip }: { onSkip: (skip: boolean) => void }) {
  const { t } = useTranslation()
  const [skip, setSkip] = useState(false)

  return (
    <>
      <p>{t('console.confirm.message')}</p>
      <ToggleSwitch
        htmlId="skipConsoleQuestion"
        title={t('console.confirm.remember')}
        value={skip}
        handleChange={() => {
          setSkip(!skip)
          onSkip(!skip)
        }}
      />
    </>
  )
}

function ConsoleModeButton() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { showDialogModal } = useContext(ContextProvider)

  const handleClick = () => {
    if (localStorage.getItem(SKIP_CONSOLE_QUESTION) === 'true') {
      navigate('/console')
      return
    }

    let skip = false
    showDialogModal({
      title: t('console.confirm.title'),
      message: <ConsoleQuestion onSkip={(value) => (skip = value)} />,
      buttons: [
        {
          text: t('console.confirm.enter'),
          onClick: () => {
            if (skip) localStorage.setItem(SKIP_CONSOLE_QUESTION, 'true')
            navigate('/console')
          }
        },
        {
          text: t('button.cancel')
        }
      ],
      type: 'MESSAGE'
    })
  }

  return (
    <Button
      variant="secondary"
      size="md"
      icon={<Tv size={16} strokeWidth={2} aria-hidden />}
      onClick={handleClick}
    >
      {t('sidebar.console')}
    </Button>
  )
}

export function AddGameButton() {
  const { t } = useTranslation()
  const { handleAddGameButtonClick } = useContext(LibraryContext)

  return (
    <Button
      variant="secondary"
      size="md"
      icon={<Plus size={16} strokeWidth={2} aria-hidden />}
      onClick={handleAddGameButtonClick}
    >
      {t('add_game')}
    </Button>
  )
}

type Props = {
  title?: ReactNode
  children: ReactNode
  className?: string
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'a[href], [tabindex]:not([tabindex="-1"])'

const ROW_TOLERANCE = 8

function centerOf(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

function findNext(
  items: HTMLElement[],
  current: HTMLElement,
  key: string
): HTMLElement | undefined {
  const from = centerOf(current)
  const candidates = items
    .filter((item) => item !== current)
    .map((item) => {
      const to = centerOf(item)
      return { item, dx: to.x - from.x, dy: to.y - from.y }
    })

  const sameRow = (dy: number) => Math.abs(dy) <= ROW_TOLERANCE
  const inDirection = candidates.filter(({ dx, dy }) => {
    switch (key) {
      case 'ArrowDown':
        return dy > ROW_TOLERANCE
      case 'ArrowUp':
        return dy < -ROW_TOLERANCE
      case 'ArrowRight':
        return sameRow(dy) && dx > 0
      case 'ArrowLeft':
        return sameRow(dy) && dx < 0
      default:
        return false
    }
  })

  const isVertical = key === 'ArrowDown' || key === 'ArrowUp'
  const nearest = inDirection.sort((a, b) =>
    isVertical
      ? Math.abs(a.dy) - Math.abs(b.dy) || a.dx - b.dx
      : Math.abs(a.dx) - Math.abs(b.dx)
  )[0]
  if (!nearest || !isVertical) return nearest?.item

  return inDirection
    .filter(({ dy }) => Math.abs(dy - nearest.dy) <= ROW_TOLERANCE)
    .sort((a, b) => a.dx - b.dx)[0]?.item
}

function Dropdown({ title, children, className }: Props) {
  const [isExpanded, setIsExpanded] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const getItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []
    ).filter((item) => item.getClientRects().length > 0)

  const close = (returnFocus: boolean) => {
    setIsExpanded(false)
    if (returnFocus) buttonRef.current?.focus()
  }

  useEffect(() => {
    if (!isExpanded) return

    const active = document.activeElement
    if (!active || active === document.body || active === buttonRef.current) {
      getItems()[0]?.focus()
    }
  }, [isExpanded])

  useDismiss(containerRef, isExpanded, (byKey) =>
    close(byKey && !!containerRef.current?.contains(document.activeElement))
  )

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }

    if (!event.key.startsWith('Arrow')) return

    const items = getItems()
    const active = document.activeElement as HTMLElement | null
    if (!active) return

    const current =
      items.find((item) => item === active) ??
      items.find((item) => active.contains(item)) ??
      items.find((item) => item.contains(active))
    if (!current) return

    event.preventDefault()
    findNext(items, current, event.key)?.focus()
  }

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!isExpanded) return
    const next = event.relatedTarget as Node | null
    if (next && !containerRef.current?.contains(next)) {
      setIsExpanded(false)
    }
  }

  return (
    <div
      ref={containerRef}
      className={`dropdownContainer ${className || ''}`}
      onBlur={handleBlur}
    >
      <button
        ref={buttonRef}
        type="button"
        className="dropdownButton pill"
        aria-expanded={isExpanded}
        aria-controls={menuId}
        onClick={() => setIsExpanded((expanded) => !expanded)}
      >
        {title}
      </button>
      <div
        ref={menuRef}
        id={menuId}
        className={`dropdown ${isExpanded ? 'expanded' : 'collapsed'}`}
        onKeyDown={handleMenuKeyDown}
      >
        {children}
      </div>
    </div>
  )
}

function CategoryFilter() {
  const {
    customCategories,
    currentCustomCategories,
    setCurrentCustomCategories
  } = useContext(ContextProvider)
  const { setShowCategories } = useContext(LibraryContext)
  const { t } = useTranslation()

  const toggleCategory = (category: string) => {
    if (currentCustomCategories.includes(category)) {
      setCurrentCustomCategories(
        currentCustomCategories.filter((cat) => cat !== category)
      )
    } else {
      setCurrentCustomCategories([...currentCustomCategories, category])
    }
  }

  const categoriesList = customCategories.listCategories()

  const selectAll = () => {
    setCurrentCustomCategories(['preset_uncategorized'].concat(categoriesList))
  }

  const categoryRow = (label: string, value?: string) => {
    const category = value || label

    return (
      <FilterOption
        key={category}
        label={label}
        checked={currentCustomCategories.includes(category)}
        onChange={() => toggleCategory(category)}
        onOnly={() => setCurrentCustomCategories([category])}
        onlyLabel={t('header.only')}
      />
    )
  }

  return (
    <Dropdown
      className="categoriesFilter"
      title={
        <>
          <Icon glyph={LayoutGrid} size="md" />
          <span className="dropdownButton__label">
            {t('header.categories')}
          </span>
          <CountBadge
            count={currentCustomCategories.length}
            label={t('header.categories_selected', {
              count: currentCustomCategories.length
            })}
          />
          <Icon glyph={ChevronDown} size="sm" />
        </>
      }
    >
      <FilterSection>
        {categoriesList.length === 0 && (
          <p className="FilterSection__empty">{t('header.no_categories')}</p>
        )}
        <FilterOptionList>
          {categoriesList.map((category) => categoryRow(category))}
          {categoryRow(t('uncategorized'), 'preset_uncategorized')}
        </FilterOptionList>
      </FilterSection>

      <div className="FilterActions">
        <Button variant="ghost" size="sm" onClick={() => selectAll()}>
          {t('header.select_all')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setShowCategories(true)}
        >
          {t('categories-manager.title')}
        </Button>
      </div>
    </Dropdown>
  )
}

type StoreKey = keyof StoresFilters

function LibraryFilters() {
  const { t } = useTranslation()
  const {
    platform,
    epic,
    gog,
    amazon,
    zoom,
    itchio,
    steam,
    humbleBundle,
    ea,
    ubisoft
  } = useContext(ContextProvider)
  const {
    setShowFavourites,
    setShowHidden,
    setShowInstalledOnly,
    setShowNonAvailable,
    showFavourites,
    showHidden,
    showInstalledOnly,
    showNonAvailable,
    storesFilters,
    setStoresFilters,
    platformsFilters,
    setPlatformsFilters,
    showSupportOfflineOnly,
    setShowSupportOfflineOnly,
    showFreeOnly,
    setShowFreeOnly,
    showBundlesOnly,
    setShowBundlesOnly,
    showItchioSoftwareOnly,
    setShowItchioSoftwareOnly,
    showThirdPartyManagedOnly,
    setShowThirdPartyManagedOnly,
    showUpdatesOnly,
    setShowUpdatesOnly,
    showSteamOwnedOnly,
    setShowSteamOwnedOnly
  } = useContext(LibraryContext)

  const toggle = <T extends object>(filters: T, key: keyof T): T => ({
    ...filters,
    [key]: !filters[key]
  })

  const only = <T extends object>(filters: T, key: keyof T) =>
    Object.fromEntries(
      Object.keys(filters).map((name) => [name, name === key])
    ) as T

  const capitalize = (text: string) =>
    text.charAt(0).toLocaleUpperCase() + text.slice(1)

  const onlyLabel = t('header.only')

  const offered: [store: StoreKey, show: unknown][] = [
    ['legendary', epic.username],
    ['gog', gog.username],
    ['steam', steam.enabled],
    ['nile', amazon.user_id],
    ['zoom', zoom.username],
    ['itchio', itchio.username],
    ['humble-bundle', humbleBundle.email],
    ['ea', ea.library.length],
    ['ubisoft', ubisoft.library.length],
    ['sideload', true]
  ]
  const stores = offered.filter(([, show]) => show).map(([store]) => store)

  const platforms: (keyof PlatformsFilters)[] = [
    'win',
    ...(platform === 'linux' ? ['linux' as const] : []),
    ...(platform === 'darwin' ? ['mac' as const] : []),
    'browser'
  ]

  const allOptions = [
    {
      key: 'favourites',
      label: t('header.show_favourites_only'),
      checked: showFavourites,
      set: setShowFavourites
    },
    {
      key: 'installed',
      label: t('header.show_installed_only'),
      checked: showInstalledOnly,
      set: setShowInstalledOnly
    },
    {
      key: 'updates',
      label: t('header.show_updates_only'),
      checked: showUpdatesOnly,
      set: setShowUpdatesOnly
    },
    {
      key: 'bundles',
      label: t('header.show_bundles_only'),
      checked: showBundlesOnly,
      set: setShowBundlesOnly,
      show:
        !!itchio.username &&
        (showBundlesOnly ||
          itchio.library.some((game) => isItchioBundleGame(game)))
    },
    {
      key: 'free',
      label: t('header.show_free_only'),
      checked: showFreeOnly,
      set: setShowFreeOnly,
      show:
        !!itchio.username &&
        (showFreeOnly ||
          itchio.library.some((game) => game.itchio_status === 'free'))
    },
    {
      key: 'itchioSoftware',
      label: t('header.show_itchio_software_only'),
      checked: showItchioSoftwareOnly,
      set: setShowItchioSoftwareOnly,
      show:
        !!itchio.username &&
        (showItchioSoftwareOnly ||
          itchio.library.some((game) => isItchioSoftwareGame(game)))
    },
    {
      key: 'steamOwned',
      label: t('header.show_steam_owned_only'),
      checked: showSteamOwnedOnly,
      set: setShowSteamOwnedOnly,
      show: steam.enabled
    },
    {
      key: 'offline',
      label: t('header.show_support_offline_only'),
      checked: showSupportOfflineOnly,
      set: setShowSupportOfflineOnly
    },
    {
      key: 'thirdParty',
      label: t('header.show_third_party_managed_only'),
      checked: showThirdPartyManagedOnly,
      set: setShowThirdPartyManagedOnly
    },
    {
      key: 'hidden',
      label: t('header.hidden'),
      checked: showHidden,
      set: setShowHidden
    },
    {
      key: 'nonAvailable',
      label: t('header.non_available'),
      checked: showNonAvailable,
      set: setShowNonAvailable,
      defaultChecked: true
    }
  ]
  const options = allOptions.filter(({ show = true }) => show)

  const resetFilters = () => {
    setStoresFilters({ ...defaultStoresFilters })
    setPlatformsFilters({ win: true, linux: true, mac: true, browser: true })
    allOptions.forEach((option) => option.set(!!option.defaultChecked))
  }

  const activeFilterCount =
    stores.filter((store) => !storesFilters[store]).length +
    platforms.filter((name) => !platformsFilters[name]).length +
    options.filter((option) => option.checked !== !!option.defaultChecked)
      .length

  return (
    <Dropdown
      title={
        <>
          <Icon glyph={SlidersHorizontal} size="md" />
          <span className="dropdownButton__label">{t('header.filters')}</span>
          <CountBadge
            count={activeFilterCount}
            label={t('header.filters_applied', {
              count: activeFilterCount
            })}
          />
          <Icon glyph={ChevronDown} size="sm" />
        </>
      }
      className="libraryFilters"
    >
      <FilterSection label={t('stores')}>
        <FilterOptionList>
          {stores.map((store) => (
            <FilterOption
              key={store}
              label={store === 'sideload' ? t('Other') : getStoreName(store)}
              checked={storesFilters[store]}
              onChange={() => setStoresFilters(toggle(storesFilters, store))}
              onOnly={() => setStoresFilters(only(storesFilters, store))}
              onlyLabel={onlyLabel}
            />
          ))}
        </FilterOptionList>
      </FilterSection>

      <FilterSection label={t('header.platforms')}>
        <FilterOptionList>
          {platforms.map((name) => (
            <FilterOption
              key={name}
              label={capitalize(t(`platforms.${name}`))}
              checked={platformsFilters[name]}
              onChange={() =>
                setPlatformsFilters(toggle(platformsFilters, name))
              }
              onOnly={() => setPlatformsFilters(only(platformsFilters, name))}
              onlyLabel={onlyLabel}
            />
          ))}
        </FilterOptionList>
      </FilterSection>

      <FilterSection label={t('header.display')}>
        <FilterOptionList>
          {options.map((option) => (
            <FilterOption
              key={option.key}
              label={option.label}
              checked={option.checked}
              onChange={() => option.set(!option.checked)}
            />
          ))}
        </FilterOptionList>
      </FilterSection>

      <div className="FilterActions">
        <Button variant="ghost" size="sm" onClick={() => resetFilters()}>
          {t('header.reset')}
        </Button>
      </div>
    </Dropdown>
  )
}

function LibrarySearchBar() {
  const { allGames } = useContext(ContextProvider)
  const { handleSearch, filterText } = useContext(LibraryContext)
  const navigate = useNavigate()
  const { t } = useTranslation()

  // Only shown while searching, so nothing to look for without a text
  const found = useMemo(() => {
    if (!filterText) return []
    const text = normalizeTitle(filterText)
    if (!text) return []
    const titleOf = (game: GameInfo) =>
      game.overrides?.title || game.title || ''
    return allGames
      .filter(
        (game) =>
          !game.install.is_dlc && normalizeTitle(titleOf(game)).includes(text)
      )
      .sort((g1, g2) => (titleOf(g1) < titleOf(g2) ? -1 : 1))
      .slice(0, 8)
  }, [allGames, filterText])

  const handleClick = (game: GameInfo) => {
    handleSearch('')
    navigate(`/gamepage/${game.runner}/${game.app_name}`, {
      state: { gameInfo: game }
    })
  }

  const suggestions = found.map((game) => (
    <li
      aria-selected={false}
      {...pressable(() => handleClick(game))}
      role="option"
      key={`${game.runner}-${game.app_name}`}
    >
      {game.overrides?.title || game.title}{' '}
      <span>({shortStoreNames[game.runner]})</span>
    </li>
  ))

  return (
    <div data-tour="library-search">
      <SearchBar
        suggestionsListItems={suggestions}
        onInputChanged={handleSearch}
        value={filterText}
        placeholder={t('search')}
      />
    </div>
  )
}

const ActionIcons = React.memo(function ActionIcons() {
  const { t } = useTranslation()
  const { refreshLibrary, refreshing } = useContext(ContextProvider)
  const [spinning, setSpinning] = useState(false)
  const spinTimeout = useRef<ReturnType<typeof setTimeout>>()

  useEffect(
    () => () => {
      if (spinTimeout.current) clearTimeout(spinTimeout.current)
    },
    []
  )

  const handleRefresh = async () => {
    if (spinTimeout.current) clearTimeout(spinTimeout.current)
    setSpinning(true)
    const startedAt = Date.now()
    await refreshLibrary({ checkForUpdates: true })
    spinTimeout.current = setTimeout(
      () => setSpinning(false),
      Math.max(0, 700 - (Date.now() - startedAt))
    )
  }

  const {
    handleLayout,
    layout,
    sortDescending,
    setSortDescending,
    sortInstalled,
    setSortInstalled,
    showAlphabetFilter,
    onToggleAlphabetFilter
  } = useContext(LibraryContext)

  const isBusy = refreshing || spinning
  const buttons = [
    layout === 'grid'
      ? {
          key: 'view-toggle',
          label: t('library.toggleLayout.list'),
          glyph: List,
          onClick: () => handleLayout('list')
        }
      : {
          key: 'view-toggle',
          label: t('library.toggleLayout.grid'),
          glyph: LayoutGrid,
          onClick: () => handleLayout('grid')
        },
    {
      key: 'sort-az',
      label: sortDescending
        ? t('library.sortDescending')
        : t('library.sortAscending'),
      glyph: sortDescending ? ArrowDownZA : ArrowDownAZ,
      onClick: () => setSortDescending(!sortDescending)
    },
    {
      key: 'sort-installed',
      label: t('library.sortByStatus'),
      glyph: HardDrive,
      onClick: () => setSortInstalled(!sortInstalled),
      icon: sortInstalled
        ? { strokeWidth: 2.25, fill: 'currentColor', fillOpacity: 0.15 }
        : { fillOpacity: 0 }
    },
    {
      key: 'alphabet-toggle',
      label: showAlphabetFilter
        ? t('library.hideAlphabetFilter')
        : t('library.showAlphabetFilter'),
      glyph: showAlphabetFilter ? FilterX : ListFilter,
      onClick: onToggleAlphabetFilter
    },
    {
      key: 'refresh',
      label: t('generic.library.refresh'),
      glyph: RefreshCw,
      onClick: handleRefresh,
      active: isBusy
    }
  ]

  return (
    <div className="ActionIcons" data-tour="library-actions">
      {buttons.map(({ key, label, glyph, onClick, icon, active }) => (
        <Tooltip key={key} content={label} asChild>
          <button
            aria-label={label}
            className={classNames({ active })}
            onClick={onClick}
          >
            <Icon
              glyph={glyph}
              className={classNames({ 'lucide-spin': active })}
              {...icon}
            />
          </button>
        </Tooltip>
      ))}
      <TourButton tourId={LIBRARY_TOUR_ID} />
    </div>
  )
})

export default React.memo(function LibraryHeader() {
  return (
    <div className="libraryHeader">
      <div className="libraryToolbar">
        <div className="Header">
          <div className="Header__search">
            <LibrarySearchBar />
          </div>
          <span className="Header__filters" data-tour="library-filter-controls">
            <CategoryFilter />
            <LibraryFilters />
          </span>
        </div>
        <ActionIcons />
        <div
          className="libraryToolbar__actions"
          data-tour="library-section-actions"
        >
          <ConsoleModeButton />
          <AddGameButton />
        </div>
      </div>
    </div>
  )
})
