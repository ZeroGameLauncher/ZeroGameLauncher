import '../../index.scss'
import { useEffect, useRef, useState } from 'react'
import classNames from 'classnames'
import {
  Alert,
  CachedImage,
  SteamGridDBPicker,
  Icon,
  SectionHeader
} from 'frontend/components/UI'
import { Folder, LoaderCircle, Search } from 'lucide-react'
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
  hasSgdbKey
}: Props) {
  const { t } = useTranslation('gamepage')

  const [searching, setSearching] = useState(false)
  const [imageLoading, setImageLoading] = useState(false)
  const [sgdbTarget, setSgdbTarget] = useState<'cover' | 'square' | null>(null)

  // Back to the image which was changed, it was gone while the picker was open
  const previews = useRef<HTMLDivElement>(null)
  const changed = useRef(sgdbTarget)
  useEffect(() => {
    const last = changed.current
    changed.current = sgdbTarget
    if (sgdbTarget || !last) return
    const index = last === 'square' ? 0 : 1
    const preview = previews.current?.children[index] as HTMLElement | undefined
    preview?.focus()
  }, [sgdbTarget])

  const currentImage = useRef(imageUrl)
  currentImage.current = imageUrl
  const foundImage = useRef('')

  // Follows the title, until the user picks an image
  useEffect(() => {
    if (!title || title === t('sideload.field.title')) return
    const timer = setTimeout(() => void searchImage(), 600)
    return () => clearTimeout(timer)
  }, [title])

  async function searchImage() {
    if (currentImage.current !== foundImage.current) return
    setSearching(true)

    try {
      const response = await fetch(
        `https://steamgrid.usebottles.com/api/search/${encodeURIComponent(title)}`,
        { signal: AbortSignal.timeout(3500) }
      )
      const image: unknown = await response.json()
      if (
        typeof image === 'string' &&
        image.startsWith('http') &&
        currentImage.current === foundImage.current
      ) {
        foundImage.current = image
        setImageUrl(image)
      }
    } catch (error) {
      window.api.logError(`${error}`)
    } finally {
      setSearching(false)
    }
  }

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

  if (sgdbTarget) {
    return (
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
  }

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
          />
          <TextInputWithIconField
            label={t('sideload.info.cover-hint')}
            placeholder={t('sideload.placeholder.image')}
            onChange={setHeroUrl}
            htmlId="sideload-cover"
            value={heroUrl}
            icon={<Icon glyph={Folder} size="md" />}
            onIconClick={() => handleSelectLocalImage('cover')}
          />
        </div>
      </div>
      <div className="sideloadImagesPreview">
        <span className="sideloadImagesPreview__caption">
          {t('sideload.images.preview')}
        </span>
        <div className="sideloadImages" ref={previews}>
          {preview(
            'square',
            <CachedImage
              className={classNames('appImage', {
                blackWhiteImage: searching
              })}
              src={imageUrl || fallbackImage}
              fallback={heroUrl || fallbackImage}
              onLoad={() => setImageLoading(false)}
              onError={() => setImageLoading(false)}
            />,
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
  )
}
