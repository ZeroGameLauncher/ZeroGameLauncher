import {
  type LucideIcon,
  ExternalLink,
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Info,
  LoaderCircle,
  TriangleAlert,
  Globe
} from 'lucide-react'
import React, {
  ReactElement,
  ReactNode,
  FocusEvent as ReactFocusEvent,
  MouseEvent as ReactMouseEvent,
  AnchorHTMLAttributes,
  CSSProperties,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { NavLink } from 'react-router-dom'
import EpicLogo from 'frontend/assets/epic-logo.svg?react'
import GOGLogo from 'frontend/assets/gog-logo.svg?react'
import SideLoad from 'frontend/components/UI/ZeroIcon'
import AmazonLogo from 'frontend/assets/amazon-logo.svg?react'
import ZoomLogo from 'frontend/assets/zoom-logo.svg?react'
import ItchioLogo from 'frontend/assets/itchio-logo.svg?react'
import SteamLogo from 'frontend/assets/steam-logo.svg?react'
import EALogo from 'frontend/assets/ea-logo.svg?react'
import UbisoftLogo from 'frontend/assets/ubisoft-logo.svg?react'
import HumbleBundleLogo from 'frontend/assets/humble-bundle-logo.svg?react'
import { Runner } from 'common/types'
import classNames from 'classnames'

type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

const SIZES: Record<IconSize, number> = {
  xs: 14,
  sm: 16,
  md: 18,
  lg: 20,
  xl: 26
}

const DEFAULT_STROKE = 1.75

interface IconProps {
  glyph: LucideIcon
  size?: IconSize
  strokeWidth?: number
  className?: string
  label?: string
  fill?: string
  fillOpacity?: number
}

export function Icon({
  glyph: Glyph,
  size = 'lg',
  strokeWidth,
  className,
  label,
  fill = 'none',
  fillOpacity
}: IconProps) {
  return (
    <Glyph
      className={className}
      size={SIZES[size]}
      strokeWidth={strokeWidth ?? DEFAULT_STROKE}
      fill={fill}
      {...(fillOpacity === undefined ? {} : { fillOpacity })}
      aria-hidden={label ? undefined : true}
      aria-label={label}
    />
  )
}

interface HintProps {
  anchor: Element
  id: string
  className: string
  children: ReactNode
  onMouseEnter: () => void
  onMouseLeave: () => void
}

const HINT_MARGIN = 8

function Hint({ anchor, className, children, ...props }: HintProps) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const hint = ref.current!
    const { left, width, top, bottom } = anchor.getBoundingClientRect()
    const { offsetWidth, offsetHeight } = hint
    const center = left + width / 2
    const last = window.innerWidth - offsetWidth - HINT_MARGIN
    const x = Math.max(HINT_MARGIN, Math.min(center - offsetWidth / 2, last))
    const isBelow = top < offsetHeight + HINT_MARGIN
    hint.style.left = `${x}px`
    hint.style.top = `${isBelow ? bottom : top - offsetHeight}px`
    hint.style.setProperty('--arrow', `${center - x}px`)
    hint.classList.toggle('Hint--below', isBelow)
  }, [anchor, children])

  return createPortal(
    <div ref={ref} role="tooltip" dir="auto" className="Hint" {...props}>
      <div className="Hint__box">
        <span className={className}>{children}</span>
      </div>
    </div>,
    document.body
  )
}

interface WithHintProps {
  content: ReactNode
  className: string
  children: ReactElement
}

