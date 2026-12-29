import { ReactNode, useContext, useState } from 'react'
import {
  ClipboardPaste,
  Globe,
  Info,
  Link as LinkIcon,
  RefreshCw
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon } from 'frontend/components/UI'
import { Modal, ModalContent, ModalHeader } from 'frontend/components/UI/Modal'
import ContextProvider from 'frontend/state/ContextProvider'

export function LoginModal({
  title,
  onClose,
  children
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Modal onClose={onClose} showCloseButton>
      <ModalHeader>{title}</ModalHeader>
      <ModalContent className="loginDialog">{children}</ModalContent>
    </Modal>
  )
}

interface KeyLoginProps {
  onClose: () => void
  url: string
  minLength: number
  placeholder: string
  pasteLabel: string
  errorLabel: string
  // Resolves to 'done' when it worked
  login: (key: string) => Promise<string>
  // The steps, given the box with the link
  children: (link: ReactNode) => ReactNode
}

// Logs in with a code or key copied from the store's website
function KeyLogin({
  onClose,
  url,
  minLength,
  placeholder,
  pasteLabel,
  errorLabel,
  login,
  children
}: KeyLoginProps) {
  const { t } = useTranslation('login')
  const [input, setInput] = useState('')
  const [status, setStatus] = useState<'loading' | 'error' | ''>('')
  const [linkCopied, setLinkCopied] = useState(false)
  const isTooShort = (key: string) => key.trim().length < minLength

  const handleLogin = async (key: string) => {
    if (!isTooShort(key)) {
      setStatus('loading')
      const result = await login(key.trim()).catch((error) =>
        window.api.logError(`${error}`)
      )
      if (result === 'done') return onClose()
    }
    setStatus('error')
    // Not while the next try runs
    setTimeout(() => setStatus((now) => (now === 'error' ? '' : now)), 2500)
  }

  const paste = async () => {
    const text = await window.api.clipboardReadText()
    setInput(text)
    return text
  }

  return (
    <LoginModal title={t('welcome')} onClose={onClose}>
      <div className="loginInstructions">
        {children(
          <div className="login-link">
            <span className="login-link__url">{url}</span>
            <div className="login-link__actions">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  window.api.clipboardWriteText(url)
                  setLinkCopied(true)
                }}
                icon={<Icon glyph={LinkIcon} size="sm" />}
              >
                {linkCopied ? t('button.copied') : t('button.copy')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => window.api.openExternalUrl(url)}
                icon={<Icon glyph={Globe} size="sm" />}
              >
                {t('button.open')}
              </Button>
            </div>
          </div>
        )}
      </div>
      <div className="sid-input-wrapper">
        <input
          type="password"
          className="sid-input"
          value={input}
          onAuxClick={() => void paste()}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleLogin(input)
          }}
          placeholder={placeholder}
          autoFocus
          disabled={status === 'loading'}
        />
        <button
          type="button"
          className="sid-input-action"
          onClick={() => void paste().then(handleLogin)}
          disabled={status === 'loading'}
          aria-label={pasteLabel}
          title={pasteLabel}
        >
          <Icon glyph={ClipboardPaste} size="sm" />
        </button>
      </div>
      {status === 'loading' && (
        <p className="message">
          <Icon glyph={RefreshCw} className="lucide-spin" />
        </p>
      )}
      <Button
        variant="primary"
        onClick={() => void handleLogin(input)}
        disabled={!!status || isTooShort(input)}
      >
        {status === 'loading'
          ? t('button.loading')
          : status
            ? errorLabel
            : t('button.login')}
      </Button>
    </LoginModal>
  )
}

const EPIC_LOGIN_URL = 'https://legendary.gl/epiclogin'
const openSidInfo = () =>
  window.api.openExternalUrl(
    'https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/wiki/How-To:-Epic-Alternative-Login'
  )

export function EpicKeyLogin({ onClose }: { onClose: () => void }) {
  const { epic } = useContext(ContextProvider)
  const { t } = useTranslation('login')

  return (
    <KeyLogin
      onClose={onClose}
      url={EPIC_LOGIN_URL}
      minLength={30}
      placeholder={t('sid.placeholder')}
      pasteLabel={t('sid.paste_and_login')}
      errorLabel={t('button.error')}
      login={async (sid) => {
        const result = await epic.login(sid)
        if (result === 'done') await window.api.getUserInfo()
        return result
      }}
    >
      {(link) => (
        <>
          <p>{t('message.part1')}</p>
          <ol>
            <li>
              {`${t('message.part2')} `}
              <span
                onClick={() => window.api.openExternalUrl(EPIC_LOGIN_URL)}
                className="epicLink"
              >
                {t('message.part3')}
              </span>
              {`${t('message.part4')} `}
              <span onClick={openSidInfo} className="sid">
                {t('message.part5')}
                <Info style={{ marginLeft: '4px' }} />
              </span>
              {link}
            </li>
            <li>
              {`${t('message.part6')} `}
              <span onClick={openSidInfo} className="sid">
                {t('message.part7')}
              </span>
              {` ${t('message.part8')}`}
            </li>
          </ol>
        </>
      )}
    </KeyLogin>
  )
}

export function ItchioKeyLogin({ onClose }: { onClose: () => void }) {
  const { itchio } = useContext(ContextProvider)
  const { t } = useTranslation('login')

  return (
    <KeyLogin
      onClose={onClose}
      url="https://itch.io/user/settings/api-keys"
      minLength={20}
      placeholder={t('itchio.api_key_placeholder')}
      pasteLabel={t('itchio.paste_and_login')}
      errorLabel={t('button.itchio_error')}
      login={(apiKey) => itchio.login({ apiKey })}
    >
      {(link) => (
        <>
          <p>{t('itchio.instructions')}</p>
          {link}
        </>
      )}
    </KeyLogin>
  )
}
