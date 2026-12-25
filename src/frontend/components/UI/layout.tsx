import { HTMLAttributes, ReactNode, useState, useContext } from 'react'
import {
  type LucideIcon,
  ArrowLeft,
  ChevronRight,
  Check,
  TriangleAlert,
  X,
  CircleHelp,
  Brush,
  HeartCrack,
  RefreshCw,
  Trash2
} from 'lucide-react'
import { Icon, Skeleton } from './basics'
import { pressable } from 'frontend/helpers/pressable'
import { NavLink } from 'react-router-dom'
import classNames from 'classnames'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import Button from './Button'

type PanelTone = 'translucent' | 'solid' | 'glass'
type PanelPadding = 'none' | 'sm' | 'md' | 'lg'

interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
  tone?: PanelTone
  padding?: PanelPadding
}

export function Panel({
  children,
  tone = 'translucent',
  padding = 'md',
  className,
  ...divProps
}: PanelProps) {
  return (
    <div
      className={classNames(
        'Panel',
        `Panel--${tone}`,
        `Panel--padding-${padding}`,
        className
      )}
      {...divProps}
    >
      {children}
    </div>
  )
}

interface FilterSectionProps {
  label?: string
  children: ReactNode
  className?: string
}

export function FilterSection({
  label,
  children,
  className
}: FilterSectionProps) {
  return (
    <div className={classNames('FilterSection', className)}>
      {label ? <div className="FilterSection__label">{label}</div> : null}
      <div className="FilterSection__items">{children}</div>
    </div>
  )
}

interface SectionHeaderProps {
  title: string
  subtitle?: ReactNode
  className?: string
}

export function SectionHeader({
  title,
  subtitle,
  className
}: SectionHeaderProps) {
  return (
    <div className={classNames('SectionHeader', className)}>
      <div className="SectionHeader__text">
        <h2 className="SectionHeader__title">{title}</h2>
        {subtitle !== undefined && subtitle !== null && (
          <span className="SectionHeader__subtitle">{subtitle}</span>
        )}
      </div>
    </div>
  )
}

type SettingRowLayout = 'inline' | 'stacked'

interface SettingRowProps {
  label: ReactNode
  children: ReactNode
  labelAfter?: ReactNode
  description?: ReactNode
  layout?: SettingRowLayout
  htmlFor?: string
  className?: string
}

export function SettingRow({
  label,
  children,
  labelAfter,
  description,
  layout = 'inline',
  htmlFor,
  className
}: SettingRowProps) {
  const Label = htmlFor ? 'label' : 'span'

  return (
    <div
      className={classNames('SettingRow', `SettingRow--${layout}`, className)}
    >
      <div className="SettingRow__text">
        <span className="SettingRow__labelLine">
          <Label className="SettingRow__label" htmlFor={htmlFor}>
            {label}
          </Label>
          {labelAfter}
        </span>
        {description && (
          <span className="SettingRow__description">{description}</span>
        )}
      </div>
      <div className="SettingRow__control">{children}</div>
    </div>
  )
}

interface SpecCardProps {
  title: string
  media?: ReactNode
  children: ReactNode
}

export function SpecCard({ title, media, children }: SpecCardProps) {
  return (
    <Panel padding="md" className="SpecCard">
      <span className="SpecCard__title">{title}</span>
      {media && <div className="SpecCard__media">{media}</div>}
      <div className="SpecCard__body">{children}</div>
    </Panel>
  )
}

interface StatCardProps {
  label: string
  value: ReactNode
  glyph?: LucideIcon
  className?: string
  onClick?: () => void
}

export function StatCard({
  label,
  value,
  glyph,
  className,
  onClick
}: StatCardProps) {
  return (
    <Panel
      tone="glass"
      padding="sm"
      className={classNames('StatCard', className, {
        'StatCard--clickable': !!onClick
      })}
      {...pressable(onClick)}
    >
      <span className="StatCard__label">
        {glyph && <Icon glyph={glyph} size="sm" />}
        {label}
      </span>
      <span className="StatCard__value">{value}</span>
    </Panel>
  )
}

interface FeatureCardProps {
  title: string
  icon?: ReactNode
  description?: ReactNode
  meta?: ReactNode
  action?: ReactNode
  layout?: 'stacked' | 'inline'
  className?: string
}