/** Adds a hint to its child. Nothing of it exists until it is shown. */
function WithHint({ content, className, children }: WithHintProps) {
  const [anchor, setAnchor] = useState<Element>()
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const id = useId()

  const set = (element: Element | undefined, delay: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setAnchor(element), delay)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    if (!anchor) return
    const hide = () => setAnchor(undefined)
    const onKeyDown = ({ key }: globalThis.KeyboardEvent) => {
      if (key === 'Escape') hide()
    }
    document.addEventListener('scroll', hide, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('scroll', hide, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [anchor])

  return (
    <>
      {React.cloneElement(children, {
        onMouseEnter: (event: ReactMouseEvent) => set(event.currentTarget, 100),
        onMouseLeave: () => set(undefined, 150),
        onFocus: (event: ReactFocusEvent) => {
          if (event.target.matches(':focus-visible'))
            set(event.currentTarget, 0)
        },
        onBlur: () => set(undefined, 0),
        'aria-describedby': anchor && id
      })}
      {anchor && (
        <Hint
          anchor={anchor}
          id={id}
          className={className}
          // It can have links
          onMouseEnter={() => clearTimeout(timer.current)}
          onMouseLeave={() => set(undefined, 150)}
        >
          {content}
        </Hint>
      )}
    </>
  )
}

interface TooltipProps {
  content: ReactNode
  children: ReactElement
  asChild?: boolean
}

export function Tooltip({ content, children, asChild = false }: TooltipProps) {
  return (
    <WithHint content={content} className="Tooltip__content">
      {asChild ? children : <span className="Tooltip__anchor">{children}</span>}
    </WithHint>
  )
}

interface SvgButtonProps {
  onClick: (e: ReactMouseEvent) => void
  children: JSX.Element
  className?: string
  disabled?: boolean
  title?: string
}

export function SvgButton({
  onClick,
  children,
  className = '',
  disabled = false,
  title = undefined
}: SvgButtonProps) {
  return (
    <button
      title={title}
      disabled={disabled}
      className={`svg-button ${className}`}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  children: ReactNode
  external?: boolean
  className?: string
}

export function Link({
  children,
  external = false,
  className,
  target,
  rel,
  ...rest
}: LinkProps) {
  return (
    <a
      className={classNames('Link', className)}
      target={target ?? (external ? '_blank' : undefined)}
      rel={rel ?? (external ? 'noreferrer' : undefined)}
      {...rest}
    >
      <span className="Link__label">{children}</span>
      {external && (
        <Icon glyph={ExternalLink} size="sm" className="Link__icon" />
      )}
    </a>
  )
}

interface BackButtonProps {
  to: string
  label: string
  iconOnly?: boolean
  className?: string
}

export function BackButton({
  to,
  label,
  iconOnly = false,
  className
}: BackButtonProps) {
  return (
    <NavLink
      to={to}
      title={label}
      aria-label={iconOnly ? label : undefined}
      className={classNames(
        'BackButton',
        { 'BackButton--iconOnly': iconOnly },
        className
      )}
    >
      <Icon glyph={ArrowLeft} size="md" />
      {!iconOnly && <span>{label}</span>}
    </NavLink>
  )
}

type BadgeVariant =
  | 'neutral'
  | 'strong'
  | 'accent'
  | 'info'
  | 'success'
  | 'warning'
  | 'error'

interface BadgeProps {
  children: ReactNode
  variant?: BadgeVariant
  glyph?: LucideIcon
  title?: string
  /** Accessible label for badges whose title carries extra meaning. */
  ariaLabel?: string
  className?: string
  onOverlay?: boolean
}

export function Badge({
  children,
  variant = 'neutral',
  glyph,
  title,
  ariaLabel,
  className,
  onOverlay = false
}: BadgeProps) {
  return (
    <span
      className={classNames(
        'Badge',
        `Badge--${variant}`,
        { 'Badge--onOverlay': onOverlay },
        className
      )}
      title={title}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
    >
      {glyph && <Icon glyph={glyph} size="xs" />}
      {children}
    </span>
  )
}

interface CountBadgeProps {
  count: number
  label?: string
}

export function CountBadge({ count, label }: CountBadgeProps) {
  if (count <= 0) return null

  return (
    <span className="CountBadge" aria-label={label} title={label}>
      {count}
    </span>
  )
}

interface ChipProps {
  children: ReactNode
  icon?: ReactNode
  active?: boolean
  title?: string
  onClick?: () => void
}

export function Chip({
  children,
  icon,
  active = false,
  title,
  onClick
}: ChipProps) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      className={classNames('Chip', { 'Chip--active': active })}
      onClick={onClick}
    >
      {icon}
      <span>{children}</span>
    </button>
  )
}

interface DividerProps {
  className?: string
}

export function Divider({ className }: DividerProps) {
  return <hr className={classNames('Divider', className)} />
}

interface SkeletonProps {
  width?: string
  height?: string
  radius?: string
}

