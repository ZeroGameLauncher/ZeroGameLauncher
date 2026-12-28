import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Gauge } from 'lucide-react'
import { Icon, SelectField, Tooltip } from 'frontend/components/UI'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'
import { PRESETS_KBIT, equivalentText, rateText } from './format'

export default function DownloadLimit() {
  const { t } = useTranslation()
  const units = useDisplayUnits((state) => state.units)
  const [limit, setLimit] = useState<number>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    window.api
      .getSteamDownloadLimit()
      .then((kbit) => {
        if (active) setLimit(kbit)
      })
      .catch((error) => window.api.logError(`${error}`))
    return () => {
      active = false
    }
  }, [])

  const handleChange = async (next: number | undefined) => {
    if (next === undefined) return
    const previous = limit
    setLimit(next)
    setSaving(true)
    try {
      setLimit(await window.api.setSteamDownloadLimit(next))
    } catch (error) {
      window.api.logError(`Failed to set Steam download limit: ${error}`)
      setLimit(previous)
    } finally {
      setSaving(false)
    }
  }

  const presets = [...PRESETS_KBIT]
  // keep custom CLI values selectable
  if (limit && !presets.includes(limit)) {
    presets.push(limit)
    presets.sort((a, b) => a - b)
  }

  const label = t('download-manager.limit.label')
  // Keep the Latin rate inside its own bidi run when the prefix is translated.
  const isolate = (value: string) => `\u2066${value}\u2069`
  const unlimitedLabel = t('download-manager.limit.unlimited')
  const limitText = (kbit: number) =>
    t('download-manager.limit.short', { value: isolate(rateText(kbit)) })

  const tooltip = limit
    ? t('download-manager.limit.tooltip', {
        limit: isolate(rateText(limit)),
        speed: isolate(equivalentText(limit, units))
      })
    : label

  return (
    <Tooltip content={tooltip}>
      <div className="DownloadLimit">
        <SelectField
          htmlId="steam_download_limit"
          value={limit}
          onChange={(next) => void handleChange(next)}
          disabled={limit === undefined || saving}
          ariaLabel={label}
          extraClass="DownloadLimit__select"
          startIcon={<Icon glyph={Gauge} size="sm" />}
          options={[
            [0, unlimitedLabel],
            ...presets.map((kbit) => [kbit, limitText(kbit)] as const)
          ]}
        />
      </div>
    </Tooltip>
  )
}
