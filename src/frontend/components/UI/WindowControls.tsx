import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SvgButton, Icon } from './basics'
import { Minus, Move, Square, X } from 'lucide-react'

function RestoreWindow() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M 7.5,8.25 V 6 A 2.25,2.25 0 0 1 9.75,3.75 H 18 A 2.25,2.25 0 0 1 20.25,6 v 8.25 A 2.25,2.25 0 0 1 18,16.5 H 15.75 M 7.5,8.25 H 6 A 2.25,2.25 0 0 0 3.75,10.5 V 18 A 2.25,2.25 0 0 0 6,20.25 h 7.5 A 2.25,2.25 0 0 0 15.75,18 V 16.5 M 7.5,8.25 h 6 a 2.25,2.25 0 0 1 2.25,2.25 v 6" />
    </svg>
  )
}

/** Whether the window is maximized, `undefined` until that is known */
export function useMaximized() {
  const [maximized, setMaximized] = useState<boolean>()

  useEffect(() => {
    // get initial window state since app might start maximized
    void window.api.isMaximized().then(setMaximized)
  }, [])
  // need to subscribe to maximized/unmaximized events to update our state
  // since double clicking on draggable areas will also maximize/unmaximize the window
  useEffect(() => window.api.handleMaximized(() => setMaximized(true)), [])
  useEffect(() => window.api.handleUnmaximized(() => setMaximized(false)), [])

  return maximized
}

/** Next to the window buttons, the window can be dragged by it on every page */
export function MoveHandle() {
  return (
    <div className="moveHandle" aria-hidden>
      <Icon glyph={Move} size="md" />
    </div>
  )
}

export default function WindowControls({ maximized }: { maximized?: boolean }) {
  const { t } = useTranslation()

  const handleMinimize = () => window.api.minimizeWindow()

  const handleMaximize = () =>
    maximized ? window.api.unmaximizeWindow() : window.api.maximizeWindow()

  const handleClose = () => window.api.closeWindow()

  return (
    <div className="windowControls">
      <SvgButton title={t('window.minimize')} onClick={handleMinimize}>
        <Icon glyph={Minus} size="lg" />
      </SvgButton>
      <SvgButton
        title={maximized ? t('window.restore') : t('window.maximize')}
        onClick={handleMaximize}
      >
        {maximized ? <RestoreWindow /> : <Icon glyph={Square} size="md" />}
      </SvgButton>
      <SvgButton
        className="close"
        title={t('button.close')}
        onClick={handleClose}
      >
        <Icon glyph={X} size="lg" />
      </SvgButton>
    </div>
  )
}
