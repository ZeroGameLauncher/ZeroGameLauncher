import '../../index.scss'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import classNames from 'classnames'
import {
  Alert,
  Button,
  CachedImage,
  SteamGridDBPicker,
  Icon,
  SectionHeader
} from 'frontend/components/UI'
import { Folder, LoaderCircle, RotateCcw, Search } from 'lucide-react'
import fallbackImage from 'frontend/assets/fallback_card.png'
import { useTranslation } from 'react-i18next'
import { TextInputWithIconField } from 'frontend/components/UI/fields'
import { pressable } from 'frontend/helpers/pressable'
import { useNavigate } from 'react-router-dom'

type Props = {
  backdropClick: () => void
  title: string
  hasSgdbKey: boolean
  imageUrl: string
  heroUrl: string
  setImageUrl: (val: string) => void
  setHeroUrl: (val: string) => void
  /** Images of the store, to go back to */
  original?: { image: string; hero: string }
  /** Shown on the cover */
  logoUrl?: string
  /** Below the fields of the covers */
  children?: ReactNode
}

function toFileUrl(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  const encoded = encodeURI(normalized)
    .replace(/#/g, '%23')
    .replace(/\?/g, '%3F')

  return `file://${encoded.startsWith('/') ? '' : '/'}${encoded}`
}

/** Tells that images can only be searched with a key, and where it goes */
function SgdbKeyHint({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation('gamepage')
  const navigate = useNavigate()

  return (
    <Alert variant="warning">
      {t('edit-game.sgdb.no-key-prefix')}{' '}
      <a
        {...pressable(() => {
          onLeave()
          navigate('/settings/advanced')
        })}
      >
        {t('edit-game.sgdb.no-key-link')}
      </a>
      .
    </Alert>
  )
}

export default function ImagesStep({
  backdropClick,
  title,
  imageUrl,
  setImageUrl,
  heroUrl,
  setHeroUrl,
  hasSgdbKey,
  original,
  logoUrl,
  children
}: Props) {
  const { t } = useTranslation('gamepage')

  const [searching, setSearching] = useState(false)
  const [imageLoading, setImageLoading] = useState(false)
  const [sgdbTarget, setSgdbTarget] = useState<'cover' | 'square' | null>(null)

  const currentImage = useRef(imageUrl)
  currentImage.current = imageUrl
  const foundImage = useRef('')

  // Follows the title, until the user picks an image
  useEffect(() => {
    if (!title || title === t('sideload.field.title')) return
    let isLatest = true
    const isOwn = () => currentImage.current !== foundImage.current
    const timer = setTimeout(async () => {
      if (isOwn()) return
      setSearching(true)
      const image = await window.api.findCover(title)
      if (!isLatest) return
      setSearching(false)
      if (!image || isOwn()) return
      foundImage.current = image
      setImageUrl(image)
    }, 600)
    return () => {
      isLatest = false
      setSearching(false)
      clearTimeout(timer)
    }
  }, [title])

  async function handleSelectLocalImage(target: 'cover' | 'square') {
    const path = await window.api.openDialog({
      buttonLabel: t('box.select.button'),
      properties: ['openFile'],
      title: t('box.select.image'),
      filters: [
        {
          name: 'Images',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif']
        },
        { name: 'All', extensions: ['*'] }
      ]
    })

    if (!path) return
    const fileUrl = toFileUrl(path)
    if (target === 'cover') setHeroUrl(fileUrl)
    else setImageUrl(fileUrl)
  }

  const picker = sgdbTarget && (
    <SteamGridDBPicker
      initialTitle={title}
      mode={sgdbTarget === 'cover' ? 'heroes' : 'grids'}
      onClose={() => setSgdbTarget(null)}
      onSelect={(url: string) => {
        if (sgdbTarget === 'cover') {
          setHeroUrl(url)
        } else if (url !== imageUrl) {
          setImageLoading(true)
          setImageUrl(url)
        }
        setSgdbTarget(null)
      }}
    />
  )

  const resetButton = (
    url: string,
    originalUrl: string | undefined,
    setUrl: (url: string) => void
  ) =>
    originalUrl !== undefined && (
      <Button
        variant="secondary"
        className="imageResetButton"
        icon={<Icon glyph={RotateCcw} size="md" />}
        title={t('edit-game.reset')}
        aria-label={t('edit-game.reset')}
        disabled={url === originalUrl}
        onClick={({ currentTarget }) => {
          setUrl(originalUrl)
          // It gets disabled, and a controller needs something selected
          currentTarget.parentElement?.querySelector('button')?.focus()
        }}
      />
    )

  const preview = (
    target: 'cover' | 'square',
    image: JSX.Element,
    isBusy = false
  ) => (
    <div
      className={classNames('appImageContainer', {
        hasSgdbKey,
        loading: isBusy
      })}
      {...pressable(hasSgdbKey ? () => setSgdbTarget(target) : undefined)}
    >
      {image}
      {isBusy ? (
        <div className="imageLoadingOverlay">
          <Icon glyph={LoaderCircle} size="xl" className="lucide-spin" />
        </div>
      ) : (
        hasSgdbKey && (
          <div className="imageHoverOverlay">
            <Icon glyph={Search} size="xl" />
          </div>
        )
      )}
    </div>
  )

  return (
    <>
      {picker}
      <div hidden={!!picker}>
        <div className="sideloadImagesStep">
          <div className="sideloadImagesMain">
            <SectionHeader
              title={t('sideload.images.heading')}
              subtitle={t('sideload.images.subheading')}
            />
            {!hasSgdbKey && <SgdbKeyHint onLeave={backdropClick} />}
            <div className="sideloadImagesForm">
              <TextInputWithIconField
                label={t('sideload.info.image-hint')}
                placeholder={t('sideload.placeholder.image')}
                onChange={setImageUrl}
                htmlId="sideload-image"
                value={imageUrl}
                icon={<Icon glyph={Folder} size="md" />}
                onIconClick={() => handleSelectLocalImage('square')}
                afterInput={resetButton(imageUrl, original?.image, setImageUrl)}
              />
              <TextInputWithIconField
                label={t('sideload.info.cover-hint')}
                placeholder={t('sideload.placeholder.image')}
                onChange={setHeroUrl}
                htmlId="sideload-cover"
                value={heroUrl}
                icon={<Icon glyph={Folder} size="md" />}
                onIconClick={() => handleSelectLocalImage('cover')}
                afterInput={resetButton(heroUrl, original?.hero, setHeroUrl)}
              />
              {children}
            </div>
          </div>
          <div className="sideloadImagesPreview">
            <span className="sideloadImagesPreview__caption">
              {t('sideload.images.preview')}
            </span>
            <div className="sideloadImages">
              {preview(
                'square',
                <>
                  <CachedImage
                    className={classNames('appImage', {
                      blackWhiteImage: searching
                    })}
                    src={imageUrl || fallbackImage}
                    fallback={heroUrl || fallbackImage}
                    onLoad={() => setImageLoading(false)}
                    onError={() => setImageLoading(false)}
                  />
                  {logoUrl && (
                    <CachedImage
                      className="appImageLogo"
                      src={logoUrl}
                      alt=""
                    />
                  )}
                </>,
                searching || imageLoading
              )}
              {preview(
                'cover',
                <CachedImage
                  className="appImage heroImage"
                  src={heroUrl || imageUrl || fallbackImage}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
