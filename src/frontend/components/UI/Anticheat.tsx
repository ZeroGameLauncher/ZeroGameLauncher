import type { TFunction } from 'i18next'
import { Link, Alert } from 'frontend/components/UI/basics'
import { MouseEvent, useContext, useId, useState } from 'react'
import { AntiCheatInfo, Runner } from 'common/types'
import { createNewWindow } from 'frontend/helpers'
import { isFortniteOnLinux } from 'frontend/helpers/games'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import Button from './Button'
import { DetailList } from './layout'

const GUIDE = 'https://www.easy.ac/support/articles#linux-setup'

function FortniteLinuxCopy() {
  const { t } = useTranslation()

  return (
    <>
      <span className="fortniteLinuxCopy__body">
        {t('anticheat.fortnite_linux.body')}
      </span>
      <span className="fortniteLinuxCopy__caveat">
        {t('anticheat.fortnite_linux.caveat')}
      </span>
      <span className="fortniteLinuxCopy__trackerNote">
        {t('anticheat.fortnite_linux.tracker_note')}
      </span>
      <Link href={GUIDE}>{t('anticheat.fortnite_linux.guide')}</Link>
    </>
  )
}

function FortniteLinuxNotice() {
  const { t } = useTranslation()

  return (
    <Alert
      className="anticheatInfo"
      variant="info"
      title={t('anticheat.fortnite_linux.title')}
    >
      <FortniteLinuxCopy />
    </Alert>
  )
}

export const getFortniteLinuxConfirmOptions = (
  t: TFunction,
  handleInstall: (path?: string, ignoreAnticheat?: boolean) => unknown,
  path?: string
) => ({
  title: t('anticheat.fortnite_linux.title'),
  message: <FortniteLinuxCopy />,
  buttons: [
    {
      text: t('anticheat.fortnite_linux.continue_installation'),
      onClick: () => {
        void handleInstall(path, true)
      }
    },
    {
      text: t('button.cancel'),
      onClick: () => null
    }
  ]
})

type Props = {
  anticheatInfo: AntiCheatInfo | null
  appName?: string
  runner?: Runner
  compact?: boolean
}

const awacyUrl = 'https://areweanticheatyet.com/'

const VARIANTS = {
  Supported: 'success',
  Running: 'success',
  Working: 'success',
  Broken: 'error',
  Denied: 'error'
} as const

export default function Anticheat({
  anticheatInfo,
  appName,
  runner,
  compact = false
}: Props) {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const [expanded, setExpanded] = useState(!compact)
  const detailsId = useId()

  // Fortnite on Linux has its own notice, shown even when AreWeAntiCheatYet
  // has no data for it.
  if (isFortniteOnLinux(platform, { appName, runner })) {
    return <FortniteLinuxNotice />
  }

  if (!anticheatInfo) {
    return null
  }

  const variant = VARIANTS[anticheatInfo.status] ?? 'warning'
  const mayNotWork = ['Denied', 'Broken', 'Unknown'].includes(
    anticheatInfo.status
  )

  const latestUpdate =
    anticheatInfo.reference ||
    anticheatInfo.updates[anticheatInfo.updates.length - 1]?.reference

  const onLastReferenceClick = (event: MouseEvent) => {
    event.preventDefault()
    createNewWindow(latestUpdate)
  }

  const onAWACYClick = (event: MouseEvent) => {
    event.preventDefault()
    createNewWindow(awacyUrl)
  }

  const items = [
    {
      label: t('anticheat.anticheats'),
      value: anticheatInfo.anticheats.length
        ? anticheatInfo.anticheats.join(', ')
        : t('anticheat.removed')
    },
    {
      label: t('anticheat.status'),
      value: (
        <>
          {anticheatInfo.status}
          {latestUpdate && (
            <>
              {' '}
              <a className="link" href="#" onClick={onLastReferenceClick}>
                ({t('anticheat.reference')})
              </a>
            </>
          )}
        </>
      )
    }
  ]

  if (platform === 'linux') {
    items.push({
      label: t('anticheat.source'),
      value: (
        <a className="link" href="#" onClick={onAWACYClick}>
          AreWeAntiCheatYet
        </a>
      )
    })
  }

  const body = (
    <>
      {mayNotWork && (
        <p className="anticheatInfo__note">
          {t('anticheat.multiplayer_may_not_work')}
        </p>
      )}
      <DetailList items={items} />
    </>
  )

  if (compact) {
    return (
      <Alert
        className="anticheatInfo anticheatInfo--compact"
        title={t('anticheat.title')}
        variant={variant}
      >
        {mayNotWork && !expanded && (
          <span className="anticheatInfo__summary">
            {t('anticheat.multiplayer_may_not_work')}
          </span>
        )}
        <Button
          variant="link"
          className="anticheatInfo__detailsToggle"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded
            ? t('install.anticheat.hideDetails')
            : t('install.anticheat.details')}
        </Button>
        <div
          id={detailsId}
          className="anticheatInfo__details"
          hidden={!expanded}
        >
          {body}
        </div>
      </Alert>
    )
  }

  return (
    <Alert
      className="anticheatInfo"
      title={t('anticheat.title')}
      variant={variant}
    >
      {body}
    </Alert>
  )
}