export function Skeleton({
  width = '100%',
  height = '1em',
  radius = '8px'
}: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className="Skeleton"
      style={{ width, height, borderRadius: radius }}
    />
  )
}

export type AlertVariant = 'neutral' | 'info' | 'success' | 'warning' | 'error'

const GLYPHS: Record<AlertVariant, LucideIcon> = {
  neutral: Info,
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert
}

interface AlertProps {
  children: ReactNode
  variant?: AlertVariant
  title?: string
  glyph?: LucideIcon
  actions?: ReactNode
  className?: string
}

export function Alert({
  children,
  variant = 'neutral',
  title,
  glyph,
  actions,
  className
}: AlertProps) {
  const Glyph = glyph ?? GLYPHS[variant]

  return (
    <div
      className={classNames('Alert', `Alert--${variant}`, className)}
      role={variant === 'error' ? 'alert' : 'status'}
    >
      <Icon glyph={Glyph} size="lg" className="Alert__icon" />
      <div className="Alert__body">
        {title && <span className="Alert__title">{title}</span>}
        <span className="Alert__message">{children}</span>
      </div>
      {actions && <div className="Alert__actions">{actions}</div>}
    </div>
  )
}

const logos: Partial<Record<Runner, typeof EpicLogo>> = {
  legendary: EpicLogo,
  gog: GOGLogo,
  nile: AmazonLogo,
  zoom: ZoomLogo,
  itchio: ItchioLogo,
  steam: SteamLogo,
  'humble-bundle': HumbleBundleLogo,
  ea: EALogo,
  ubisoft: UbisoftLogo
}

interface StoreBadgeProps {
  runner: Runner
  title?: string
  className?: string
}

export function StoreBadge({ runner, title, className }: StoreBadgeProps) {
  const Logo = logos[runner] ?? SideLoad

  return (
    <span
      className={classNames('StoreBadge', className)}
      title={title}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <span className="StoreBadge__mark" aria-hidden="true">
        <Logo className="StoreBadge__logo" />
      </span>
    </span>
  )
}

