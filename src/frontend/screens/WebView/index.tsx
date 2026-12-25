import './index.css'

import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useLocation, useParams } from 'react-router-dom'

import { ITCHIO_OAUTH_REDIRECT_URI } from 'common/types/itchio'
import type { NileLoginData } from 'common/types/nile'
import { UpdateComponent } from 'frontend/components/UI'
import Button from 'frontend/components/UI/Button'
import { Modal, ModalContent, ModalHeader } from 'frontend/components/UI/Modal'
import WebviewControls from 'frontend/components/UI/WebviewControls'
import {
  isUsingGamepad,
  setGamepadPassthrough,
  setWebviewInputTarget,
  toggleWebviewFocus
} from 'frontend/helpers/gamepad'
import ContextProvider from 'frontend/state/ContextProvider'

const STORE_DOMAINS: Record<string, string> = {
  epic: 'epicgames.com',
  gog: 'gog.com',
  amazon: 'gaming.amazon.com',
  zoom: 'zoom-platform.com',
  itchio: 'itch.io',
  steam: 'steampowered.com',
  'humble-bundle': 'humblebundle.com'
}

// A Cloudflare challenge is not worth coming back to
const isStoreUrl = (url: string, store: string) =>
  !url.includes('__cf_chl_') &&
  store in STORE_DOMAINS &&
  url.includes(STORE_DOMAINS[store])

const HUMBLE_STORE = 'https://www.humblebundle.com/store'

const LOGIN_URLS: Record<string, string> = {
  legendary: 'https://www.epicgames.com/id/login?responseType=code',
  gog: 'https://auth.gog.com/auth?client_id=46899977096215655&redirect_uri=https%3A%2F%2Fembed.gog.com%2Fon_login_success%3Forigin%3Dclient&response_type=code&layout=galaxy',
  zoom: 'https://www.zoom-platform.com/login?li=heroic&return_li_token=true',
  'humble-bundle':
    'https://auth.humblebundle.com/self-service/login/browser?return_to=' +
    encodeURIComponent('https://www.humblebundle.com/home/library')
}

const EPIC_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) EpicGamesLauncher'

// Adds the listeners, and returns what removes them
function listen(
  target: EventTarget,
  listeners: Record<string, (event: never) => void>
) {
  const entries = Object.entries(listeners) as [string, EventListener][]
  entries.forEach(([name, listener]) => target.addEventListener(name, listener))
  return () =>
    entries.forEach(([name, listener]) =>
      target.removeEventListener(name, listener)
    )
}

type WarnRunner = 'legendary' | 'gog' | 'nile' | 'zoom' | 'humble-bundle'

function LoginWarning({
  runner,
  onClose
}: {
  runner: WarnRunner
  onClose: () => void
}) {
  const { t } = useTranslation('gamepage')
  const navigate = useNavigate()

  const texts: Record<WarnRunner, string> = {
    legendary: t('not_logged_in.epic'),
    gog: t('not_logged_in.gog'),
    nile: t('not_logged_in.amazon'),
    zoom: t('not_logged_in.zoom'),
    'humble-bundle': t('not_logged_in.humble-bundle')
  }

  return (
    <Modal onClose={onClose} size="sm" showCloseButton>
      <ModalHeader>{t('not_logged_in.title')}</ModalHeader>
      <ModalContent>
        <p>{texts[runner]}</p>
        <Button
          className="notLoggedIn__loginButton"
          onClick={() => {
            onClose()
            void navigate(`/loginweb/${runner}`)
          }}
        >
          {t('not_logged_in.login')}
        </Button>
      </ModalContent>
    </Modal>
  )
}

