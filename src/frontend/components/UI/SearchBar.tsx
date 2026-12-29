import { HTMLAttributes, InputHTMLAttributes, useEffect, useRef } from 'react'
import { Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

interface Props {
  suggestionsListItems?: JSX.Element[]
  onInputChanged: (text: string) => void
  value: string
  placeholder: string
  inputProps?: Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'defaultValue' | 'onChange' | 'ref'
  >
  suggestionsListProps?: HTMLAttributes<HTMLUListElement>
}

export default function SearchBar({
  suggestionsListItems,
  onInputChanged,
  value,
  placeholder,
  inputProps,
  suggestionsListProps
}: Props) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      const typing =
        tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable
      if (e.key === '/' && !typing) {
        e.preventDefault()
        input.current?.focus()
      } else if (
        e.key === 'Escape' &&
        document.activeElement === input.current
      ) {
        input.current?.blur()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const onClear = () => {
    onInputChanged('')
    input.current?.focus()
  }

  return (
    <div className="SearchBar" data-testid="searchBar">
      <Search
        className="searchButton"
        size={22}
        strokeWidth={1.75}
        aria-hidden
      />
      <input
        ref={input}
        data-testid="searchInput"
        placeholder={placeholder}
        // this id is used for the virtualkeyboard, don't change it,
        // if this must be changed, reflect the change in src/helpers/virtualKeyboard.ts#searchInput
        // and in src/helpers/gamepad.ts#isSearchInput
        id="search"
        className="searchBarInput"
        {...inputProps}
        value={value}
        onChange={(event) => onInputChanged(event.target.value)}
      />
      {value.length > 0 && (
        <>
          <ul className="autoComplete" role="listbox" {...suggestionsListProps}>
            {suggestionsListItems}
          </ul>

          <button
            className="clearSearchButton"
            onClick={onClear}
            aria-label={t('common.clear_all')}
          >
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        </>
      )}
    </div>
  )
}
