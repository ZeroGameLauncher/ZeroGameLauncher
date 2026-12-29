import { pressable } from 'frontend/helpers/pressable'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, LoaderCircle, Search, X } from 'lucide-react'
import { Icon } from 'frontend/components/UI/basics'
import CachedImage from 'frontend/components/UI/CachedImage'
import { TextInputWithIconField } from 'frontend/components/UI/fields'
import { SGDBGame, SGDBGrid } from 'common/types'
import { Button } from 'frontend/components/UI'
import { isUsingGamepad } from 'frontend/helpers/gamepad'
import { focusFirstControlIn } from 'frontend/helpers/settingsFocus'

interface Props {
  initialTitle: string
  onSelect: (url: string) => void
  onClose: () => void
  mode?: 'grids' | 'heroes'
}

const GRID_DIMENSIONS = ['600x900', '342x482', '660x930']
const GRID_STYLES = ['material', 'alternate', 'blurred']

export default function SteamGridDBPicker({
  initialTitle,
  onSelect,
  onClose,
  mode = 'grids'
}: Props) {
  const { t } = useTranslation()
  const [query, setQuery] = useState(initialTitle)
  const [games, setGames] = useState<SGDBGame[]>([])
  const [grids, setGrids] = useState<SGDBGrid[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedGameId, setSelectedGameId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  // It takes the place of the button which opened it
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    if (isUsingGamepad()) focusFirstControlIn(root.current!)
    return () => opener?.focus()
  }, [])

  // Only the answer to the latest request is shown
  const latest = useRef(0)
  const load = useCallback(
    async <T,>(
      request: Promise<T[]>,
      show: (results: T[]) => void,
      nothingFound: string,
      failed: string
    ) => {
      const id = ++latest.current
      setLoading(true)
      setError(null)
      setGrids([])
      const results = await request.catch(console.error)
      if (id !== latest.current) return
      setLoading(false)
      if (results?.length) show(results)
      else setError(results ? nothingFound : failed)
    },
    []
  )

  const handleSelectGame = useCallback(
    (gameId: number) => {
      setSelectedGameId(gameId)
      const { getHeroes, getGrids } = window.api.steamgriddb
      void load(
        mode === 'heroes'
          ? getHeroes({ gameId, styles: [], dimensions: [] })
          : getGrids({
              gameId,
              styles: GRID_STYLES,
              dimensions: GRID_DIMENSIONS
            }),
        setGrids,
        t('steamgriddb.error.no-grids'),
        t('steamgriddb.error.grids')
      )
    },
    [t, mode, load]
  )

  const searchGames = useCallback(
    (searchQuery: string) => {
      if (!searchQuery) return
      setGames([])
      setSelectedGameId(null)
      void load(
        window.api.steamgriddb.searchGame(searchQuery),
        (results) => {
          setGames(results)
          if (results.length === 1) handleSelectGame(results[0].id)
        },
        t('steamgriddb.error.no-games'),
        t('steamgriddb.error.search')
      )
    },
    [t, load, handleSelectGame]
  )

  const goBack = () => {
    latest.current++
    setLoading(false)
    setSelectedGameId(null)
    setGrids([])
    setError(null)
  }

  useEffect(() => {
    if (initialTitle) {
      searchGames(initialTitle)
    }
  }, [initialTitle, searchGames])

  return (
    <div ref={root} className={`SteamGridDBPicker SteamGridDBPicker--${mode}`}>
      <div className="SteamGridDBPicker__header">
        <div className="SteamGridDBPicker__title-group">
          {selectedGameId && (
            <Button variant="ghost" onClick={goBack}>
              <Icon glyph={ArrowLeft} size="md" />
            </Button>
          )}
          <h3>{t('steamgriddb.picker.title')}</h3>
        </div>
        <Button variant="ghost" onClick={onClose}>
          <Icon glyph={X} size="md" />
        </Button>
      </div>

      {!selectedGameId && (
        <TextInputWithIconField
          htmlId="steamgriddb-search"
          label={t('steamgriddb.picker.search')}
          value={query}
          onChange={setQuery}
          icon={<Icon glyph={Search} size="sm" />}
          onIconClick={() => searchGames(query)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              searchGames(query)
            }
          }}
        />
      )}

      {loading && (
        <div className="SteamGridDBPicker__loading">
          <Icon glyph={LoaderCircle} size="xl" className="lucide-spin" />
        </div>
      )}

      {error && <div className="SteamGridDBPicker__error">{error}</div>}

      {!loading && games.length > 1 && !selectedGameId && (
        <div className="SteamGridDBPicker__games">
          <h4>{t('steamgriddb.picker.select-game')}</h4>
          <ul>
            {games.map((game) => (
              <li key={game.id} {...pressable(() => handleSelectGame(game.id))}>
                {game.name}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!loading && grids.length > 0 && (
        <div className="SteamGridDBPicker__grids">
          {grids.map((grid) => (
            <div
              key={grid.id}
              className="SteamGridDBPicker__grid-item"
              {...pressable(() => onSelect(grid.url))}
            >
              <CachedImage src={grid.thumb} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