export default function WebView() {
  const { t, i18n } = useTranslation()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const { epic, gog, amazon, zoom, itchio, humbleBundle, connectivity } =
    useContext(ContextProvider)

  // `store` is set to epic/gog/amazon depending on which storefront we're
  // supposed to show, `runner` is set to a runner if we're supposed to show its
  // login prompt
  const { store, runner } = useParams()

  // What is shown above the page while it loads
  const [loading, setLoading] = useState<string | null>(() =>
    t('loading.website')
  )
  // Keep the webview element in state (via a callback ref) instead of a plain
  // ref so that mounting/remounting it, e.g. when switching stores, triggers
  // a re-render and propagates the live element to children like
  // WebviewControls. A mutable ref wouldn't, leaving them with a stale webview.
  const [webview, setWebview] = useState<Electron.WebviewTag | null>(null)
  const [preloadPath, setPreloadPath] = useState('')
  const [gameInputMode, setGameInputMode] = useState(false)

  // Amazon and itch.io create their login page's address on request
  const [requestedLoginUrl, setRequestedLoginUrl] = useState('')
  const nileLogin = useRef<NileLoginData>()
  // A callback URL can be observed by several navigation events
  const isLoginHandled = useRef(false)

  const lang = i18n.language === 'pt' ? 'pt-BR' : i18n.language

  const startUrl = useMemo(() => {
    if (runner) return LOGIN_URLS[runner] ?? requestedLoginUrl
    if (!store) return new URLSearchParams(search).get('store-url') ?? ''

    sessionStorage.setItem('last-store', store)
    const lastUrl = sessionStorage.getItem(`last-url-${store}`)
    if (lastUrl && isStoreUrl(lastUrl, store)) return lastUrl

    const storeUrls: Record<string, string> = {
      epic: `https://www.epicgames.com/store/${lang}/`,
      gog: 'https://www.gog.com',
      amazon: 'https://gaming.amazon.com',
      itchio: 'https://itch.io',
      zoom: 'https://www.zoom-platform.com',
      steam: `https://store.steampowered.com/?l=${lang}`,
      'humble-bundle': HUMBLE_STORE
    }
    return storeUrls[store]
  }, [search, store, runner, lang, requestedLoginUrl])

  useEffect(() => {
    void window.api.getWebviewPreloadPath().then(setPreloadPath)
  }, [])

  useEffect(() => {
    isLoginHandled.current = false
    if (runner !== 'nile' && runner !== 'itchio') return

    let cancelled = false
    const getUrl = async () => {
      if (runner === 'itchio') return (await window.api.getItchioOAuthUrl()).url
      nileLogin.current = await window.api.getAmazonLoginData()
      return nileLogin.current.url
    }

    setRequestedLoginUrl('')
    setLoading(t('status.preparing_login'))
    getUrl()
      .catch((error) => {
        console.error(`Could not get the ${runner} login page:`, error)
        return undefined
      })
      .then((url) => {
        if (cancelled) return
        if (url) setRequestedLoginUrl(url)
        else void navigate('/login')
      })
    return () => {
      cancelled = true
    }
  }, [runner])

  const finishLogin = async (login: Promise<unknown>) => {
    setLoading(t('status.logging'))
    await login.catch((error) => console.error('The login failed:', error))
    void navigate('/login')
  }

  // The stores which send back a code in the address of the page they end on
  const handleLoginPage = (address: string) => {
    const url = new URL(address)
    const code = url.searchParams.get('code')

    if (runner === 'gog') {
      if (
        code &&
        address.startsWith('https://embed.gog.com/on_login_success')
      ) {
        void finishLogin(gog.login(code))
      }
    } else if (runner === 'legendary') {
      if (code && url.hostname === 'localhost') {
        void finishLogin(epic.login(code))
      }
    } else if (runner === 'nile') {
      const amazonCode = url.searchParams.get('openid.oa2.authorization_code')
      if (amazonCode && nileLogin.current) {
        const { client_id, code_verifier, serial } = nileLogin.current
        void finishLogin(
          amazon.login({ client_id, code: amazonCode, code_verifier, serial })
        )
      }
    } else if (runner === 'humble-bundle') {
      // Auth redirects back after login
      if (url.hostname === 'www.humblebundle.com') {
        void humbleBundle.login().then((status) => {
          if (status === 'done') void navigate('/login')
        })
      }
    }
  }

  // The stores whose callback has to be read before the page loads: a redirect
  // can strip the parameters (zoom), or there is no page at all (itch.io)
  const handleLoginCallback = (address: string) => {
    if (isLoginHandled.current || !URL.canParse(address)) return
    const { searchParams } = new URL(address)

    if (runner === 'zoom') {
      if (!searchParams.get('li_token')) return
      isLoginHandled.current = true
      void finishLogin(zoom.login(address))
    } else if (
      runner === 'itchio' &&
      address.startsWith(ITCHIO_OAUTH_REDIRECT_URI)
    ) {
      isLoginHandled.current = true
      const code = searchParams.get('code')
      const state = searchParams.get('state')
      const error = searchParams.get('error')
      if (error || !code || !state) {
        console.error(
          `itch.io OAuth callback rejected: ${error ?? 'missing code/state'}`
        )
        void navigate('/login')
        return
      }
      void finishLogin(itchio.loginWithOAuthCode({ code, state }))
    }
  }

  useLayoutEffect(() => {
    if (!webview) return

    return listen(webview, {
      'dom-ready': () => {
        setLoading(null)

        if (runner === 'legendary') webview.setUserAgent(EPIC_USER_AGENT)

        // Arm gamepad forwarding when the user got here with a controller so
        // the preload's spatial navigation takes effect. We must NOT focus the
        // webview element: that blurs the host and stops its gamepad polling
        // (see the gamepad helper). Mouse users stay in the host so they can
        // still click the sidebar / URL bar; a later switch from mouse to
        // controller is picked up by the gamepad helper's first-press detection.
        if (!gameInputMode && isUsingGamepad()) {
          toggleWebviewFocus(true)
          webview.send('zero-webview', { type: 'enter' })
        } else if (gameInputMode || runner) {
          // Login pages need keyboard input as soon as they load
          webview.focus()
        }

        if (runner) handleLoginPage(webview.getURL())
      },
      // if the page title changed it's because the store loaded so there's
      // connectivity, we can update the status without waiting for the checks
      'page-title-updated': () => {
        if (connectivity.status !== 'online') window.api.setConnectivityOnline()
      }
    })
  }, [webview, runner, preloadPath, gameInputMode])

  useEffect(() => {
    if (!webview) return

    const onNavigate = () => {
      const url = webview.getURL()
      if (store && isStoreUrl(url, store)) {
        sessionStorage.setItem(`last-url-${store}`, url)
      }
      handleLoginCallback(url)
    }
    return listen(webview, {
      'did-navigate': onNavigate,
      'did-navigate-in-page': onNavigate,
      'did-start-navigation': (event: Electron.DidStartNavigationEvent) => {
        if (event.isMainFrame) handleLoginCallback(event.url)
      },
      'will-navigate': (event: Electron.WillNavigateEvent) =>
        handleLoginCallback(event.url),
      'did-redirect-navigation': (event: Electron.DidRedirectNavigationEvent) =>
        handleLoginCallback(event.url),
      'did-fail-load': (event: Electron.DidFailLoadEvent) =>
        handleLoginCallback(event.validatedURL)
    })
  }, [webview, store, runner])

  useEffect(() => {
    if (runner !== 'itchio') return
    return window.api.onItchioOAuthCallback((_event, url) =>
      handleLoginCallback(url)
    )
  }, [runner])

  const [warnLoginFor, setWarnLoginFor] = useState<WarnRunner | null>(null)

  useEffect(() => {
    const getWarning = (): WarnRunner | null => {
      if (/epicgames\.com/.test(startUrl) && !startUrl.includes('/id/login')) {
        return epic.username ? null : 'legendary'
      }
      if (/gog\.com/.test(startUrl) && !startUrl.includes('auth.gog.com')) {
        return gog.username ? null : 'gog'
      }
      if (startUrl.includes('gaming.amazon.com')) {
        return amazon.user_id ? null : 'nile'
      }
      if (/zoom-platform\.com\/$/.test(startUrl)) {
        return zoom.username ? null : 'zoom'
      }
      if (startUrl.startsWith(HUMBLE_STORE)) {
        return humbleBundle.email ? null : 'humble-bundle'
      }
      return null
    }
    setWarnLoginFor(getWarning())
  }, [startUrl])

  useEffect(() => {
    setGameInputMode(false)
  }, [store, runner, pathname, search])

  useEffect(() => {
    setGamepadPassthrough(gameInputMode)
    return () => setGamepadPassthrough(false)
  }, [gameInputMode])

  // Register the webview as the gamepad input target while it's mounted so the
  // host's gamepad handler can forward processed inputs to the guest preload
  // (`src/webviewPreload/index.ts`) and trigger host-side actions: focus the
  // webview (arm forwarding), exit back to the sidebar, or focus the URL bar.
  // Arming is explicit (loadstop / first gamepad press); we only listen for
  // `blur` as a best-effort disarm when focus leaves the webview.
  useEffect(() => {
    if (!webview) return

    const onBlur = () => toggleWebviewFocus(false)
    webview.addEventListener('blur', onBlur)

    if (gameInputMode) {
      toggleWebviewFocus(false)
      setWebviewInputTarget(null)
      webview.send('zero-webview', { type: 'exit' })
      webview.focus()

      return () => {
        webview.removeEventListener('blur', onBlur)
      }
    }

    const focusUrlBar = () => {
      // Exit "webview drives gamepad" mode so the host handles input while
      // the user is in the URL bar.
      toggleWebviewFocus(false)
      const urlInput = document.querySelector<HTMLInputElement>(
        '.WebviewControls__urlInput'
      )
      urlInput?.focus()
      urlInput?.select()
    }

    setWebviewInputTarget({
      send: (cmd) => webview.send('zero-webview', cmd),
      exit: () => {
        // B leaves the webview: disarm, clear the guest cursor, and drop the
        // user back on the sidebar "Stores" item so they can keep navigating
        // with the controller.
        toggleWebviewFocus(false)
        webview.send('zero-webview', { type: 'exit' })
        const storesItem = document.querySelector<HTMLElement>(
          '[data-tour="sidebar-stores"]'
        )
        if (storesItem) storesItem.focus()
        else document.body.focus()
      },
      focusUrlBar
    })

    return () => {
      webview.removeEventListener('blur', onBlur)
      setWebviewInputTarget(null)
      toggleWebviewFocus(false)
    }
  }, [webview, gameInputMode])

  // Handle back/forward mouse buttons to navigate inside webview
  useEffect(() => {
    if (!webview) return

    return listen(document, {
      mouseup: (event: MouseEvent) => {
        // 3 and 4 are the usual back and forward buttons
        if (event.button === 3 && webview.canGoBack()) {
          event.preventDefault()
          webview.goBack()
        } else if (event.button === 4 && webview.canGoForward()) {
          event.preventDefault()
          webview.goForward()
        }
      }
    })
  }, [webview])

  if (!preloadPath || !startUrl) {
    return (
      <div className="WebView">
        {loading && <UpdateComponent message={loading} />}
      </div>
    )
  }

  // The page of a game uses the login of its store. The links of free games can
  // lead there through another site, so they name the store.
  const linkStore = new URLSearchParams(search).get('store')
  const partition =
    store ??
    (runner === 'legendary' ? 'epic' : runner === 'nile' ? 'amazon' : runner) ??
    Object.keys(STORE_DOMAINS).find((name) =>
      linkStore ? name.startsWith(linkStore) : isStoreUrl(startUrl, name)
    ) ??
    'other'
  const isItchioPage =
    store === 'itchio' ||
    (pathname.includes('store-page') && startUrl.includes('itch.io'))

  return (
    <div className="WebView">
      {webview && (
        <WebviewControls
          key={`controls-${store}`}
          webview={webview}
          initURL={startUrl}
          openInBrowser={runner !== 'itchio'}
          showInputToggle={isItchioPage}
          gameInputMode={gameInputMode}
          onToggleInput={() => setGameInputMode((enabled) => !enabled)}
        />
      )}
      {loading && <UpdateComponent message={loading} />}
      <webview
        key={store}
        ref={(node) => setWebview(node as Electron.WebviewTag | null)}
        className="WebView__webview"
        partition={`persist:${partition}`}
        src={startUrl}
        allowpopups={'true' as unknown as boolean}
        preload={preloadPath}
      />
      {warnLoginFor && (
        <LoginWarning
          runner={warnLoginFor}
          onClose={() => setWarnLoginFor(null)}
        />
      )}
    </div>
  )
}
