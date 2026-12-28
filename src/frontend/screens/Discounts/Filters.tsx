import { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Heart, Layers, type LucideIcon } from 'lucide-react'
import { Button, Chip, FilterSection } from 'frontend/components/UI'
import { Icon } from 'frontend/components/UI/basics'
import {
  MultiSelectField,
  RangeSlider,
  SelectField
} from 'frontend/components/UI/fields'
import SearchBar from 'frontend/components/UI/SearchBar'
import {
  PAGE_SIZE_OPTIONS,
  PEGI_AGE_OPTIONS,
  RATING_SCALE_MAX,
  type DiscountSort,
  type Filters,
  type Option,
  type Tab,
  type View
} from './helpers'

interface Props {
  filters: Filters & View
  onChange: (changed: Partial<Filters & View>) => void
  /** Nothing to reset when missing */
  onReset?: () => void
  tab: Tab
  currencyCode: string
  isGogLoggedIn: boolean
  regionSelector?: ReactNode
}

export default function DiscountFilters({
  filters,
  onChange,
  onReset,
  tab,
  currencyCode,
  isGogLoggedIn,
  regionSelector
}: Props) {
  const { t } = useTranslation()
  const { isGogOnly, maxPrice, years } = tab
  const { ratingRange, maxPegiAge, storeTab } = filters
  const priceRange = filters.priceRange ?? [0, maxPrice]
  const yearRange = filters.releaseYearRange ?? years

  const sortOptions: [DiscountSort, label: string][] = [
    ['trending', t('discounts.sort.trending')],
    ['discount', t('discounts.sort.discount')],
    ['price-asc', t('discounts.sort.priceAsc')],
    ['price-desc', t('discounts.sort.priceDesc')],
    ['release-desc', t('discounts.sort.releaseDesc')],
    ['release-asc', t('discounts.sort.releaseAsc')],
    ['rating-desc', t('discounts.sort.ratingDesc')],
    ['rating-asc', t('discounts.sort.ratingAsc')]
  ]

  const select = (
    label: string,
    htmlId: string,
    value: string,
    onSelect: (value: string) => void,
    options: [value: string, label: string][]
  ) => (
    <FilterSection label={label}>
      <SelectField
        htmlId={`discountFilters__${htmlId}`}
        value={value}
        onChange={onSelect}
        extraClass="discountFilters__dropdown"
        options={options}
      />
    </FilterSection>
  )

  const multiSelect = (
    label: string,
    htmlId: string,
    key: 'selectedGenres' | 'selectedFeatures' | 'selectedOS',
    options: Option[],
    placeholder: string
  ) =>
    options.length > 0 && (
      <FilterSection label={label}>
        <MultiSelectField
          htmlId={`discountFilters__${htmlId}`}
          values={filters[key]}
          onChange={(values) => onChange({ ...filters, [key]: values })}
          placeholder={placeholder}
          options={options}
          extraClass="discountFilters__dropdown"
        />
      </FilterSection>
    )

  const chip = (
    key: 'wishlistOnly' | 'hideOwned' | 'hideDlcs' | 'showMature',
    glyph: LucideIcon,
    label: string
  ) => (
    <Chip
      active={filters[key]}
      icon={<Icon glyph={glyph} size="md" />}
      onClick={() => onChange({ ...filters, [key]: !filters[key] })}
    >
      {label}
    </Chip>
  )

  return (
    <aside className="discountFilters" aria-label={t('header.filters')}>
      <div className="discountFilters__sticky">
        <div className="discountFilters__head">
          <h3 className="discountFilters__title">{t('header.filters')}</h3>
          <Button
            variant="ghost"
            size="sm"
            onClick={onReset}
            disabled={!onReset}
          >
            {t('header.reset')}
          </Button>
        </div>

        <SearchBar
          value={filters.searchQuery}
          onInputChanged={(searchQuery) => onChange({ searchQuery })}
          placeholder={t('search')}
        />
      </div>

      <div className="discountFilters__sections">
        {regionSelector && (
          <FilterSection className="discountFilters__regionSection">
            {regionSelector}
          </FilterSection>
        )}

        {select(
          t('discounts.filters.sort'),
          'sort',
          filters.sortBy,
          (value) => onChange({ sortBy: value as DiscountSort }),
          sortOptions
        )}
        {isGogOnly &&
          multiSelect(
            t('discounts.filters.genres'),
            'genres',
            'selectedGenres',
            tab.genres,
            t('discounts.filters.genresPlaceholder')
          )}
        {multiSelect(
          t('discounts.filters.features'),
          'features',
          'selectedFeatures',
          tab.features,
          t('discounts.filters.featuresPlaceholder')
        )}
        {multiSelect(
          t('discounts.filters.platform'),
          'platform',
          'selectedOS',
          tab.systems,
          t('discounts.filters.platformAny')
        )}
        {isGogOnly &&
          select(
            t('discounts.filters.ageRating'),
            'age',
            String(maxPegiAge ?? 'all'),
            (value) =>
              onChange({ maxPegiAge: value === 'all' ? null : Number(value) }),
            [
              ['all', t('discounts.filters.ageRatingAll')],
              ...PEGI_AGE_OPTIONS.map((age): [string, string] => [
                String(age),
                t('discounts.filters.ageRatingOption', { age })
              ])
            ]
          )}

        {tab.hasOneCurrency && (
          <FilterSection label={t('discounts.filters.price')}>
            <RangeSlider
              value={priceRange}
              onChange={(range) => onChange({ priceRange: range })}
              min={0}
              max={maxPrice}
              ariaLabel={t('discounts.filters.price')}
              valueLabel={`${currencyCode} ${priceRange[0]} - ${priceRange[1]}`}
              minLabel={`${currencyCode} 0`}
              maxLabel={`${currencyCode} ${maxPrice}`}
            />
          </FilterSection>
        )}

        {isGogOnly && (
          <>
            <FilterSection label={t('discounts.filters.rating')}>
              <RangeSlider
                value={ratingRange}
                onChange={(range) => onChange({ ratingRange: range })}
                min={0}
                max={RATING_SCALE_MAX}
                step={0.5}
                ariaLabel={t('discounts.filters.rating')}
                valueLabel={ratingRange.map((n) => n.toFixed(1)).join(' - ')}
                minLabel="0.0"
                maxLabel={RATING_SCALE_MAX.toFixed(1)}
              />
            </FilterSection>
            <FilterSection label={t('discounts.filters.releaseYear')}>
              <RangeSlider
                value={yearRange}
                onChange={(range) => onChange({ releaseYearRange: range })}
                min={years[0]}
                max={years[1]}
                disabled={years[0] === years[1]}
                ariaLabel={t('discounts.filters.releaseYear')}
                valueLabel={yearRange.join(' - ')}
                minLabel={years[0]}
                maxLabel={years[1]}
              />
            </FilterSection>
          </>
        )}

        {select(
          t('discounts.filters.pageSize'),
          'pageSize',
          String(filters.pageSize),
          (value) => onChange({ pageSize: Number(value) }),
          PAGE_SIZE_OPTIONS.map((size) => [String(size), String(size)])
        )}

        {(storeTab === 'all' || storeTab === 'gog') && (
          <FilterSection label={t('header.display')}>
            {isGogOnly && isGogLoggedIn && (
              <>
                {chip(
                  'wishlistOnly',
                  Heart,
                  t('discounts.filters.wishlistOnly')
                )}
                {chip('hideOwned', EyeOff, t('discounts.filters.hideOwned'))}
              </>
            )}
            {isGogOnly &&
              chip('hideDlcs', Layers, t('discounts.filters.hideDlcs'))}
            {chip('showMature', Eye, t('discounts.filters.showMature'))}
          </FilterSection>
        )}
      </div>
    </aside>
  )
}