// Logos from Font Awesome Free (CC BY 4.0): viewBox and path
const BRANDS = {
  windows: [
    '0 0 448 512',
    'M0 93.7l183.6-25.3v177.4H0V93.7zm0 324.6l183.6 25.3V268.4H0v149.9zm203.8 28L448 480V268.4H203.8v177.9zm0-380.6v180.1H448V32L203.8 65.7z'
  ],
  mac: [
    '0 0 384 512',
    'M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z'
  ],
  linux: [
    '0 0 448 512',
    'M220.8 123.3c1 .5 1.8 1.7 3 1.7 1.1 0 2.8-.4 2.9-1.5.2-1.4-1.9-2.3-3.2-2.9-1.7-.7-3.9-1-5.5-.1-.4.2-.8.7-.6 1.1.3 1.3 2.3 1.1 3.4 1.7zm-21.9 1.7c1.2 0 2-1.2 3-1.7 1.1-.6 3.1-.4 3.5-1.6.2-.4-.2-.9-.6-1.1-1.6-.9-3.8-.6-5.5.1-1.3.6-3.4 1.5-3.2 2.9.1 1 1.8 1.5 2.8 1.4zM420 403.8c-3.6-4-5.3-11.6-7.2-19.7-1.8-8.1-3.9-16.8-10.5-22.4-1.3-1.1-2.6-2.1-4-2.9-1.3-.8-2.7-1.5-4.1-2 9.2-27.3 5.6-54.5-3.7-79.1-11.4-30.1-31.3-56.4-46.5-74.4-17.1-21.5-33.7-41.9-33.4-72C311.1 85.4 315.7.1 234.8 0 132.4-.2 158 103.4 156.9 135.2c-1.7 23.4-6.4 41.8-22.5 64.7-18.9 22.5-45.5 58.8-58.1 96.7-6 17.9-8.8 36.1-6.2 53.3-6.5 5.8-11.4 14.7-16.6 20.2-4.2 4.3-10.3 5.9-17 8.3s-14 6-18.5 14.5c-2.1 3.9-2.8 8.1-2.8 12.4 0 3.9.6 7.9 1.2 11.8 1.2 8.1 2.5 15.7.8 20.8-5.2 14.4-5.9 24.4-2.2 31.7 3.8 7.3 11.4 10.5 20.1 12.3 17.3 3.6 40.8 2.7 59.3 12.5 19.8 10.4 39.9 14.1 55.9 10.4 11.6-2.6 21.1-9.6 25.9-20.2 12.5-.1 26.3-5.4 48.3-6.6 14.9-1.2 33.6 5.3 55.1 4.1.6 2.3 1.4 4.6 2.5 6.7v.1c8.3 16.7 23.8 24.3 40.3 23 16.6-1.3 34.1-11 48.3-27.9 13.6-16.4 36-23.2 50.9-32.2 7.4-4.5 13.4-10.1 13.9-18.3.4-8.2-4.4-17.3-15.5-29.7zM223.7 87.3c9.8-22.2 34.2-21.8 44-.4 6.5 14.2 3.6 30.9-4.3 40.4-1.6-.8-5.9-2.6-12.6-4.9 1.1-1.2 3.1-2.7 3.9-4.6 4.8-11.8-.2-27-9.1-27.3-7.3-.5-13.9 10.8-11.8 23-4.1-2-9.4-3.5-13-4.4-1-6.9-.3-14.6 2.9-21.8zM183 75.8c10.1 0 20.8 14.2 19.1 33.5-3.5 1-7.1 2.5-10.2 4.6 1.2-8.9-3.3-20.1-9.6-19.6-8.4.7-9.8 21.2-1.8 28.1 1 .8 1.9-.2-5.9 5.5-15.6-14.6-10.5-52.1 8.4-52.1zm-13.6 60.7c6.2-4.6 13.6-10 14.1-10.5 4.7-4.4 13.5-14.2 27.9-14.2 7.1 0 15.6 2.3 25.9 8.9 6.3 4.1 11.3 4.4 22.6 9.3 8.4 3.5 13.7 9.7 10.5 18.2-2.6 7.1-11 14.4-22.7 18.1-11.1 3.6-19.8 16-38.2 14.9-3.9-.2-7-1-9.6-2.1-8-3.5-12.2-10.4-20-15-8.6-4.8-13.2-10.4-14.7-15.3-1.4-4.9 0-9 4.2-12.3zm3.3 334c-2.7 35.1-43.9 34.4-75.3 18-29.9-15.8-68.6-6.5-76.5-21.9-2.4-4.7-2.4-12.7 2.6-26.4v-.2c2.4-7.6.6-16-.6-23.9-1.2-7.8-1.8-15 .9-20 3.5-6.7 8.5-9.1 14.8-11.3 10.3-3.7 11.8-3.4 19.6-9.9 5.5-5.7 9.5-12.9 14.3-18 5.1-5.5 10-8.1 17.7-6.9 8.1 1.2 15.1 6.8 21.9 16l19.6 35.6c9.5 19.9 43.1 48.4 41 68.9zm-1.4-25.9c-4.1-6.6-9.6-13.6-14.4-19.6 7.1 0 14.2-2.2 16.7-8.9 2.3-6.2 0-14.9-7.4-24.9-13.5-18.2-38.3-32.5-38.3-32.5-13.5-8.4-21.1-18.7-24.6-29.9s-3-23.3-.3-35.2c5.2-22.9 18.6-45.2 27.2-59.2 2.3-1.7.8 3.2-8.7 20.8-8.5 16.1-24.4 53.3-2.6 82.4.6-20.7 5.5-41.8 13.8-61.5 12-27.4 37.3-74.9 39.3-112.7 1.1.8 4.6 3.2 6.2 4.1 4.6 2.7 8.1 6.7 12.6 10.3 12.4 10 28.5 9.2 42.4 1.2 6.2-3.5 11.2-7.5 15.9-9 9.9-3.1 17.8-8.6 22.3-15 7.7 30.4 25.7 74.3 37.2 95.7 6.1 11.4 18.3 35.5 23.6 64.6 3.3-.1 7 .4 10.9 1.4 13.8-35.7-11.7-74.2-23.3-84.9-4.7-4.6-4.9-6.6-2.6-6.5 12.6 11.2 29.2 33.7 35.2 59 2.8 11.6 3.3 23.7.4 35.7 16.4 6.8 35.9 17.9 30.7 34.8-2.2-.1-3.2 0-4.2 0 3.2-10.1-3.9-17.6-22.8-26.1-19.6-8.6-36-8.6-38.3 12.5-12.1 4.2-18.3 14.7-21.4 27.3-2.8 11.2-3.6 24.7-4.4 39.9-.5 7.7-3.6 18-6.8 29-32.1 22.9-76.7 32.9-114.3 7.2zm257.4-11.5c-.9 16.8-41.2 19.9-63.2 46.5-13.2 15.7-29.4 24.4-43.6 25.5s-26.5-4.8-33.7-19.3c-4.7-11.1-2.4-23.1 1.1-36.3 3.7-14.2 9.2-28.8 9.9-40.6.8-15.2 1.7-28.5 4.2-38.7 2.6-10.3 6.6-17.2 13.7-21.1.3-.2.7-.3 1-.5.8 13.2 7.3 26.6 18.8 29.5 12.6 3.3 30.7-7.5 38.4-16.3 9-.3 15.7-.9 22.6 5.1 9.9 8.5 7.1 30.3 17.1 41.6 10.6 11.6 14 19.5 13.7 24.6zM173.3 148.7c2 1.9 4.7 4.5 8 7.1 6.6 5.2 15.8 10.6 27.3 10.6 11.6 0 22.5-5.9 31.8-10.8 4.9-2.6 10.9-7 14.8-10.4s5.9-6.3 3.1-6.6-2.6 2.6-6 5.1c-4.4 3.2-9.7 7.4-13.9 9.8-7.4 4.2-19.5 10.2-29.9 10.2s-18.7-4.8-24.9-9.7c-3.1-2.5-5.7-5-7.7-6.9-1.5-1.4-1.9-4.6-4.3-4.9-1.4-.1-1.8 3.7 1.7 6.5z'
  ],
  steam: [
    '0 0 496 512',
    'M496 256c0 137-111.2 248-248.4 248-113.8 0-209.6-76.3-239-180.4l95.2 39.3c6.4 32.1 34.9 56.4 68.9 56.4 39.2 0 71.9-32.4 70.2-73.5l84.5-60.2c52.1 1.3 95.8-40.9 95.8-93.5 0-51.6-42-93.5-93.7-93.5s-93.7 42-93.7 93.5v1.2L176.6 279c-15.5-.9-30.7 3.4-43.5 12.1L0 236.1C10.2 108.4 117.1 8 247.6 8 384.8 8 496 119 496 256zM155.7 384.3l-30.5-12.6a52.79 52.79 0 0 0 27.2 25.8c26.9 11.2 57.8-1.6 69-28.4 5.4-13 5.5-27.3.1-40.3-5.4-13-15.5-23.2-28.5-28.6-12.9-5.4-26.7-5.2-38.9-.6l31.5 13c19.8 8.2 29.2 30.9 20.9 50.7-8.3 19.9-31 29.2-50.8 21zm173.8-129.9c-34.4 0-62.4-28-62.4-62.3s28-62.3 62.4-62.3 62.4 28 62.4 62.3-27.9 62.3-62.4 62.3zm.1-15.6c25.9 0 46.9-21 46.9-46.8 0-25.9-21-46.8-46.9-46.8s-46.9 21-46.9 46.8c.1 25.8 21.1 46.8 46.9 46.8z'
  ]
}

