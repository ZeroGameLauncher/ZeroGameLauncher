import { SliderField } from 'frontend/components/UI/fields'
import type { SelectOption } from 'frontend/components/UI/fields'
import { updateGamepadActions } from 'frontend/helpers/gamepad'
import { useSetting } from 'frontend/hooks'
import { useTranslation } from 'react-i18next'
import { Button, SelectField, SettingRow } from 'frontend/components/UI'
import {
  DEFAULT_GAMEPAD_BUTTONS,
  detectGamepadLayout,
  type GamepadLayout
} from 'frontend/helpers/gamepadLayouts'
import { type RemappableGamepadAction } from 'common/types'
import { Fragment, useEffect, useState } from 'react'

export const GamepadDeadzone = () => {
  const { t } = useTranslation()
  const [deadzone, setDeadzone] = useSetting('gamepadDeadzone', 0.15)

  return (
    <SliderField
      htmlId="gamepadDeadzone"
      value={deadzone}
      step={0.05}
      min={0}
      max={0.35}
      onChange={(value) => {
        setDeadzone(value)
        updateGamepadActions()
      }}
      label={t('setting.gamepad-deadzone')}
      marks={[
        { value: 0, label: '0' },
        { value: 0.35, label: '0.35' }
      ]}
    />
  )
}

export const GamePadDelayRepeat = () => {
  const { t } = useTranslation()
  const [activationDelay, setActivationDelay] = useSetting(
    'gamepadInitialRepeatDelay',
    250
  )
  const [repeatDelay, setRepeatDelay] = useSetting('gamepadRepeatDelay', 50)

  return (
    <div
      tabIndex={-1}
      style={{ display: 'flex', flexDirection: 'column', flexGrow: 1 }}
    >
      <SliderField
        htmlId="gamePadDelayRepeat"
        value={activationDelay}
        step={10}
        min={50}
        max={500}
        onChange={(value) => {
          setActivationDelay(value)
          updateGamepadActions()
        }}
        label={t('setting.gamepad-initial-repeat-delay')}
        marks={[
          { value: 50, label: '50 ms' },
          { value: 500, label: '500 ms' }
        ]}
      />

      <SliderField
        htmlId="gamePadRepeatRate"
        value={repeatDelay}
        step={5}
        min={5}
        max={150}
        onChange={(value) => {
          setRepeatDelay(value)
          updateGamepadActions()
        }}
        label={t('setting.gamepad-repeat-frequency')}
        marks={[
          { value: 5, label: '5 ms' },
          { value: 150, label: '150 ms' }
        ]}
      />
    </div>
  )
}

const ACTIONS: RemappableGamepadAction[] = [
  'mainAction',
  'back',
  'altAction',
  'rightClick',
  'prevPage',
  'nextPage',
  'prevTab',
  'nextTab',
  'enter',
  'guide'
]

const BUTTONS: SelectOption<number | null>[] = [
  [0, 'A / Cross'],
  [1, 'B / Circle'],
  [2, 'X / Square'],
  [3, 'Y / Triangle'],
  [4, 'L1 / LB'],
  [5, 'R1 / RB'],
  [6, 'L2 / LT'],
  [7, 'R2 / RT'],
  [8, 'View / Share'],
  [9, 'Menu / Options'],
  [10, 'L3'],
  [11, 'R3'],
  [16, 'Guide / PS']
]

export const GamepadButtonMapping = () => {
  const { t } = useTranslation()
  const [mapping, setMapping] = useSetting('gamepadButtonMapping', {})

  const labels: Record<RemappableGamepadAction, string> = {
    mainAction: t('settings.gamepad.button.main'),
    back: t('settings.gamepad.button.back'),
    altAction: t('settings.gamepad.button.alt'),
    rightClick: t('settings.gamepad.button.context'),
    prevPage: t('settings.gamepad.button.prevPage'),
    nextPage: t('settings.gamepad.button.nextPage'),
    prevTab: t('settings.gamepad.button.prevTab'),
    nextTab: t('settings.gamepad.button.nextTab'),
    enter: t('settings.gamepad.button.enter'),
    guide: t('settings.gamepad.button.guide')
  }

  const resolve = (action: RemappableGamepadAction) =>
    mapping[action] === undefined
      ? DEFAULT_GAMEPAD_BUTTONS[action]
      : mapping[action]

  const update = (action: RemappableGamepadAction, button: number | null) => {
    const next: Partial<Record<RemappableGamepadAction, number | null>> = {
      ...mapping,
      [action]: button
    }

    if (button !== null) {
      // a physical button can only drive one action, so free it from the
      // action that was using it
      for (const other of ACTIONS) {
        if (other !== action && resolve(other) === button) {
          next[other] = null
        }
      }
    }

    setMapping(next)
    updateGamepadActions()
  }

  const reset = () => {
    setMapping({})
    updateGamepadActions()
  }

  return (
    <div className="gamepadButtonMapping">
      {ACTIONS.map((action) => (
        <SelectField
          key={action}
          htmlId={`gamepad-binding-${action}`}
          label={labels[action]}
          value={resolve(action)}
          onChange={(button) => update(action, button)}
          options={[...BUTTONS, [null, t('settings.gamepad.button.unbound')]]}
        />
      ))}
      <Button variant="ghost" size="sm" onClick={reset}>
        {t('settings.gamepad.button.reset')}
      </Button>
    </div>
  )
}

