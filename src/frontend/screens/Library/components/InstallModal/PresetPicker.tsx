import type { TFunction } from 'i18next'
import type { ContextType } from 'frontend/types'
import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { CircleCheck, Globe, Layers, Plus } from 'lucide-react'

import {
  SIDELOAD_PRESETS,
  getSideloadPresetText,
  type SideloadPreset
} from 'common/sideload_presets'
import {
  Badge,
  CachedImage,
  Icon,
  InfoTooltip,
  SectionHeader
} from 'frontend/components/UI'
import { FeatureCard } from 'frontend/components/UI/layout'
import Button from 'frontend/components/UI/Button'
import { ModalContent } from 'frontend/components/UI/Modal'
import { addTargets } from 'frontend/state/AddGames'
import ContextProvider from 'frontend/state/ContextProvider'
import { closeInstallGameModal } from 'frontend/state/InstallGameModal'
import fallbackImage from 'frontend/assets/fallback_card.png'

type Props = {
  onSelectPreset: (preset: SideloadPreset) => void
  onCustom: () => void
}

/** Closing does not stop an installer, so ask before leaving a running one */
export const askToLeaveInstaller = (
  t: TFunction<'gamepage'>,
  showDialogModal: ContextType['showDialogModal'],
  leave: () => void
) =>
  showDialogModal({
    title: t('sideload.presets.closing.title'),
    message: t('sideload.presets.closing.message'),
    type: 'MESSAGE',
    buttons: [
      {
        text: t('sideload.presets.closing.continue'),
        variant: 'primary',
        onClick: leave
      },
      { text: t('sideload.presets.closing.cancel') }
    ]
  })

type PresetStatus = {
  installed: boolean
  prefixExists: boolean
  prefix?: string
}

function PresetCard({
  preset,
  artwork,
  installed,
  onSelect
}: {
  preset: SideloadPreset
  artwork?: string
  installed: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation('gamepage')
  const isLauncher = preset.kind === 'launcher'
  const { description } = getSideloadPresetText(t, preset)

  return (
    <div
      className={classNames('presetCard', {
        'presetCard--installed': installed
      })}
      onClick={onSelect}
      data-testid={`preset-${preset.id}`}
    >
      <FeatureCard
        className="presetCard__card"
        layout="inline"
        icon={
          <CachedImage
            className="presetCard__art"
            src={artwork || fallbackImage}
            fallback={fallbackImage}
            alt={preset.title}
          />
        }
        title={preset.title}
        description={description}
        meta={
          <>
            <Badge variant="neutral" glyph={isLauncher ? Layers : Globe}>
              {isLauncher
                ? t('sideload.presets.badge-launcher')
                : t('sideload.presets.badge-web')}
            </Badge>
            {installed && (
              <Badge variant="success" glyph={CircleCheck}>
                {t('sideload.presets.installed')}
              </Badge>
            )}
          </>
        }
        action={
          <div className="presetCard__actions">
            <Button
              variant={installed ? 'ghost' : 'secondary'}
              size="md"
              fullWidth
              onClick={(event) => {
                event.stopPropagation()
                onSelect()
              }}
            >
              {installed
                ? t('sideload.presets.add-again')
                : t('sideload.presets.add')}
            </Button>
          </div>
        }
      />
    </div>
  )
}

function CustomEntry({ onSelect }: { onSelect: () => void }) {
  const { t } = useTranslation('gamepage')

  return (
    <div
      className="presetCustomEntry"
      onClick={onSelect}
      data-testid="preset-custom"
    >
      <span className="presetCustomEntry__icon">
        <Icon glyph={Plus} size="lg" />
      </span>
      <span className="presetCustomEntry__text">
        <span className="presetCustomEntry__title">
          {t('sideload.presets.custom.title')}
        </span>
        <span className="presetCustomEntry__description">
          {t('sideload.presets.custom.description')}
        </span>
        <span className="presetCustomEntry__hint">
          {t('sideload.presets.custom.store-hint')}
        </span>
      </span>
      <Button
        variant="secondary"
        onClick={(event) => {
          event.stopPropagation()
          onSelect()
        }}
      >
        {t('sideload.presets.custom.action')}
      </Button>
    </div>
  )
}

export default function PresetPicker({ onSelectPreset, onCustom }: Props) {
  const { t } = useTranslation('gamepage')
  const { showDialogModal } = useContext(ContextProvider)
  const [artwork, setArtwork] = useState<Record<string, string>>({})
  const [statuses, setStatuses] = useState<Record<string, PresetStatus>>({})

  useEffect(() => {
    let cancelled = false

    for (const { id } of SIDELOAD_PRESETS) {
      window.api
        .getSideloadPresetArtwork(id)
        .then(({ square }) => {
          if (!cancelled) setArtwork((others) => ({ ...others, [id]: square }))
        })
        .catch(() => {})
    }
    window.api
      .getSideloadPresetStatuses()
      .then((result) => {
        if (!cancelled) setStatuses(result)
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [])

  const selectPreset = (preset: SideloadPreset) => {
    const status = statuses[preset.id]

    if (status?.installed || status?.prefixExists) {
      const prefix = status.prefix ?? ''
      showDialogModal({
        title: status.installed
          ? t('sideload.presets.installed-warning.title', {
              title: preset.title
            })
          : t('sideload.presets.prefix-warning.title'),
        message: status.installed
          ? prefix
            ? t('sideload.presets.installed-warning.message', { prefix })
            : t('sideload.presets.installed-warning.no-prefix-message')
          : t('sideload.presets.prefix-warning.message', { prefix }),
        buttons: [
          {
            text: t('sideload.presets.warning.continue'),
            variant: 'primary',
            onClick: () => onSelectPreset(preset)
          },
          { text: t('button.cancel') }
        ],
        type: 'MESSAGE'
      })
      return
    }

    onSelectPreset(preset)
  }

  return (
    <ModalContent className="presetPicker">
      <SectionHeader
        title={t('sideload.presets.title')}
        subtitle={t('sideload.presets.subtitle')}
      />

      <CustomEntry onSelect={onCustom} />
      <Button
        variant="secondary"
        onClick={() => {
          closeInstallGameModal()
          addTargets([])
        }}
      >
        {t('add-games.title')}
      </Button>

      <div className="presetPicker__sectionHeader">
        <span>{t('sideload.presets.or-use-presets')}</span>
        <InfoTooltip
          content={t('sideload.presets.disclaimer-short')}
          label={t('sideload.presets.title')}
        />
      </div>

      <div className="presetPicker__grid">
        {SIDELOAD_PRESETS.map((preset) => (
          <PresetCard
            key={preset.id}
            preset={preset}
            artwork={artwork[preset.id]}
            installed={Boolean(statuses[preset.id]?.installed)}
            onSelect={() => selectPreset(preset)}
          />
        ))}
      </div>
    </ModalContent>
  )
}