export function FeatureCard({
  title,
  icon,
  description,
  meta,
  action,
  layout = 'stacked',
  className
}: FeatureCardProps) {
  const body = (
    <div className="FeatureCard__body">
      <h3 className="FeatureCard__title">{title}</h3>
      {description && <p className="FeatureCard__description">{description}</p>}
    </div>
  )

  return (
    <Panel
      padding="lg"
      className={classNames('FeatureCard', `FeatureCard--${layout}`, className)}
    >
      {layout === 'inline' ? (
        <div className="FeatureCard__header">
          {icon && <div className="FeatureCard__icon">{icon}</div>}
          <div className="FeatureCard__inlineContent">
            {body}
            {meta && <div className="FeatureCard__meta">{meta}</div>}
          </div>
        </div>
      ) : (
        <>
          {(icon || meta) && (
            <div className="FeatureCard__header">
              {icon && <div className="FeatureCard__icon">{icon}</div>}
              {meta && <div className="FeatureCard__meta">{meta}</div>}
            </div>
          )}
          {body}
        </>
      )}
      {action && <div className="FeatureCard__footer">{action}</div>}
    </Panel>
  )
}

export interface DetailItem {
  label: string
  value: ReactNode
  glyph?: LucideIcon
  onClick?: () => void
  title?: string
}

interface DetailListProps {
  items: DetailItem[]
  columns?: 1 | 2
  className?: string
}