const readControllers = () =>
  Array.from(navigator.getGamepads()).filter((pad): pad is Gamepad => !!pad)

// Chromium reports "... Vendor: 054c Product: 0ce6 ..." on Windows/Linux and
// "054c-0ce6-name" on macOS
const VENDOR_PRODUCT =
  /(?:Vendor:\s*|^)([0-9a-f]{4})(?:\s*Product:\s*|-)([0-9a-f]{4})/i

const parseVendorProduct = (id: string) => {
  const [, vendor = '', product = ''] = VENDOR_PRODUCT.exec(id) ?? []
  return { vendor: vendor.toLowerCase(), product: product.toLowerCase() }
}

const LAYOUT_LABELS: Record<GamepadLayout, string> = {
  standard: 'Standard (Xbox / PlayStation)',
  nintendo: 'Nintendo',
  gamecube: 'GameCube',
  'ps3-clone': 'PS3 clone',
  'n64-clone': 'N64 clone',
  genius: 'Genius'
}

export const DetectedControllers = () => {
  const { t } = useTranslation()
  const [controllers, setControllers] = useState(readControllers)

  useEffect(() => {
    const refresh = () => setControllers(readControllers())
    window.addEventListener('gamepadconnected', refresh)
    window.addEventListener('gamepaddisconnected', refresh)

    // Chromium keeps every slot as `null` until the pad is used for the first
    // time in this document, and it does not always fire `gamepadconnected`,
    // so poll while the card is open.
    const interval = window.setInterval(refresh, 1000)
    refresh()

    return () => {
      window.removeEventListener('gamepadconnected', refresh)
      window.removeEventListener('gamepaddisconnected', refresh)
      window.clearInterval(interval)
    }
  }, [])

  if (!controllers.length) {
    return (
      <p className="detectedControllers__empty">
        {t('settings.gamepad.detected.empty')}
      </p>
    )
  }

  const copyDetails = () => {
    const controllerLines = controllers.map((pad) => {
      const { vendor, product } = parseVendorProduct(pad.id)
      return [
        `id: ${pad.id}`,
        `index: ${pad.index}`,
        `mapping: ${pad.mapping || 'none'}`,
        `vendor: ${vendor || 'unknown'}`,
        `product: ${product || 'unknown'}`,
        `layout: ${detectGamepadLayout(pad.id)}`
      ].join('\n')
    })

    void window.api.clipboardWriteText(controllerLines.join('\n\n'))
  }

  const controllerRows = controllers.map((pad) => {
    const { vendor, product } = parseVendorProduct(pad.id)
    const rows = {
      device: pad.id.split(' (')[0] || pad.id,
      vendor: vendor ? `${vendor} / ${product}` : '-',
      mapping: pad.mapping || t('settings.gamepad.detected.custom'),
      layout: LAYOUT_LABELS[detectGamepadLayout(pad.id)],
      index: pad.index
    }
    const labels = {
      device: t('settings.gamepad.detected.device'),
      vendor: t('settings.gamepad.detected.vendor'),
      mapping: t('settings.gamepad.detected.mapping'),
      layout: t('settings.gamepad.detected.layout'),
      index: t('settings.gamepad.detected.index')
    }

    return (
      <Fragment key={pad.index}>
        {(Object.keys(rows) as (keyof typeof rows)[]).map((name) => (
          <SettingRow key={name} label={labels[name]}>
            <span>{rows[name]}</span>
          </SettingRow>
        ))}
        <SettingRow label={t('settings.gamepad.detected.id')} layout="stacked">
          <code className="detectedControllers__id">{pad.id}</code>
        </SettingRow>
      </Fragment>
    )
  })

  return (
    <>
      {controllerRows}
      <div className="detectedControllers__actions">
        <Button variant="ghost" size="sm" onClick={copyDetails}>
          {t('settings.gamepad.detected.copy')}
        </Button>
      </div>
    </>
  )
}
