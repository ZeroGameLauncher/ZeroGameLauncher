import type { RemappableGamepadAction, ValidGamepadAction } from 'common/types'

export type ButtonMapping = Partial<
  Record<RemappableGamepadAction, number | null>
>

// Xbox: A B X Y, PS: cross circle square triangle
export const DEFAULT_GAMEPAD_BUTTONS = {
  mainAction: 0,
  back: 1,
  rightClick: 2,
  altAction: 3,
  prevPage: 4,
  nextPage: 5,
  prevTab: 6,
  nextTab: 7,
  enter: 10,
  guide: 16
} satisfies Record<RemappableGamepadAction, number>

/** `null` means the action is disabled */
export const getMappedButtonFrom = (
  mapping: ButtonMapping,
  action: RemappableGamepadAction
) => {
  const override = mapping[action]
  return override === undefined ? DEFAULT_GAMEPAD_BUTTONS[action] : override
}

interface Layout {
  /** Button number of each action, `mapped` ones can be changed by the user */
  buttons: Partial<Record<ValidGamepadAction, number>>
  mapped?: boolean
  /** Numbers of the X and Y axes */
  rightStick?: [number, number]
  padAxes?: [number, number]
  /** One axis which has a different value for each pad direction */
  padAxis?: number
}

const fixedButtons = {
  sort: 11,
  padUp: 12,
  padDown: 13,
  padLeft: 14,
  padRight: 15
}

const layouts = {
  standard: {
    buttons: { ...fixedButtons, ...DEFAULT_GAMEPAD_BUTTONS },
    mapped: true,
    rightStick: [2, 3]
  },
  nintendo: {
    buttons: {
      ...fixedButtons,
      back: 0,
      mainAction: 1,
      altAction: 2,
      rightClick: 3,
      prevTab: 6,
      nextTab: 7,
      enter: 10,
      guide: 16
    },
    mapped: true,
    rightStick: [2, 3]
  },
  gamecube: {
    buttons: {
      mainAction: 0,
      rightClick: 1,
      altAction: 2,
      back: 3,
      padUp: 8,
      padDown: 9,
      padLeft: 10,
      padRight: 11
    },
    rightStick: [3, 4]
  },
  'ps3-clone': {
    buttons: { altAction: 0, back: 1, mainAction: 2, rightClick: 3 },
    rightStick: [2, 3],
    padAxes: [4, 5]
  },
  'n64-clone': {
    buttons: { altAction: 2, mainAction: 6, rightClick: 7, back: 8 },
    padAxis: 9
  },
  genius: {
    buttons: { mainAction: 0, back: 1, rightClick: 2, altAction: 3 },
    rightStick: [2, 3],
    padAxes: [4, 5]
  }
} satisfies Record<string, Layout>

export type GamepadLayout = keyof typeof layouts

export const detectGamepadLayout = (id: string): GamepadLayout => {
  if (/gamecube|0337/i.test(id)) return 'gamecube'
  if (/2563.*0523/i.test(id)) return 'ps3-clone'
  if (/0079.*0006/i.test(id)) return 'n64-clone'
  if (/0583.*a009/i.test(id)) return 'genius'
  // Joy-Con and Switch Pro: the face buttons are named the other way around
  if (/057e.*(2006|2007|2009)/i.test(id)) return 'nintendo'
  return 'standard'
}

/** Reports for every action of a controller whether it is pressed */
export function readGamepad(
  layoutName: GamepadLayout,
  buttons: readonly GamepadButton[],
  axes: readonly number[],
  report: (action: ValidGamepadAction, pressed: boolean) => void,
  mapping: ButtonMapping = {}
) {
  const layout: Layout = layouts[layoutName]

  for (const [name, fallback] of Object.entries(layout.buttons)) {
    const action = name as RemappableGamepadAction
    const override = layout.mapped ? mapping[action] : undefined
    const button = override === null ? undefined : buttons[override ?? fallback]
    // Triggers report how far they are pulled
    const isTrigger = action === 'prevTab' || action === 'nextTab'
    report(
      action,
      !!button && (button.pressed || (isTrigger && button.value > 0.5))
    )
  }

  const stick = (name: 'leftStick' | 'rightStick', x: number, y: number) => {
    report(`${name}Left`, axes[x] < -0.5)
    report(`${name}Right`, axes[x] > 0.5)
    report(`${name}Up`, axes[y] < -0.5)
    report(`${name}Down`, axes[y] > 0.5)
  }
  stick('leftStick', 0, 1)
  if (layout.rightStick) stick('rightStick', ...layout.rightStick)

  if (layout.padAxes) {
    const [x, y] = layout.padAxes
    report('padUp', axes[y] === -1)
    report('padDown', axes[y] === 1)
    report('padLeft', axes[x] === -1)
    report('padRight', axes[x] === 1)
  }
  if (layout.padAxis !== undefined) {
    const value = Math.round(axes[layout.padAxis] * 10)
    report('padUp', value === -10)
    report('padDown', value === 1)
    report('padLeft', value === 7)
    report('padRight', value === -4)
  }
}
