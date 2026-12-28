import { ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import Button from '../Button'
import CachedImage from '../CachedImage'
import { Icon } from '../basics'
import type { CarouselImage } from '.'

interface FullscreenViewerProps {
  images: CarouselImage[]
  index: number
  label: string
  failedSources: ReadonlySet<string>
  placeholder?: ReactNode
  onChange: (index: number) => void
  onClose: () => void
}

const FullscreenViewer = ({
  images,
  index,
  label,
  failedSources,
  placeholder,
  onChange,
  onClose
}: FullscreenViewerProps) => {
  const { t } = useTranslation()
  const total = images.length
  const image = images[index]
  const hasMany = total > 1
  const [results, setResults] = useState<Record<string, 'loaded' | 'failed'>>(
    {}
  )
  const setResult = (result: 'loaded' | 'failed') =>
    setResults((others) => ({ ...others, [image.src]: result }))
  const imageFailed =
    failedSources.has(image.src) || results[image.src] === 'failed'
  const isLoading = !imageFailed && !results[image.src]
  const closeRef = useRef<HTMLButtonElement>(null)
  const previousRef = useRef<HTMLButtonElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const goTo = (offset: number) => onChange((index + offset + total) % total)

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Tab') {
      const buttons = [closeRef, previousRef, nextRef]
        .map((ref) => ref.current)
        .filter((button) => button !== null)
      const focused = buttons.indexOf(
        document.activeElement as HTMLButtonElement
      )
      const next = focused < 0 ? 0 : focused + (event.shiftKey ? -1 : 1)
      buttons.at(next % buttons.length)?.focus()
    } else if (event.key === 'Escape') {
      onClose()
    } else if (hasMany && event.key === 'ArrowLeft') {
      goTo(-1)
    } else if (hasMany && event.key === 'ArrowRight') {
      goTo(1)
    } else return
    event.preventDefault()
  }

  // Move focus into the dialog on open, and keep the keys inside it.
  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  })

  return createPortal(
    <div
      className="CarouselFullscreen"
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <Button
        ref={closeRef}
        variant="ghost"
        size="md"
        className="CarouselFullscreen__control CarouselFullscreen__close"
        aria-label={t('carousel.close')}
        title={t('carousel.close')}
        onClick={onClose}
        icon={<Icon glyph={X} size="lg" />}
      />

      {hasMany && (
        <Button
          ref={previousRef}
          variant="ghost"
          size="md"
          className="CarouselFullscreen__control CarouselFullscreen__previous"
          aria-label={t('carousel.previous')}
          title={t('carousel.previous')}
          onClick={() => goTo(-1)}
          icon={<Icon glyph={ChevronLeft} size="lg" />}
        />
      )}

      {imageFailed && placeholder ? (
        <div className="CarouselFullscreen__placeholder">{placeholder}</div>
      ) : (
        <CachedImage
          key={image.src}
          src={image.src}
          alt={image.alt}
          loading="eager"
          className="CarouselFullscreen__image"
          onLoad={() => setResult('loaded')}
          onFinalError={() => setResult('failed')}
        />
      )}

      {isLoading && (
        <div className="CarouselFullscreen__loading" role="status">
          <span className="CarouselFullscreen__spinner" aria-hidden="true" />
          <span className="CarouselFullscreen__announce">
            {t('carousel.loading')}
          </span>
        </div>
      )}

      {hasMany && (
        <Button
          ref={nextRef}
          variant="ghost"
          size="md"
          className="CarouselFullscreen__control CarouselFullscreen__next"
          aria-label={t('carousel.next')}
          title={t('carousel.next')}
          onClick={() => goTo(1)}
          icon={<Icon glyph={ChevronRight} size="lg" />}
        />
      )}

      <p
        className="CarouselFullscreen__counter"
        aria-live="polite"
        aria-atomic="true"
      >
        {t('carousel.position', { index: index + 1, total })}
        <span className="CarouselFullscreen__announce">, {image.alt}</span>
      </p>
    </div>,
    document.body
  )
}

export default FullscreenViewer
