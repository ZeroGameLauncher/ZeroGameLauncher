import React, {
  KeyboardEvent,
  ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import classNames from 'classnames'
import { useTranslation } from 'react-i18next'
import { Icon } from 'frontend/components/UI/basics'
import ContextProvider from 'frontend/state/ContextProvider'

const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'

type ModalSize = 'sm' | 'md' | 'lg'
type ModalTone = 'default' | 'destructive' | 'error'

interface ModalProps {
  children: ReactNode
  /** The dialog stays open if this returns false */
  onClose: () => unknown
  size?: ModalSize
  tone?: ModalTone
  fullHeight?: boolean
  showCloseButton?: boolean
  className?: string
  disableBackdropClose?: boolean
}

export const Modal: React.FC<ModalProps> = ({
  children,
  onClose,
  size = 'md',
  tone = 'default',
  fullHeight = false,
  showCloseButton = false,
  className,
  disableBackdropClose = false
}) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(true)
  const { disableDialogBackdropClose } = useContext(ContextProvider)

  const dialog = useRef<HTMLDivElement>(null)
  const isBackdropPressed = useRef(false)

  // A field of the dialog can have the focus right after the first render
  const [focusedBefore] = useState(() => document.activeElement)
  useLayoutEffect(() => {
    let opener = document.activeElement as HTMLElement | null
    if (dialog.current?.contains(opener)) opener = focusedBefore as HTMLElement
    else dialog.current?.focus()
    // Or the gamepad ends up with nothing focused
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  const close = () => {
    if (onClose() !== false) setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const { key, shiftKey, target } = event
    // An open select closes itself
    if (key === 'Escape' && (target as Element).tagName !== 'OPTION') {
      event.stopPropagation()
      close()
    } else if (key === 'Tab') {
      event.stopPropagation()
      const controls = Array.from(
        dialog.current!.querySelectorAll<HTMLElement>(FOCUSABLE)
      ).filter(
        (control) =>
          !control.matches(':disabled') && control.getClientRects().length
      )
      const isAtStart = target === dialog.current || target === controls[0]
      if (shiftKey ? isAtStart : target === controls.at(-1)) {
        event.preventDefault()
        controls.at(shiftKey ? -1 : 0)?.focus()
      }
    }
  }

  if (!open) return null

  return createPortal(
    <div
      className="Modal__backdrop"
      onKeyDown={onKeyDown}
      onMouseDown={({ target, currentTarget }) => {
        isBackdropPressed.current = target === currentTarget
      }}
      onClick={({ target, currentTarget }) => {
        const isAllowed = !disableBackdropClose && !disableDialogBackdropClose
        if (target === currentTarget && isBackdropPressed.current && isAllowed)
          close()
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={classNames(
          'Modal',
          `Modal--${size}`,
          `Modal--${tone}`,
          { 'Modal--fullHeight': fullHeight },
          className
        )}
      >
        <button
          type="button"
          aria-label={t('button.close')}
          className="Modal__closeButton"
          onClick={close}
          // Used by the gamepad to go back, so it always exists
          hidden={!showCloseButton}
        >
          <Icon glyph={X} size="lg" />
        </button>
        {children}
      </div>
    </div>,
    document.body
  )
}

interface ModalContentProps {
  children: ReactNode
  className?: string
}

export const ModalContent: React.FC<ModalContentProps> = ({
  children,
  className
}) => <div className={classNames('Modal__content', className)}>{children}</div>

type ModalFooterLayout = 'inline' | 'stacked'

interface ModalFooterProps {
  children: ReactNode
  layout?: ModalFooterLayout
  className?: string
}

export const ModalFooter: React.FC<ModalFooterProps> = ({
  children,
  layout = 'inline',
  className
}) => (
  <footer
    className={classNames(
      'Modal__footer',
      `Modal__footer--${layout}`,
      className
    )}
  >
    {children}
  </footer>
)

interface ModalHeaderProps {
  children: ReactNode
  meta?: ReactNode
}

export const ModalHeader: React.FC<ModalHeaderProps> = ({ children, meta }) => (
  <header className="Modal__header">
    <h2 className="Modal__title">{children}</h2>
    {meta && <div className="Modal__meta">{meta}</div>}
  </header>
)
