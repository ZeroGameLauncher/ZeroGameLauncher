import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Folder } from 'lucide-react'
import { Icon, SelectField } from 'frontend/components/UI'
import { TextInputWithIconField } from 'frontend/components/UI/fields'

import type { StoreApp } from 'common/types'

const NATIVE_FILES: Partial<Record<NodeJS.Platform, string[]>> = {
  win32: ['lnk'],
  darwin: ['app', 'sh']
}

export const GAME_FILTERS = [
  {
    name: 'Programs, scripts and shortcuts',
    extensions: ['exe', 'bat', 'cmd', 'url', 'msi'].concat(
      NATIVE_FILES[window.platform] ?? ['sh', 'AppImage', 'x86_64', 'x86']
    )
  },
  { name: 'All', extensions: ['*'] }
]

interface StoreAppFieldProps {
  value: string
  onPick: (app?: StoreApp) => void
}

export function StoreAppField({ value, onPick }: StoreAppFieldProps) {
  const { t } = useTranslation('gamepage')
  const [apps, setApps] = useState<StoreApp[]>([])

  useEffect(() => {
    window.api
      .getStoreApps()
      .then(setApps)
      .catch((error) => window.api.logError(`${error}`))
  }, [])

  if (!apps.length) return null

  return (
    <SelectField
      htmlId="sideload-store-app"
      label={t('sideload.info.store-app')}
      value={apps.some(({ id }) => id === value) ? value : ''}
      onChange={(picked) => onPick(apps.find(({ id }) => id === picked))}
      options={[
        ['', t('sideload.placeholder.store-app')],
        ...apps.map(({ id, name }) => [id, name] as const)
      ]}
    />
  )
}

interface Props {
  target: string
  setTarget: (target: string) => void
  /** Called with a title that fits what was picked */
  suggestTitle: (title: string) => void
}

/** What a game is started with: a file, a link or a Microsoft Store app */
export default function WindowsTarget({
  target,
  setTarget,
  suggestTitle
}: Props) {
  const { t } = useTranslation('gamepage')

  const pickFile = async () => {
    const path = await window.api.openDialog({
      buttonLabel: t('box.select.button'),
      properties: ['openFile'],
      title: t('box.sideload.exe'),
      filters: GAME_FILTERS
    })
    if (!path) return
    setTarget(path)
    suggestTitle(path.replace(/^.*[\\/]/, '').replace(/\.\w+$/, ''))
  }

  return (
    <>
      <TextInputWithIconField
        htmlId="sideload-target"
        label={t('sideload.info.target')}
        placeholder={t('sideload.placeholder.target')}
        value={target}
        onChange={setTarget}
        icon={<Icon glyph={Folder} size="md" />}
        onIconClick={() => void pickFile()}
      />
      <StoreAppField
        value={target}
        onPick={(app) => {
          setTarget(app?.id ?? '')
          if (app) suggestTitle(app.name)
        }}
      />
    </>
  )
}
