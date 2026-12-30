import React, { lazy, Suspense, useContext, useEffect } from 'react'

import './App.css'
import './components/index.scss'
import {
  createHashRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate
} from 'react-router-dom'
import Sidebar from './components/UI/Sidebar'
import ContextProvider from './state/ContextProvider'
import { ControllerHints, Help, OfflineMessage } from './components/UI'
import DialogHandler from './components/UI/DialogHandler'
import { GameCheckWindow } from './components/UI/GameCheck'
import HeroicImport from './components/UI/HeroicImport'
import WindowControls, {
  MoveHandle,
  useMaximized
} from './components/UI/WindowControls'
import classNames from 'classnames'
import LogFileUploadDialog from './components/UI/LogFileUploadDialog'
import UploadedLogFilesList from './screens/Settings/sections/LogSettings/UploadedLogFilesList'
import { onHistoryStep } from 'common/history_step'
import { goInHistory } from './helpers/history'
import { useAddGames, useGameDrop } from './state/AddGames'
import { useInstallGameModal } from './state/InstallGameModal'
import useGlobalState from './state/GlobalStateV2'
import StoreStatusWarning from './components/UI/StoreStatusWarning'
import { ConsoleComboListener } from './screens/ConsoleMode/hooks'
import AppErrorBoundary, {
  PageErrorBoundary
} from './components/UI/AppErrorBoundary'

// Their code is only loaded once one of them is opened
const InstallModal = lazy(
  () => import('./screens/Library/components/InstallModal')
)
const AddGamesDialog = lazy(
  () => import('./screens/Library/components/InstallModal/AddGamesDialog')
)
const SettingsModal = lazy(
  () => import('./screens/Settings/components/SettingsModal')
)

function LazyModals() {
  const isInstallOpen = useInstallGameModal((state) => state.isOpen)
  const isAddingGames = useAddGames((state) => !!state.games)
  useGameDrop()
  const { settingsModalProps } = useGlobalState.keys('settingsModalProps')

  return (
    <Suspense fallback={null}>
      {isInstallOpen && <InstallModal />}
      {isAddingGames && <AddGamesDialog />}
      {settingsModalProps.isOpen && <SettingsModal {...settingsModalProps} />}
    </Suspense>
  )
}

function Root() {
  const {
    isRTL,
    isFullscreen,
    isFrameless,
    experimentalFeatures,
    help,
    disableAnimations
  } = useContext(ContextProvider)

  // On the root, to include the dialogs and menus
  useEffect(() => {
    document.documentElement.classList.toggle(
      'disableAnimations',
      disableAnimations
    )
  }, [disableAnimations])

  const hasNativeOverlayControls = navigator['windowControlsOverlay']?.visible
  const showOverlayControls = isFrameless && !hasNativeOverlayControls
  const maximized = useMaximized()
  const canMove = isFrameless && !isFullscreen && maximized === false

  const isConsoleMode = useLocation().pathname.startsWith('/console')
  // Also when the interface starts again after a game, the window stayed then
  useEffect(() => window.api.setConsoleMode(isConsoleMode), [isConsoleMode])

  const navigate = useNavigate()
  useEffect(
    () =>
      window.api.handleGoToScreen((_e, screen) =>
        navigate(screen, { state: { fromGameCard: false } })
      ),
    []
  )

  useEffect(() => onHistoryStep(goInHistory), [])

  return (
    <div
      id="app"
      // focus target used by the gamepad handler when nothing else is focused
      tabIndex={-1}
      className={classNames('App', {
        isRTL,
        frameless: isFrameless,
        fullscreen: isFullscreen,
        canMove,
        consoleMode: isConsoleMode
      })}
      // disable dragging for all elements by default
      onDragStart={(e) => e.preventDefault()}
    >
      {!isConsoleMode && (
        <>
          <ConsoleComboListener />
          <OfflineMessage />
          <Sidebar />
        </>
      )}
      <main
        className={classNames('content', { consoleContent: isConsoleMode })}
      >
        <HeroicImport />
        <DialogHandler />
        <GameCheckWindow />
        <LazyModals />
        <StoreStatusWarning />
        <LogFileUploadDialog />
        <UploadedLogFilesList />
        <Outlet />
      </main>
      <div className="controller">
        {!isConsoleMode && <ControllerHints />}
        <dialog className="simple-keyboard-wrapper">
          <div className="simple-keyboard"></div>
        </dialog>
      </div>
      {!isConsoleMode && canMove && <MoveHandle />}
      {!isConsoleMode && showOverlayControls && (
        <WindowControls maximized={maximized} />
      )}
      {!isConsoleMode && experimentalFeatures.enableHelp && (
        <Help items={help.items} />
      )}
    </div>
  )
}

// Their code is only loaded once they are opened
const page =
  (load: () => Promise<{ default: React.ComponentType }>) => async () => ({
    Component: (await load()).default
  })

const webView = page(() => import('./screens/WebView'))

const router = createHashRouter([
  {
    path: '/',
    element: <Root />,
    errorElement: <AppErrorBoundary />,
    children: [
      {
        // Pathless layout route: keeps ShellError for shell failures while
        // page errors render inside main.content and leave the shell usable.
        errorElement: <PageErrorBoundary />,
        children: [
          { index: true, lazy: page(() => import('./screens/Library')) },
          { path: 'login', lazy: page(() => import('./screens/Login')) },
          {
            path: 'gamepage/:runner/:appName',
            lazy: page(() => import('./screens/Game/GamePage'))
          },
          { path: 'store/:store', lazy: webView },
          { path: 'store-page', lazy: webView },
          { path: 'loginweb/:runner', lazy: webView },
          {
            path: 'discounts',
            lazy: page(() => import('./screens/Discounts'))
          },
          {
            path: 'settings/:type',
            lazy: page(() => import('./screens/Settings'))
          },
          {
            path: 'wine-manager',
            lazy: page(() => import('./screens/WineManager'))
          },
          {
            path: 'download-manager',
            lazy: page(() => import('./screens/DownloadManager'))
          },
          {
            path: 'console',
            lazy: page(() => import('./screens/ConsoleMode'))
          },
          { path: '*', element: <Navigate replace to="/" /> }
        ]
      }
    ]
  }
])

export default function App() {
  return <RouterProvider router={router} />
}
