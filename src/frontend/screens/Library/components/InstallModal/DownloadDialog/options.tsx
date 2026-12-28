import { Trans, useTranslation } from 'react-i18next'
import {
  SelectField,
  ToggleSwitch,
  TextInputField
} from 'frontend/components/UI'
import { toIntlLocale } from 'common/utils'
import { size } from 'frontend/helpers'
import { BuildItem } from 'common/types/gog'
import { useEffect, useState, type ReactNode } from 'react'
import { Modal, ModalContent, ModalFooter } from 'frontend/components/UI/Modal'
import Button from 'frontend/components/UI/Button'
import { SteamInstallLibrary } from 'common/types/steam'

export function AnticheatDisabledMessage() {
  const { i18n } = useTranslation('gamepage')

  return (
    <Trans
      i18nKey="install.anticheat-warning.disabled_installation"
      ns="gamepage"
      i18n={i18n}
      shouldUnescape
    >
      This game uses anticheat software that is not compatible with your
      operating system or the support was not enabled by the game developers.
      This means that the multiplayer features will not work, and there is
      nothing you (or the Zero team) can do about it.
      <br />
      <br />
      To install this game and try it anyway, go to Settings, Advanced, and
      check the option to allow the installation of games with broken or denied
      anticheat.
      <br />
      <br />
      Note that there is no solution for this and you will risk getting banned
      in the game.
    </Trans>
  )
}

interface BuildSelectorProps {
  gameBuilds: BuildItem[]
  selectedBuild?: string
  setSelectedBuild: (build?: string) => void
}

export function BuildSelector({
  gameBuilds,
  selectedBuild,
  setSelectedBuild
}: BuildSelectorProps) {
  const { t, i18n } = useTranslation('gamepage')

  const formatDate = (date: string) =>
    new Date(date).toLocaleDateString(toIntlLocale(i18n.language))

  return (
    <>
      <label htmlFor="buildsSelectorToggle">
        <ToggleSwitch
          title={t('game.builds.toggle')}
          htmlId="buildsSelectorToggle"
          value={!!selectedBuild}
          handleChange={() =>
            setSelectedBuild(
              selectedBuild ? undefined : gameBuilds[0]?.build_id
            )
          }
        />
      </label>

      {!!selectedBuild && !!gameBuilds.length && (
        <SelectField
          label={t('game.builds.buildsSelector')}
          htmlId="buildsSelectorField"
          value={selectedBuild}
          disabled={gameBuilds.length <= 1}
          onChange={setSelectedBuild}
          options={gameBuilds.map((build) => [
            build.build_id,
            `${t('game.builds.version')} ${build.version_name} - ${formatDate(build.date_published)}`
          ])}
        />
      )}
    </>
  )
}

interface BranchSelectorProps {
  appName: string
  branches: Array<string | null>
  branch?: string
  savedBranchPassword: string
  setBranch: (branch?: string) => void
  onPasswordChange: (password: string) => void
}

const UPDATE_PASSWORD = 'update-password'

export function BranchSelector({
  appName,
  branches,
  branch,
  savedBranchPassword,
  setBranch,
  onPasswordChange
}: BranchSelectorProps) {
  const { t } = useTranslation('gamepage')
  const { t: tr } = useTranslation()

  const [showBranchPasswordInput, setShowBranchPasswordInput] = useState(false)
  const [branchPassword, setBranchPassword] = useState(savedBranchPassword)

  useEffect(() => {
    setBranchPassword(savedBranchPassword)
  }, [savedBranchPassword])

  return (
    <div>
      {showBranchPasswordInput && (
        <Modal size="sm" onClose={() => setShowBranchPasswordInput(false)}>
          <ModalContent className="ModifyInstall__branchPassword">
            <TextInputField
              htmlId="private-branch-password-input"
              value={branchPassword}
              type="password"
              onChange={setBranchPassword}
              placeholder={t('game.branch.password')}
            />
          </ModalContent>
          <ModalFooter>
            <Button
              onClick={() => {
                setShowBranchPasswordInput(false)
                window.api
                  .setPrivateBranchPassword(appName, branchPassword)
                  .finally(() => onPasswordChange(branchPassword))
              }}
            >
              {tr('box.ok')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setShowBranchPasswordInput(false)
                setBranchPassword(savedBranchPassword)
              }}
            >
              {tr('button.cancel')}
            </Button>
          </ModalFooter>
        </Modal>
      )}

      <SelectField
        label={t('game.branch.select')}
        htmlId="modify-branches"
        value={branch}
        onChange={(value) => {
          if (value === UPDATE_PASSWORD) setShowBranchPasswordInput(true)
          else setBranch(value)
        }}
        options={[
          ...branches.map(
            (name) =>
              [name ?? undefined, name || t('game.branch.disabled')] as const
          ),
          [UPDATE_PASSWORD, t('game.branch.setPrivateBranchPassword')]
        ]}
      />
    </div>
  )
}