export function DetailList({ items, columns = 1, className }: DetailListProps) {
  if (!items.length) {
    return null
  }

  const hasIcons = items.some((item) => item.glyph)

  return (
    <dl
      className={classNames(
        'DetailList',
        `DetailList--cols-${columns}`,
        className,
        {
          'DetailList--withIcons': hasIcons
        }
      )}
    >
      {items.map((item) => (
        <div
          key={item.label}
          className={classNames('DetailList__row', {
            'DetailList__row--clickable': !!item.onClick
          })}
          {...pressable(item.onClick)}
          title={item.title}
        >
          {hasIcons && (
            <span className="DetailList__icon">
              {item.glyph && <Icon glyph={item.glyph} size="sm" />}
            </span>
          )}
          <dt className="DetailList__label">{item.label}</dt>
          <dd className="DetailList__value">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

interface EmptyStateProps {
  title: ReactNode
  glyph?: LucideIcon
  description?: ReactNode
  action?: ReactNode
  className?: string
}

export function EmptyState({
  title,
  glyph,
  description,
  action,
  className
}: EmptyStateProps) {
  return (
    <div className={classNames('EmptyState', className)}>
      {glyph && (
        <span className="EmptyState__icon">
          <Icon glyph={glyph} size="xl" />
        </span>
      )}
      <p className="EmptyState__title">{title}</p>
      {description && <p className="EmptyState__description">{description}</p>}
      {action && <div className="EmptyState__action">{action}</div>}
    </div>
  )
}

interface SettingsCardProps {
  title: string
  children: ReactNode
  glyph?: LucideIcon
  description?: string
  meta?: ReactNode
  actions?: ReactNode
  className?: string
}

export function SettingsCard({
  title,
  children,
  glyph,
  description,
  meta,
  actions,
  className
}: SettingsCardProps) {
  return (
    <Panel className={classNames('SettingsCard', className)}>
      <div className="SettingsCard__header">
        {glyph && (
          <Icon glyph={glyph} size="lg" className="SettingsCard__icon" />
        )}
        <h3 className="SettingsCard__title">{title}</h3>
        {meta && <span className="SettingsCard__meta">{meta}</span>}
        {actions && <div className="SettingsCard__actions">{actions}</div>}
      </div>
      {description && (
        <p className="SettingsCard__description">{description}</p>
      )}
      <div className="SettingsCard__body">{children}</div>
    </Panel>
  )
}

interface PageHeaderProps {
  title?: string
  description?: string
  backTo?: string
  backLabel?: string
  actions?: ReactNode
  className?: string
}

export function PageHeader({
  title,
  description,
  backTo,
  backLabel,
  actions,
  className
}: PageHeaderProps) {
  return (
    <header className={classNames('PageHeader', className)}>
      <div className="PageHeader__text">
        <div className="PageHeader__titleLine">
          {backTo && (
            <NavLink
              to={backTo}
              title={backLabel}
              aria-label={backLabel}
              className="PageHeader__back"
            >
              <Icon glyph={ArrowLeft} size="lg" />
            </NavLink>
          )}
          {title && <h1 className="PageHeader__title">{title}</h1>}
        </div>
        {description && (
          <p className="PageHeader__description">{description}</p>
        )}
      </div>
      {actions && <div className="PageHeader__actions">{actions}</div>}
    </header>
  )
}

interface NavListItem {
  to: string
  label: string
  glyph?: LucideIcon
}

interface NavListProps {
  items: NavListItem[]
  className?: string
  'aria-label'?: string
}

export function NavList({
  items,
  className,
  'aria-label': ariaLabel
}: NavListProps) {
  return (
    <nav className={classNames('NavList', className)} aria-label={ariaLabel}>
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            classNames('NavList__item', {
              'NavList__item--active': isActive
            })
          }
        >
          {item.glyph && (
            <Icon glyph={item.glyph} size="sm" className="NavList__glyph" />
          )}
          <span className="NavList__label">{item.label}</span>
          <Icon
            glyph={ChevronRight}
            size="sm"
            className="NavList__chevron"
            strokeWidth={2}
          />
        </NavLink>
      ))}
    </nav>
  )
}

interface SegmentedControlItem<T extends string> {
  value: T
  label: string
  glyph?: LucideIcon
}

interface SegmentedControlProps<T extends string> {
  items: SegmentedControlItem<T>[]
  value: T
  onChange: (value: T) => void
  'aria-label'?: string
  className?: string
}

export function SegmentedControl<T extends string>({
  items,
  value,
  onChange,
  'aria-label': ariaLabel,
  className
}: SegmentedControlProps<T>) {
  return (
    <div
      className={classNames('SegmentedControl', className)}
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map((item) => {
        const active = item.value === value
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={classNames('SegmentedControl__item', {
              'SegmentedControl__item--active': active
            })}
            onClick={() => onChange(item.value)}
          >
            {item.glyph && <Icon glyph={item.glyph} size="sm" />}
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

export interface StepperStep {
  title: string
  description?: string
}

interface StepperProps {
  steps: StepperStep[]
  activeStep: number
  className?: string
  /** Makes the steps which can be selected clickable */
  onSelect?: (step: number) => void
  canSelect?: (step: number) => boolean
}

type StepStatus = 'completed' | 'active' | 'upcoming'

export function Stepper({
  steps,
  activeStep,
  className,
  onSelect,
  canSelect
}: StepperProps) {
  return (
    <ol className={classNames('Stepper', className)}>
      {steps.map((step, idx) => {
        const status: StepStatus =
          idx < activeStep
            ? 'completed'
            : idx === activeStep
              ? 'active'
              : 'upcoming'

        return (
          <li
            key={idx}
            className={classNames('Stepper__step', `Stepper__step--${status}`)}
            aria-current={status === 'active' ? 'step' : undefined}
          >
            {onSelect && (
              <button
                type="button"
                className="Stepper__select"
                aria-label={step.title}
                disabled={!canSelect?.(idx)}
                onClick={() => onSelect(idx)}
              />
            )}
            <div className="Stepper__indicator">
              <span
                className="Stepper__connector Stepper__connector--before"
                aria-hidden
              />
              <span
                className="Stepper__connector Stepper__connector--after"
                aria-hidden
              />
              <span className="Stepper__badge">
                {status === 'completed' && (
                  <Icon glyph={Check} size="md" className="Stepper__check" />
                )}
                {status === 'active' && (
                  <span className="Stepper__number">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                )}
              </span>
            </div>
            <div className="Stepper__text">
              <span className="Stepper__title">{step.title}</span>
              {step.description && (
                <span className="Stepper__description">{step.description}</span>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export interface TableColumn<T> {
  key: string
  header: ReactNode
  render: (row: T) => ReactNode
  align?: 'start' | 'end'
  width?: string
  collapseOnNarrow?: boolean
  className?: string
}

interface TableProps<T> {
  columns: TableColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string
  caption?: string
  density?: 'comfortable' | 'compact'
  stickyHeader?: boolean
  loading?: boolean
  loadingRows?: number
  empty?: ReactNode
  className?: string
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  caption,
  density = 'comfortable',
  stickyHeader = true,
  loading = false,
  loadingRows = 6,
  empty,
  className
}: TableProps<T>) {
  const cellClassName = (column: TableColumn<T>) =>
    classNames(
      'Table__cell',
      `Table__cell--${column.align ?? 'start'}`,
      column.className,
      { 'Table__cell--collapse': column.collapseOnNarrow }
    )

  const renderBody = () => {
    if (loading) {
      return Array.from({ length: loadingRows }, (_, index) => (
        <tr className="Table__row" key={`skeleton-${index}`}>
          {columns.map((column) => (
            <td className={cellClassName(column)} key={column.key}>
              <div className="Table__cellInner">
                <Skeleton height="14px" width="60%" />
              </div>
            </td>
          ))}
        </tr>
      ))
    }

    if (!rows.length) {
      return (
        <tr className="Table__row">
          <td className="Table__emptyCell" colSpan={columns.length}>
            {empty}
          </td>
        </tr>
      )
    }

    return rows.map((row) => (
      <tr key={rowKey(row)} className="Table__row">
        {columns.map((column) => (
          <td className={cellClassName(column)} key={column.key}>
            <div className="Table__cellInner">{column.render(row)}</div>
          </td>
        ))}
      </tr>
    ))
  }

  return (
    <div
      className={classNames('Table', `Table--${density}`, className, {
        'Table--stickyHeader': stickyHeader
      })}
    >
      <table className="Table__table">
        {caption && <caption className="Table__caption">{caption}</caption>}
        <thead className="Table__head">
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                style={column.width ? { width: column.width } : undefined}
                className={classNames(
                  'Table__headCell',
                  `Table__cell--${column.align ?? 'start'}`,
                  column.className,
                  { 'Table__cell--collapse': column.collapseOnNarrow }
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="Table__body">{renderBody()}</tbody>
      </table>
    </div>
  )
}

interface Props {
  storageKey: string
  children: ReactNode
  title: string
}

export function DismissibleBanner({ storageKey, children, title }: Props) {
  const { t } = useTranslation()
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(storageKey) === 'true'
  )

  if (dismissed) return null

  const close = () => {
    localStorage.setItem(storageKey, 'true')
    setDismissed(true)
  }

  return (
    <div className="DismissibleBanner" role="status">
      <Icon
        className="DismissibleBanner__icon"
        glyph={TriangleAlert}
        size="sm"
      />
      <div className="DismissibleBanner__body">
        <span className="DismissibleBanner__title">{title}</span>
        <span className="DismissibleBanner__message">{children}</span>
      </div>
      <button
        aria-label={t('button.close')}
        className="DismissibleBanner__close"
        onClick={close}
        type="button"
      >
        <Icon glyph={X} size="sm" />
      </button>
    </div>
  )
}

export const OfflineMessage = () => {
  const { t } = useTranslation()
  const { connectivity } = useContext(ContextProvider)

  // render nothing if online
  if (connectivity.status === 'online') {
    return <></>
  }

  let content = t('offline-message.offline')

  if (connectivity.status === 'check-online') {
    if (connectivity.retryIn) {
      content = t('offline-message.offline-retry-in', {
        seconds: connectivity.retryIn
      })
    } else {
      content = t('offline-message.retrying')
    }
  }

  const hintHtml = t('offline-message.hint', { newline: '<br />' })

  const onIgnore = () => {
    window.api.setConnectivityOnline()
  }

  return (
    <div className="offline-message">
      <span>
        {content}
        <button className="ignore" onClick={onIgnore}>
          ({t('offline-message.ignore')})
        </button>
      </span>
      <button
        className="hint-hover"
        aria-label={t('offline-message.hint-label')}
      >
        <Icon glyph={CircleHelp} size="sm" />
      </button>
      <span
        className="retry-hint"
        dangerouslySetInnerHTML={{ __html: hintHtml }}
      ></span>
    </div>
  )
}

export function ErrorComponent({ message }: { message: string }) {
  const { t } = useTranslation()
  const { refreshLibrary, showResetDialog } = useContext(ContextProvider)

  return (
    <div className="errorComponent">
      <Panel className="errorComponent__panel" padding="lg" tone="solid">
        <EmptyState
          action={
            <div className="errorComponent__actions">
              <Button
                fullWidth
                icon={<Icon glyph={RefreshCw} size="sm" />}
                onClick={async () =>
                  refreshLibrary({
                    checkForUpdates: true,
                    runInBackground: false
                  })
                }
              >
                {t('generic.library.refresh')}
              </Button>
              <Button
                fullWidth
                icon={<Icon glyph={Brush} size="sm" />}
                onClick={() => window.api.clearCache(true)}
                variant="ghost"
              >
                {t('settings.clear-cache')}
              </Button>
              <Button
                fullWidth
                icon={<Icon glyph={Trash2} size="sm" />}
                onClick={showResetDialog}
                variant="danger"
              >
                {t('settings.reset-app')}
              </Button>
            </div>
          }
          description={t('error.recovery')}
          glyph={HeartCrack}
          title={message}
        />
      </Panel>
    </div>
  )
}
