import { CircleX, GripHorizontal } from 'lucide-react'
import { GameInfo, InstallInfo } from 'common/types'
import {
  InfoBox,
  ToggleSwitch,
  UpdateComponent,
  TabPanel,
  Tabs
} from 'frontend/components/UI'
import { getInstallInfo, getPreferredInstallLanguage } from 'frontend/helpers'
import {
  BuildSelector,
  GameLanguageSelector,
  BranchSelector
} from 'frontend/screens/Library/components/InstallModal/DownloadDialog/options'
import { DLCDownloadListing } from 'frontend/screens/Library/components/InstallModal/DownloadDialog/DLCDownloadListing'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ModalContent, ModalFooter } from 'frontend/components/UI/Modal'
import Button from 'frontend/components/UI/Button'

interface GOGModifyInstallModal {
  gameInfo: GameInfo
  onClose: () => void
}

export default function GOGModifyInstallModal({
  gameInfo,
  onClose
}: GOGModifyInstallModal) {
  const { t, i18n } = useTranslation('gamepage')
  const { t: tr } = useTranslation()
  const isLinux = gameInfo.install.platform === 'linux'
  const [gameInstallInfo, setGameInstallInfo] = useState<InstallInfo | null>()

  const [installLanguage, setInstallLanguage] = useState<string>(
    gameInfo.install.language ?? 'en-US'
  )

  const [branch, setBranch] = useState<string | undefined>(
    gameInfo.install.branch
  )
  const [savedBranchPassword, setSavedBranchPassword] = useState<string>('')

  // undefined means latest from current branch
  const [selectedBuild, setSelectedBuild] = useState<string | undefined>(
    gameInfo.install.pinnedVersion ? gameInfo.install.buildId : undefined
  )

  const [installedDlcs, setInstalledDlcs] = useState<string[]>([])

  const [detectedMods, setDetectedMods] = useState<string[]>([])
  const [draggedMod, setDraggedMod] = useState<string>()
  const moveMod = (mod: string, index: number) =>
    setDetectedMods((mods) => {
      if (index < 0 || index >= mods.length) return mods
      const others = mods.filter((name) => name !== mod)
      return [...others.slice(0, index), mod, ...others.slice(index)]
    })
  const [enabledModsList, setEnabledModsList] = useState<string[]>(
    gameInfo.install.cyberpunk?.modsToLoad || []
  )
  const [modsEnabled, setModsEnabled] = useState<boolean>(
    gameInfo.install.cyberpunk?.modsEnabled || false
  )

  const redModInstalled = gameInfo.install.installedDLCs?.includes('1597316373')

  const [currentTab, setCurrentTab] = useState('updates')

  const handleConfirm = () => {
    const gameBuild = selectedBuild || builds[0]?.build_id
    const versionPinned = !!selectedBuild
    const buildModified = !!gameBuild && gameBuild !== gameInfo.install.buildId
    const languageModified = installLanguage !== gameInfo.install.language
    const branchModified = branch !== gameInfo.install.branch

    const dlcModified =
      [...installedDlcs].sort().join() !==
      [...(gameInfo.install.installedDLCs || [])].sort().join()

    if (redModInstalled) {
      window.api.setCyberpunModConfig({
        enabled: modsEnabled,
        // What was chosen before stays when the mods could not be read
        modsToLoad: detectedMods.length
          ? detectedMods.filter((mod) => enabledModsList.includes(mod))
          : enabledModsList
      })
    }

    const gameModified =
      (!isLinux && (buildModified || branchModified)) ||
      languageModified ||
      dlcModified

    if (gameModified) {
      // Create update
      window.api.updateGame({
        gameInfo,
        appName: gameInfo.app_name,
        runner: gameInfo.runner,
        installDlcs: installedDlcs,
        installLanguage: installLanguage,
        // Without a branch the current one is kept
        branch: branch ?? 'null',
        build: selectedBuild
      })
    }

    // Update version pin
    window.api.changeGameVersionPinnedStatus(
      gameInfo.app_name,
      gameInfo.runner,
      versionPinned
    )

    onClose()
  }

  useEffect(() => {
    void window.api
      .getPrivateBranchPassword(gameInfo.app_name)
      .then(setSavedBranchPassword)
  }, [])

  useEffect(() => {
    let isCurrent = true
    const load = async () => {
      const info = await getInstallInfo(
        gameInfo.app_name,
        'gog',
        gameInfo.install.platform || 'windows',
        undefined,
        branch
      ).catch(() => null)
      if (!isCurrent) return
      if (!info) {
        // What is known from another branch stays
        setGameInstallInfo((current) => current ?? null)
        return
      }
      const { languages } = info.manifest
      setGameInstallInfo(info)
      setInstalledDlcs(gameInfo.install.installedDLCs || [])
      if (languages && !languages.includes(installLanguage)) {
        setInstallLanguage(
          getPreferredInstallLanguage(languages, i18n.languages)
        )
      }
    }
    void load()
    return () => {
      isCurrent = false
    }
  }, [branch, savedBranchPassword])

  const manifest = gameInstallInfo?.manifest
  const installLanguages = [...(manifest?.languages ?? [])].sort()
  const branches = gameInstallInfo?.game.branches ?? []
  const builds = useMemo(
    () =>
      (manifest?.builds ?? [])
        .filter((build) => build.branch === (branch || null))
        .sort(
          (a, b) => Date.parse(b.date_published) - Date.parse(a.date_published)
        ),
    [manifest, branch]
  )

  // A kept version has to be one of the chosen channel
  useEffect(() => {
    if (!builds.length) return
    const { buildId } = gameInfo.install
    setSelectedBuild(
      (current) =>
        current &&
        (builds.some((build) => build.build_id === buildId)
          ? buildId
          : builds[0].build_id)
    )
  }, [builds, gameInfo.install])

  useEffect(() => {
    if (!redModInstalled) return
    void window.api.getAvailableCyberpunkMods().then((mods) => {
      const ordered = enabledModsList.filter((mod) => mods.includes(mod))
      const detected = [...new Set([...ordered, ...mods])]
      setDetectedMods(detected)
      if (!enabledModsList.length) setEnabledModsList(detected)
    })
  }, [redModInstalled])

  const DLCList = gameInstallInfo?.game.owned_dlc || []

  return gameInstallInfo ? (
    <>
      <ModalContent>
        <Tabs
          value={currentTab}
          onChange={setCurrentTab}
          aria-label="settings tabs"
          items={[
            {
              value: 'updates',
              label: t('modifyInstall.versionCollapsable')
            },
            { value: 'dlc', label: t('modifyInstall.dlcsCollapsible') },
            ...(redModInstalled
              ? [
                  {
                    value: 'redmod',
                    label: t('modifyInstall.redMod.collapsible')
                  }
                ]
              : [])
          ]}
        />
        <TabPanel value={currentTab} index={'updates'}>
          {!!branches.length && (
            <div className="ModifyInstall__branch">
              <BranchSelector
                appName={gameInfo.app_name}
                branches={branches}
                branch={branch}
                setBranch={setBranch}
                savedBranchPassword={savedBranchPassword}
                onPasswordChange={setSavedBranchPassword}
              />
            </div>
          )}

          <div className="ModifyInstall__languages">
            <GameLanguageSelector
              installLanguages={installLanguages}
              setInstallLanguage={setInstallLanguage}
              installLanguage={installLanguage}
            />
          </div>

          {!!builds.length && (
            <div className="ModifyInstall__version">
              <BuildSelector
                gameBuilds={builds}
                selectedBuild={selectedBuild}
                setSelectedBuild={setSelectedBuild}
              />
            </div>
          )}
        </TabPanel>
        <TabPanel value={currentTab} index={'dlc'}>
          <div className="ModifyInstall__gogDlcs">
            {DLCList.length > 0 ? (
              <DLCDownloadListing
                DLCList={DLCList}
                dlcsToInstall={installedDlcs}
                setDlcsToInstall={setInstalledDlcs}
              />
            ) : (
              <div className="emptyState">
                <CircleX />
                <p>{t('modifyInstall.nodlcs')}</p>
              </div>
            )}
          </div>
        </TabPanel>

        {/* REDMod compatibility */}
        <TabPanel value={currentTab} index={'redmod'}>
          <div className="ModifyInstall__redMod">
            <label htmlFor="REDenableMods">
              <ToggleSwitch
                htmlId="REDenableMods"
                value={modsEnabled}
                handleChange={() => setModsEnabled(!modsEnabled)}
                title={t('modifyInstall.redMod.enable')}
              />
            </label>

            <div className="modsHelpWrapper">
              <InfoBox text={tr('infobox.help')}>
                <p>{t('modifyInstall.redMod.help.detected')}</p>
                <p>{t('modifyInstall.redMod.help.order')}</p>
                <p>{t('modifyInstall.redMod.help.one')}</p>
                <p>{t('modifyInstall.redMod.help.enable')}</p>
              </InfoBox>
            </div>

            <div className="mods">
              {detectedMods.map((mod, index) => (
                <div
                  key={`mod-${mod}`}
                  className="modDraggable"
                  draggable
                  onDragStart={(event) => {
                    // #app cancels every drag that reaches it
                    event.stopPropagation()
                    setDraggedMod(mod)
                  }}
                  onDragEnd={() => setDraggedMod(undefined)}
                  onDragOver={(event) => {
                    event.preventDefault()
                    if (draggedMod && draggedMod !== mod) {
                      moveMod(draggedMod, index)
                    }
                  }}
                >
                  <label htmlFor={`mod-${mod}`}>
                    <ToggleSwitch
                      htmlId={`mod-${mod}`}
                      title={mod}
                      value={enabledModsList.includes(mod)}
                      handleChange={() =>
                        setEnabledModsList((enabled) => {
                          const others = enabled.filter((name) => name !== mod)
                          if (others.length === enabled.length) {
                            return [...enabled, mod]
                          }
                          // At least one has to stay
                          return others.length ? others : enabled
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="svg-button"
                    aria-label={t('modifyInstall.redMod.move', { mod })}
                    onKeyDown={({ key }) => {
                      if (key === 'ArrowUp') moveMod(mod, index - 1)
                      if (key === 'ArrowDown') moveMod(mod, index + 1)
                    }}
                  >
                    <GripHorizontal width={40} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </TabPanel>
      </ModalContent>
      <ModalFooter>
        <Button onClick={handleConfirm}>{tr('box.apply')}</Button>
      </ModalFooter>
    </>
  ) : (
    <ModalContent>
      {gameInstallInfo === null ? (
        <div className="emptyState">
          <CircleX />
          <p>{tr('error.install-info.title')}</p>
        </div>
      ) : (
        <UpdateComponent />
      )}
    </ModalContent>
  )
}
