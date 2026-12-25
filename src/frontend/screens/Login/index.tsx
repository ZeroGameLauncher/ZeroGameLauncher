import './index.scss'

import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useHelp, useAwaited } from 'frontend/hooks'
import ContextProvider from 'frontend/state/ContextProvider'
import { EpicKeyLogin, ItchioKeyLogin } from './KeyLogin'
import SteamLogin from './SteamLogin'
import StoreCard, { type StoreCardProps } from './StoreCard'

export default function Login() {
  const { epic, gog, amazon, zoom, itchio, steam, humbleBundle } =
    useContext(ContextProvider)
  const { t } = useTranslation()

  useHelp('login', t('help.title.login'), <p>{t('help.content.login')}</p>)

  const [dialog, setDialog] = useState<'epic' | 'itchio' | 'steam' | null>(null)
  const closeDialog = () => setDialog(null)

  const os = useAwaited(window.api.systemInfo.get)?.OS
  const oldMac =
    os?.platform === 'darwin' && parseInt(os.version) < 12 && os.version

  const steamUser = steam.users[0]
  const stores: (StoreCardProps | false)[] = [
    {
      runner: 'gog',
      title: t('login.title_gog'),
      description: t('login.description_gog'),
      isLoggedIn: !!gog.username,
      user: gog.username,
      logout: gog.logout
    },
    {
      runner: 'legendary',
      store: 'epic',
      title: t('login.title_epic'),
      description: t('login.description_epic'),
      isLoggedIn: !!epic.username,
      user: epic.username,
      logout: epic.logout,
      alternativeLoginAction: () => setDialog('epic')
    },
    steam.enabled && {
      runner: 'steam',
      title: t('login.title_steam'),
      description: t('login.description_steam'),
      isLoggedIn: !!steamUser,
      user: steamUser?.username || 'Unknown',
      logout: () => steam.logoutUser(steamUser.steamId),
      loginAction: () => setDialog('steam')
    },
    {
      runner: 'itchio',
      title: t('login.title_itchio'),
      description: t('login.description_itchio'),
      isLoggedIn: !!itchio.username,
      user: itchio.username || 'Unknown',
      logout: itchio.logout,
      alternativeLoginAction: () => setDialog('itchio')
    },
    {
      runner: 'nile',
      store: 'amazon',
      title: t('login.title_amazon'),
      description: t('login.description_amazon'),
      isLoggedIn: !!amazon.user_id,
      user: amazon.username || 'Unknown',
      logout: amazon.logout
    },
    {
      runner: 'zoom',
      title: t('login.title_zoom'),
      description: t('login.description_zoom'),
      isLoggedIn: !!zoom.username,
      user: zoom.username,
      logout: zoom.logout
    },
    {
      runner: 'humble-bundle',
      title: t('login.title_humble_bundle'),
      description: t('login.description_humble_bundle'),
      isLoggedIn: !!humbleBundle.email,
      user: humbleBundle.email,
      logout: humbleBundle.logout
    }
  ]

  return (
    <div className="storesPage">
      {dialog === 'epic' && <EpicKeyLogin onClose={closeDialog} />}
      {dialog === 'itchio' && <ItchioKeyLogin onClose={closeDialog} />}
      {dialog === 'steam' && <SteamLogin onClose={closeDialog} />}

      <header className="storesPage__hero">
        <h1 className="storesPage__title">{t('stores')}</h1>
        <p className="storesPage__subtitle">{t('login.message')}</p>
      </header>

      {oldMac && (
        <p className="disabledMessage">
          {t('login.old-mac', { version: oldMac })}
        </p>
      )}

      <div className="storeCardGrid">
        {stores.map(
          (store) =>
            store && (
              <StoreCard key={store.runner} {...store} disabled={!!oldMac} />
            )
        )}
      </div>
    </div>
  )
}
