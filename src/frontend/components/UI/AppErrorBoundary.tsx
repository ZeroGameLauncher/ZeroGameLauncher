import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useRouteError } from 'react-router-dom'
import { ArrowLeft, RefreshCw, RotateCcw } from 'lucide-react'

import AppErrorPanel from './AppErrorPanel'

const useRoute = () => {
  const { pathname, search, hash } = useLocation()
  return `${pathname}${search}${hash}`
}

/** Fills the window, for errors of what is around the pages */
export default function AppErrorBoundary() {
  const { t } = useTranslation()
  const error = useRouteError()

  return (
    <AppErrorPanel
      variant="shell"
      title={t('error.boundary.title')}
      subtitle={t('error.boundary.subtitle')}
      error={error}
      route={useRoute()}
      primaryAction={{
        label: t('error.reload'),
        icon: RefreshCw,
        onClick: () => window.location.reload()
      }}
      logCrash
      autoFocusTitle
    />
  )
}

/** Only takes the place of the page, the sidebar stays */
export function PageErrorBoundary() {
  const { t } = useTranslation()
  const error = useRouteError()
  const route = useRoute()
  const navigate = useNavigate()

  return (
    <AppErrorPanel
      variant="page"
      title={t('error.page.title')}
      subtitle={t('error.page.subtitle')}
      error={error}
      route={route}
      primaryAction={{
        label: t('error.back-to-library'),
        icon: ArrowLeft,
        onClick: () => navigate('/')
      }}
      menuActionsBefore={[
        {
          id: 'retry',
          label: t('error.retry-page'),
          icon: RotateCcw,
          onSelect: () => navigate(route, { replace: true })
        }
      ]}
      logCrash
      autoFocusTitle
    />
  )
}
