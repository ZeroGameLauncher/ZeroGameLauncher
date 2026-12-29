import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppUpdate } from 'common/types'
import Button from './Button'
import { RemoteHtml } from './RemoteHtml'

export function useAppUpdate() {
  const [update, setUpdate] = useState<AppUpdate>()

  useEffect(() => {
    void window.api.getAppUpdate().then(setUpdate)
    return window.api.onAppUpdate((e, changed) => setUpdate(changed))
  }, [])

  return { update, isNewer: !!update && update.status !== 'current' }
}

export const versionName = (version = '', commit = '') =>
  [version, commit && `(${commit})`].filter(Boolean).join(' ')

/** What a click on the update does next, or what it is doing */
export function UpdateLabel({ update }: { update: AppUpdate }) {
  const { t } = useTranslation()
  switch (update.status) {
    case 'current':
      return <>{t('app-update.up-to-date')}</>
    case 'available':
      return <>{t('app-update.available')}</>
    case 'downloading':
      return <>{`${t('app-update.downloading')} ${update.percent}%`}</>
    case 'ready':
      return <>{t('app-update.restart')}</>
  }
}

/** What is new in a newer Zero, and the button that installs it */
export function UpdateDetails({ update }: { update: AppUpdate }) {
  return (
    <>
      {update.changes && (
        <div className="changelogModalContent">
          <RemoteHtml html={update.changes} />
        </div>
      )}
      <Button
        disabled={update.status === 'downloading'}
        onClick={() => window.api.installAppUpdate()}
      >
        <UpdateLabel update={update} />
      </Button>
    </>
  )
}
