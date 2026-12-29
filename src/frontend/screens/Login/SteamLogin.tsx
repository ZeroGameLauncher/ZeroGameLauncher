import { useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { QRCodeSVG } from 'qrcode.react'
import { RefreshCw } from 'lucide-react'
import ContextProvider from 'frontend/state/ContextProvider'
import { Alert, Button, Icon } from 'frontend/components/UI'
import { LoginModal } from './KeyLogin'

interface Props {
  onClose: () => void
}

/** State of the credentials column. */
type Phase = 'idle' | 'submitting' | 'guard' | 'device'

/**
 * Steam sign-in, gated behind a limitations notice
 */
export default function SteamLogin(props: Props) {
  const { t } = useTranslation('login')
  const [agreed, setAgreed] = useState(false)

  if (agreed) return <SteamLoginForm {...props} />

  return (
    <LoginModal title={t('steam.notice.title')} {...props}>
      <p className="steam-notice">{t('steam.notice.text')}</p>
      <Button variant="primary" autoFocus onClick={() => setAgreed(true)}>
        {t('steam.notice.agree')}
      </Button>
    </LoginModal>
  )
}

/**
 * Credentials form for signing in to Steam
 */
function SteamLoginForm({ onClose }: Props) {
  const { steam } = useContext(ContextProvider)
  const { t } = useTranslation('login')

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [guardKind, setGuardKind] = useState<'email' | 'device'>('device')
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | false>(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [authenticated, setAuthenticated] = useState(false)

  const [qrUrl, setQrUrl] = useState<string | null>(null)
  const [qrScanned, setQrScanned] = useState(false)
  const [qrError, setQrError] = useState<string | false>(false)

  const mounted = useRef(true)
  const qrDone = useRef(false)
  const qrScannedRef = useRef(false)
  const loginActive = useRef(false)
  const waitsForCode = useRef(false)
  const qrListeners = useRef<Array<() => void>>([])

  const finish = () => {
    if (mounted.current) onClose()
  }

  // Swap the form for a spinner
  const markAuthenticated = () => {
    if (mounted.current) setAuthenticated(true)
  }

  // Typed QR outcomes from the backend.
  const qrErrorMessage = (code: string) => {
    switch (code) {
      case 'denied':
        return t('steam.qr.denied')
      case 'expired':
        return t('steam.qr.expired')
      case 'offline':
        return t('steam.qr.offline')
      default:
        return t('steam.qr.error')
    }
  }

  // (Re) start the QR flow
  const startQr = () => {
    qrDone.current = false
    qrScannedRef.current = false
    setQrUrl(null)
    setQrScanned(false)
    setQrError(false)

    qrListeners.current.forEach((remove) => remove())
    qrListeners.current = [
      window.api.handleSteamQrChallenge((_e, url) => setQrUrl(url)),
      window.api.handleSteamQrScanned(() => {
        qrScannedRef.current = true
        setQrScanned(true)
      })
    ]

    const onFailure = (error: unknown) => {
      qrDone.current = true
      window.api.logError(`${error}`)
      if (mounted.current) setQrError(t('steam.qr.error'))
    }

    void steam.loginQr(markAuthenticated).then((result) => {
      qrDone.current = true
      if (result.status === 'done') {
        finish()
      } else if (
        result.error &&
        result.error !== 'cancelled' &&
        mounted.current
      ) {
        setQrError(qrErrorMessage(result.error))
      }
    }, onFailure)
  }

  useEffect(() => {
    mounted.current = true
    startQr()

    const removeGuard = window.api.handleSteamGuardRequired((_e, type) => {
      waitsForCode.current = type !== 'device_confirmation'
      if (type === 'device_confirmation') {
        setPhase('device')
      } else {
        setGuardKind(type === 'email' ? 'email' : 'device')
        setCode('')
        setPhase('guard')
      }
    })
    const removeStatus = window.api.handleSteamLoginStatus((_e, status) => {
      if (status.state === 'awaiting_confirmation') {
        setStatusMessage(status.message ?? null)
      }
    })

    return () => {
      mounted.current = false
      removeGuard()
      removeStatus()
      qrListeners.current.forEach((remove) => remove())
      qrListeners.current = []
      // Nothing can give it the code any more
      if (waitsForCode.current) window.api.abort('steam-login')
      const inProgress = loginActive.current || qrScannedRef.current
      if (!inProgress && !qrDone.current) {
        window.api.cancelSteamQrLogin()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleLogin = async () => {
    setError(false)
    setStatusMessage(null)
    setPhase('submitting')
    // Steam rejects two concurrent auth sessions
    window.api.cancelSteamQrLogin()
    loginActive.current = true
    const result = await steam
      .login({ username, password }, markAuthenticated)
      .catch((error) => ({ status: 'error' as const, error: `${error}` }))
    loginActive.current = false
    waitsForCode.current = false
    if (!mounted.current) return
    if (result.status === 'done') {
      finish()
    } else {
      setPhase('idle')
      if (result.error !== 'cancelled') {
        setError(t('steam.error'))
      }
      startQr()
    }
  }

  // Send the typed Steam Guard code back to the waiting login process.
  const handleSubmitCode = () => {
    if (!code.trim()) return
    setError(false)
    window.api.submitSteamGuardCode(code.trim())
    waitsForCode.current = false
    setPhase('submitting')
  }

  const busy = phase === 'submitting' || phase === 'device'

  const primaryLabel = () => {
    if (phase === 'guard') {
      return t('steam.submitCode')
    }
    if (busy) {
      return t('button.loading')
    }
    return t('button.login')
  }

  const primaryDisabled =
    phase === 'guard' ? !code.trim() : busy || !username || !password
  const onPrimary = phase === 'guard' ? handleSubmitCode : handleLogin

  const guardLabel =
    guardKind === 'email' ? t('steam.guard.email') : t('steam.guard.device')

  const spinner = <Icon glyph={RefreshCw} size="sm" className="lucide-spin" />

  return (
    <LoginModal title={t('steam.welcome')} onClose={onClose}>
      <div className="steam-login-body">
        {authenticated && (
          <div className="steam-login-success" role="status">
            <Icon glyph={RefreshCw} size="lg" className="lucide-spin" />
            <p className="steam-status">{t('steam.loadingLibrary')}</p>
          </div>
        )}
        <div
          className={`steam-login-columns${authenticated ? ' is-hidden' : ''}`}
          aria-hidden={authenticated}
        >
          <div className="steam-login-column steam-credentials">
            <span className="steam-section-title">
              {t('steam.accountName')}
            </span>
            <label className="steam-field-label" htmlFor="steam-username">
              {t('steam.username')}
            </label>
            <input
              id="steam-username"
              type="text"
              className="sid-input"
              placeholder={t('steam.username')}
              value={username}
              autoFocus
              disabled={busy}
              onChange={(e) => setUsername(e.target.value)}
            />
            <label className="steam-field-label" htmlFor="steam-password">
              {t('steam.password')}
            </label>
            <input
              id="steam-password"
              type="password"
              className="sid-input"
              placeholder={t('steam.password')}
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !primaryDisabled && phase === 'idle') {
                  void handleLogin()
                }
              }}
            />

            {phase === 'guard' && (
              <>
                <label className="steam-field-label" htmlFor="steam-guard">
                  {guardLabel}
                </label>
                <input
                  id="steam-guard"
                  type="text"
                  className="sid-input"
                  placeholder={t('steam.guard.placeholder')}
                  value={code}
                  autoFocus
                  onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSubmitCode()
                  }}
                />
              </>
            )}

            {phase === 'device' && (
              <Alert variant="info">
                {t('steam.guard.deviceConfirmation')}
              </Alert>
            )}

            {phase === 'submitting' && (
              <p className="steam-status">
                {spinner}
                {statusMessage ?? t('steam.signingIn')}
              </p>
            )}

            {error && <Alert variant="error">{error}</Alert>}

            <Button
              variant="primary"
              fullWidth
              className="steam-signin-btn"
              onClick={onPrimary}
              disabled={primaryDisabled}
            >
              {primaryLabel()}
            </Button>
          </div>

          <div className="steam-login-divider" role="separator"></div>

          <div className="steam-login-column steam-qr-column">
            <span className="steam-section-title">{t('steam.qr.title')}</span>
            {qrUrl && !qrScanned ? (
              <div className="steam-qr-code">
                <QRCodeSVG value={qrUrl} size={200} marginSize={2} />
              </div>
            ) : (
              <div className="steam-qr-placeholder">{spinner}</div>
            )}
            <p className="steam-qr-caption">
              {qrScanned ? t('steam.qr.scanned') : t('steam.qr.caption')}
            </p>
            {qrError && <Alert variant="error">{qrError}</Alert>}
          </div>
        </div>
      </div>
    </LoginModal>
  )
}