export function BrandIcon({
  name,
  className
}: {
  name: keyof typeof BRANDS
  className?: string
}) {
  const [viewBox, path] = BRANDS[name]
  return (
    <svg
      className={className}
      viewBox={viewBox}
      height="1em"
      fill="currentColor"
      aria-hidden
    >
      <path d={path} />
    </svg>
  )
}

/** Image of a controller button: 0 to 11, 12 d-pad, 13 and 14 the sticks */
export function ButtonGlyph({ button }: { button: number }) {
  return (
    <i
      className="buttonImage"
      style={{ '--button': button } as CSSProperties}
    />
  )
}

type PlatformKey = 'windows' | 'mac' | 'linux' | 'browser'

const ALIASES: Record<string, PlatformKey> = {
  windows: 'windows',
  win32: 'windows',
  mac: 'mac',
  osx: 'mac',
  macos: 'mac',
  darwin: 'mac',
  linux: 'linux',
  browser: 'browser'
}

const PLATFORM_LABELS: Record<PlatformKey, string> = {
  windows: 'Windows',
  mac: 'macOS',
  linux: 'Linux',
  browser: 'Browser'
}

/** Name of an operating system, by any of the names stores use for it */
export const getPlatformLabel = (platform: string) =>
  PLATFORM_LABELS[ALIASES[platform.toLowerCase()]] ?? platform

