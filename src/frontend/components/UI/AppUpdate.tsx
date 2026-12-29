import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppUpdate } from 'common/types'
import Button from './Button'
import { RemoteHtml } from './RemoteHtml'
import { ProgressBar } from './UpdateComponent'

const LABELS = {
  current: 'app-update.up-to-date',
  available: 'app-update.available',
  downloading: 'app-update.downloading',
  ready: 'app-update.restart'
} as const

/** `label` is the state, or what a click does. `newer` is only a newer Zero */
export function useAppUpdate() {
  const { t } = useTranslation()
  const [update, setUpdate] = useState<AppUpdate>()

  useEffect(() => {
    void window.api.getAppUpdate().then(setUpdate)
    return window.api.onAppUpdate((e, changed) => setUpdate(changed))
  }, [])

  if (!update) return {}
  const { status, percent } = update
  const progress = percent === undefined ? '' : ` ${percent}%`
  return {
    label: t(LABELS[status]) + progress,
    newer: status === 'current' ? undefined : update
  }
}

/** What is new in a newer Zero, with its download or the button for it */
export function UpdateDetails() {
  const { label, newer } = useAppUpdate()
  return (
    <>
      {newer?.changes && (
        <div className="changelogModalContent">
          <RemoteHtml html={newer.changes} />
        </div>
      )}
      {newer?.status === 'downloading' ? (
        <div>
          {label}
          <ProgressBar value={newer.percent} label={label} size="md" />
        </div>
      ) : (
        <Button onClick={() => window.api.installAppUpdate()}>{label}</Button>
      )}
    </>
  )
}