interface GameLanguageSelectorProps {
  installLanguages: string[]
  installLanguage: string
  setInstallLanguage: (value: string) => void
  // Display locale per value
  languageLocales?: Record<string, string>
}

export function GameLanguageSelector({
  installLanguages,
  installLanguage,
  setInstallLanguage,
  languageLocales
}: GameLanguageSelectorProps) {
  const { t, i18n } = useTranslation('gamepage')
  const getLanguageName = (language: string) => {
    try {
      const locale = (languageLocales?.[language] ?? language).replace('_', '-')
      return new Intl.DisplayNames([locale, ...i18n.languages, 'en'], {
        type: 'language',
        style: 'long'
      }).of(locale)
    } catch {
      return language
    }
  }

  return (
    <SelectField
      label={`${t('game.language')}:`}
      htmlId="languagePick"
      value={installLanguage}
      disabled={installLanguages.length === 1}
      onChange={setInstallLanguage}
      options={installLanguages.map((id) => [id, getLanguageName(id)])}
    />
  )
}

interface SteamLibrarySelectorProps {
  libraries: SteamInstallLibrary[]
  selectedPath: string
  onChange: (path: string) => void
  /** Overrides the default "Install Path" label. */
  label?: string
  /** Replaces the default no-library message. */
  emptyMessage?: string
  /** Actions shown under the no-library message. */
  emptyActions?: ReactNode
}

/**
 * Drive/library picker for installing a Steam game. Steam installs into a
 * library folder (one per drive), so instead of a free-form folder browser we
 * let the user choose one of the library folders Aurelia reports, annotated
 * with each drive's free space.
 */
export function SteamLibrarySelector({
  libraries,
  selectedPath,
  onChange,
  label: customLabel,
  emptyMessage,
  emptyActions
}: SteamLibrarySelectorProps) {
  const { t } = useTranslation('gamepage')
  const label = customLabel ?? t('install.steam-path')

  const describe = ({ path, free_bytes, source }: SteamInstallLibrary) =>
    [
      path,
      free_bytes !== null && `(${size(free_bytes)} ${t('install.free')})`,
      source === 'windows' && `(${t('install.steam-windows-library')})`
    ]
      .filter(Boolean)
      .join(' ')

  if (!libraries.length) {
    return (
      <div className="InstallModal__steamLibraryNotice">
        <span>{emptyMessage ?? t('install.steam-no-libraries')}</span>
        {emptyActions && (
          <div className="InstallModal__steamLibraryActions">
            {emptyActions}
          </div>
        )}
      </div>
    )
  }

  if (libraries.length === 1) {
    return (
      <div className="InstallModal__steamLibraryNotice">
        <span>{t('install.steam-single-library')}</span>
        <span className="smallInputInfo">{describe(libraries[0])}</span>
      </div>
    )
  }

  // The path isn't one of the libraries at first
  const value = libraries.some((lib) => lib.path === selectedPath)
    ? selectedPath
    : libraries[0].path

  return (
    <SelectField
      label={label}
      htmlId="steamLibrarySelector"
      value={value}
      onChange={onChange}
      options={libraries.map((lib) => [lib.path, describe(lib)])}
    />
  )
}
