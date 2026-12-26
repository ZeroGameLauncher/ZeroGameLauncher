import './kept_settings'
import {
  I18nextProvider,
  initReactI18next,
  useTranslation
} from 'react-i18next'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import i18next from 'i18next'
import { supportedLanguages } from 'common/languages'
import { translationsFrom } from 'common/translations'
import { initGamepad } from './helpers/gamepad'

import './index.scss'
import './themes.scss'
import GlobalState from './state/GlobalState'
import { configStore } from './helpers/electronStores'
import {
  DEFAULT_THEME,
  isBuiltinTheme,
  migrateTheme,
  toThemeClassName
} from './helpers/themes'
import { UpdateComponent } from './components/UI/UpdateComponent'

window.addEventListener('online', () => {
  window.api.connectivityChanged('check-online')
})

window.addEventListener('offline', () => {
  window.api.connectivityChanged('offline')
})

window.addEventListener('error', (ev: ErrorEvent) => {
  // Notices about sizes that changed while they were measured have none
  if (ev.error) window.api.logError(ev.error)
})

// `fetch` can't read local files, which the packaged interface consists of
const translations = translationsFrom(
  async (name) =>
    new Promise((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.onload = () => resolve(request.responseText)
      request.onerror = () => reject(new Error(`Could not read ${name}`))
      request.open('GET', `locales/${name}`)
      request.send()
    })
)

initGamepad()

document.addEventListener('keydown', (e) => {
  // Ctrl+F or Cmd+F, focus search bar
  if ((e.ctrlKey || e.metaKey) && e.key.toLocaleLowerCase() === 'f') {
    document.getElementById('search')?.focus()
  }

  if (e.ctrlKey || e.metaKey) {
    // Ctrl+R or Cmd+R, reload
    // Ctrl+L or Cmd+L, show library
    // Ctrl+J or Cmd+J, download manager
    // Ctrl+K or Cmd+K, settings
    // Ctrl+Q or Cmd+Q, quit Zero
    if (['r', 'j', 'k', 'l', 'q'].includes(e.key)) {
      window.api.processShortcut(`ctrl+${e.key}`)
    }

    // Ctrl+Shift+I or Cmd+Shift+I, open devtools
    if (e.key === 'I') {
      window.api.processShortcut(`ctrl+shift+${e.key.toLocaleLowerCase()}`)
    }
  }
})

const storage: Storage = window.localStorage

const languageCode: string =
  configStore.get_nodefault('language') ?? storage.getItem('language') ?? 'en'
configStore.set('language', languageCode)
document.documentElement.lang = languageCode

window.setCustomCSS = (cssString: string) => {
  document.getElementById('customCSS')!.textContent = cssString
}

window.api
  .getCustomCSS()
  .then(window.setCustomCSS)
  .catch(() => {})

i18next
  .use(translations)
  .use(initReactI18next)
  .init({
    returnEmptyString: false,
    returnNull: false,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false
    },
    lng: languageCode,
    react: {
      useSuspense: true
    },
    supportedLngs: supportedLanguages
  })

function Loading() {
  const { t } = useTranslation()
  return <UpdateComponent message={t('label.loading')} />
}

const App = lazy(async () => import('./App'))

createRoot(document.getElementById('root')!).render(
  <GlobalState>
    <I18nextProvider i18n={i18next}>
      <Suspense fallback={<Loading />}>
        <App />
      </Suspense>
    </I18nextProvider>
  </GlobalState>
)

let themeClasses: string[] = []

// helper function to set the theme class and load custom css if needed
window.setTheme = async (themeClass: string) => {
  document.querySelector('style.customTheme')?.remove()

  let theme = migrateTheme(themeClass)
  let cssContent = ''

  if (!isBuiltinTheme(theme)) {
    try {
      cssContent = await window.api.getThemeCSS(theme)
    } catch {
      cssContent = ''
    }

    // Unknown themes are treated as custom ones, so a theme removed from
    // Zero would leave the body without any theme variables.
    if (!cssContent) {
      theme = DEFAULT_THEME
    }
  }

  if (theme !== themeClass) {
    configStore.set('theme', theme)
  }

  if (!isBuiltinTheme(theme)) {
    const style = document.createElement('style')
    style.classList.add('customTheme')
    style.textContent = cssContent
    document.body.insertAdjacentElement('afterbegin', style)
  }

  // The body has other classes too, which stay
  document.body.classList.remove(...themeClasses)
  themeClasses = toThemeClassName(theme).match(/\S+/g) ?? []
  document.body.classList.add(...themeClasses)

  if (navigator.windowControlsOverlay?.visible) {
    const titlebarOverlay = Object.fromEntries(
      ['height', 'color', 'symbol-color']
        .map((item) => [
          item === 'symbol-color' ? 'symbolColor' : item,
          getComputedStyle(document.body)
            .getPropertyValue(`--titlebar-${item}`)
            .trim()
        ])
        .filter(([, val]) => !!val)
    )
    window.api.setTitleBarOverlay(titlebarOverlay)
  }

  return theme
}

const themeClass = configStore.get('theme', DEFAULT_THEME)
void window.setTheme(themeClass)

void window.api
  .requestAppSettings()
  .then(({ logo = 'worn' }) => (document.documentElement.dataset.logo = logo))

/**
 * Fits an image into another size, for the artwork of shortcuts. The sides are
 * filled with a blurred copy. Called by the backend, returns a data URL.
 */
window.imageData = async (src: string, width: number, height: number) => {
  const image = new Image()
  image.crossOrigin = 'anonymous' // or the result can't be read
  image.src = src
  await image.decode()

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!

  const backgroundHeight = (image.height * width) / image.width
  context.filter = 'blur(10px)'
  context.drawImage(
    image,
    0,
    (height - backgroundHeight) / 2,
    width,
    backgroundHeight
  )

  const foregroundWidth = (image.width * height) / image.height
  context.filter = 'none'
  context.drawImage(
    image,
    (width - foregroundWidth) / 2,
    0,
    foregroundWidth,
    height
  )

  return canvas.toDataURL('image/jpeg', 0.9)
}