/** Logo of an operating system, by any of the names stores use for it */
export function PlatformGlyph({ platform, className }: PlatformIconProps) {
  const key = ALIASES[platform.toLowerCase()]
  if (!key) return null
  return key === 'browser' ? (
    <Globe className={className} size="1em" />
  ) : (
    <BrandIcon className={className} name={key} />
  )
}

interface PlatformIconProps {
  platform: string
  className?: string
}

export function PlatformIcon({ platform }: { platform: string }) {
  const key = ALIASES[platform.toLowerCase()]
  if (!key) return null

  const label = PLATFORM_LABELS[key]

  return (
    <span className="PlatformIcon" role="img" aria-label={label} title={label}>
      <PlatformGlyph platform={key} />
    </span>
  )
}

interface InfoTooltipProps {
  content: ReactNode
  label?: string
}

export function InfoTooltip({ content, label }: InfoTooltipProps) {
  return (
    <WithHint content={content} className="InfoTooltip__content">
      <span
        className="InfoTooltip"
        data-gamepad-skip="true"
        tabIndex={0}
        role="note"
        aria-label={label}
      >
        <Icon glyph={Info} size="sm" />
      </span>
    </WithHint>
  )
}

interface InfoBoxProps {
  children: ReactNode
  text: string
}

/** A text which shows or hides more information about something */
export function InfoBox({ children, text }: InfoBoxProps) {
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)

  // A click outside closes it
  useEffect(() => {
    if (!open) return
    const onClick = ({ target }: MouseEvent) => {
      if (!wrapper.current!.contains(target as Node)) setOpen(false)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [open])

  return (
    <div className="popover-wrapper" ref={wrapper}>
      <button
        type="button"
        className="helpLink"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon glyph={Info} size="md" />
        <span>{text}</span>
      </button>
      {open && <div className="popover">{children}</div>}
    </div>
  )
}

interface TextWithProgressProps {
  text: string
  onClick?: () => void
}

export function TextWithProgress({ text, onClick }: TextWithProgressProps) {
  return (
    <div
      className="textWithProgress"
      role={onClick ? 'button' : 'status'}
      onClick={onClick}
    >
      <Icon glyph={LoaderCircle} className="lucide-spin" />
      <span className="feedback-text">{text}</span>
    </div>
  )
}

type MenuItemTone = 'default' | 'danger'

interface MenuItemProps {
  children: ReactNode
  glyph?: LucideIcon
  icon?: ReactNode
  tone?: MenuItemTone
  disabled?: boolean
  className?: string
  onClick?: () => void
}

export function MenuItem({
  children,
  glyph,
  icon,
  tone = 'default',
  disabled = false,
  className,
  onClick
}: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={classNames('MenuItem', `MenuItem--${tone}`, className)}
    >
      <span className="MenuItem__icon">
        {glyph ? <Icon glyph={glyph} size="md" /> : icon}
      </span>
      <span className="MenuItem__label">{children}</span>
    </button>
  )
}

function toneFor(value?: string | null) {
  const parsed = Number(value)

  if (!value || Number.isNaN(parsed)) {
    return 'unknown'
  }
  if (parsed > 66) {
    return 'high'
  }
  if (parsed < 33) {
    return 'low'
  }
  return 'mid'
}

export function ScoreValue({
  value,
  className
}: {
  value?: string | null
  className?: string
}) {
  return (
    <span
      className={classNames(
        'Score__value',
        `Score__value--${toneFor(value)}`,
        className
      )}
    >
      {value ?? '?'}
    </span>
  )
}
