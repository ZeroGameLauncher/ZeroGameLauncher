import { InfoTooltip, SvgButton } from './basics'
import { Menu } from './Menu'
import React, {
  CSSProperties,
  InputHTMLAttributes,
  KeyboardEvent,
  OptionHTMLAttributes,
  ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
  FocusEvent,
  ChangeEventHandler
} from 'react'
import ContextProvider from 'frontend/state/ContextProvider'
import classNames from 'classnames'
import { SettingRow } from './layout'

export function Checkbox({
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type="checkbox"
      className={classNames('Checkbox', className)}
      {...rest}
    />
  )
}

export function FilterOptionList({ children }: { children: ReactNode }) {
  return <ul className="FilterOptionList">{children}</ul>
}

interface FilterOptionProps {
  label: string
  checked: boolean
  onChange: () => void
  onOnly?: () => void
  onlyLabel?: string
}

export function FilterOption({
  label,
  checked,
  onChange,
  onOnly,
  onlyLabel
}: FilterOptionProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLLabelElement>) => {
    const isNativeToggle =
      event.key === ' ' && (event.target as HTMLElement).tagName === 'INPUT'
    if ((event.key === 'Enter' || event.key === ' ') && !isNativeToggle) {
      event.preventDefault()
      onChange()
    }
  }

  return (
    <li className="FilterOption">
      <label className="FilterOption__label" onKeyDown={handleKeyDown}>
        <Checkbox checked={checked} onChange={onChange} />
        <span className="FilterOption__name">{label}</span>
      </label>
      {onOnly && onlyLabel && (
        <button
          type="button"
          className="FilterOption__only"
          aria-label={`${onlyLabel}: ${label}`}
          onClick={onOnly}
        >
          {onlyLabel}
        </button>
      )}
    </li>
  )
}

type SelectValue = string | number | boolean | null | undefined

export type SelectOption<V extends SelectValue> = readonly [
  value: V,
  label: ReactNode,
  attributes?: OptionHTMLAttributes<HTMLOptionElement>
]

interface SelectFieldProps<V extends SelectValue> {
  htmlId: string
  value: V
  onChange: (value: V) => void
  options: readonly SelectOption<V>[]
  afterSelect?: ReactNode
  ariaLabel?: string
  label?: string
  description?: ReactNode
  info?: ReactNode
  disabled?: boolean
  extraClass?: string
  /** Icon shown inside, before value. */
  startIcon?: ReactNode
}

export function SelectField<V extends SelectValue>({
  htmlId,
  value,
  onChange,
  label,
  description,
  info,
  disabled = false,
  extraClass = '',
  afterSelect,
  startIcon,
  ariaLabel,
  options
}: SelectFieldProps<V>) {
  const { isRTL } = useContext(ContextProvider)
  // Elements only have texts as values
  const find = (text: string) => options.find(([id]) => String(id) === text)

  return (
    <div
      className={classNames(`selectFieldWrapper Field ${extraClass}`, {
        isRTL,
        hasStartIcon: !!startIcon
      })}
    >
      {label && (
        <label htmlFor={htmlId}>
          {label}
          {info && <InfoTooltip content={info} label={label} />}
        </label>
      )}
      {description && (
        <span className="selectFieldWrapper__description">{description}</span>
      )}
      {startIcon && (
        <span className="selectFieldWrapper__icon">{startIcon}</span>
      )}
      <select
        id={htmlId}
        value={String(value)}
        onChange={({ target }) => {
          const option = find(target.value)
          if (option) onChange(option[0])
        }}
        disabled={disabled}
        aria-label={ariaLabel}
        // The arrow keys move on to the next control, for the controller
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.target !== event.currentTarget)
            return
          event.preventDefault()
          event.currentTarget.showPicker()
        }}
      >
        {/* The browser would show the first option for an unknown value */}
        {!find(String(value)) && <option value={String(value)} hidden />}
        {options.map(([id, text, attributes], index) => (
          <option key={index} value={String(id)} {...attributes}>
            {text}
          </option>
        ))}
      </select>
      {afterSelect}
    </div>
  )
}

interface MultiSelectOption {
  value: string
  label: string
}

interface MultiSelectFieldProps {
  htmlId: string
  values: string[]
  options: MultiSelectOption[]
  onChange: (values: string[]) => void
  label?: string
  description?: string
  disabled?: boolean
  placeholder?: string
  extraClass?: string
}

/** Looks like SelectField, with a menu of checkboxes */
export function MultiSelectField({
  htmlId,
  values,
  options,
  onChange,
  label,
  description,
  disabled,
  placeholder = '',
  extraClass = ''
}: MultiSelectFieldProps) {
  const { isRTL } = useContext(ContextProvider)
  const [position, setPosition] = useState<{ top: number; left: number }>()
  const selected = options.filter(({ value }) => values.includes(value))

  const toggle = (value: string) =>
    onChange(
      values.includes(value)
        ? values.filter((other) => other !== value)
        : [...values, value]
    )

  return (
    <div
      className={classNames(`selectFieldWrapper Field ${extraClass}`, {
        isRTL
      })}
    >
      {label && <label htmlFor={htmlId}>{label}</label>}
      {description && (
        <span className="selectFieldWrapper__description">{description}</span>
      )}
      <button
        type="button"
        id={htmlId}
        className="selectButton"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={!!position}
        onClick={({ currentTarget }) => {
          const { bottom, left } = currentTarget.getBoundingClientRect()
          setPosition({ top: bottom, left })
        }}
      >
        {selected.length ? (
          selected.map(({ label }) => label).join(', ')
        ) : (
          <span className="selectFieldPlaceholder">{placeholder}</span>
        )}
      </button>
      {position && (
        <Menu position={position} onClose={() => setPosition(undefined)}>
          {options.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              role="menuitemcheckbox"
              aria-checked={values.includes(value)}
              className="MenuItem"
              onClick={() => toggle(value)}
            >
              <span
                className={classNames('Checkbox', {
                  'Checkbox--checked': values.includes(value)
                })}
              />
              <span className="MenuItem__label">{label}</span>
            </button>
          ))}
        </Menu>
      )}
    </div>
  )
}

interface SliderMark {
  value: number
  label: string
}

interface SliderFieldProps {
  htmlId: string
  value: number
  onChange: (value: number) => void
  label: string
  description?: ReactNode
  min: number
  max: number
  step: number
  /** What the first and the last value are called */
  marks: [SliderMark, SliderMark]
}

const sliderFill = (value: number, min: number, max: number) =>
  `${max > min ? ((value - min) / (max - min)) * 100 : 0}%`

export function SliderField({
  htmlId,
  value,
  onChange,
  label,
  description,
  min,
  max,
  step,
  marks
}: SliderFieldProps) {
  const { isRTL } = useContext(ContextProvider)
  // With the unit of the marks
  const text = marks[1].label.replace(String(marks[1].value), String(value))

  return (
    <div className={classNames('sliderFieldWrapper Field', { isRTL })}>
      <label htmlFor={htmlId}>
        {label} <output>{text}</output>
      </label>
      {description && (
        <span className="sliderFieldWrapper__description">{description}</span>
      )}
      <input
        type="range"
        className="Slider"
        id={htmlId}
        value={value}
        min={min}
        max={max}
        step={step}
        aria-valuetext={text}
        style={{ '--to': sliderFill(value, min, max) } as CSSProperties}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
      <div className="sliderFieldWrapper__marks">
        {marks.map(({ label }) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </div>
  )
}

interface RangeSliderProps {
  value: [number, number]
  onChange: (value: [number, number]) => void
  min: number
  max: number
  step?: number
  disabled?: boolean
  /** Current selection shown above the track (e.g. "BRL 0 to 215") */
  valueLabel: ReactNode
  /** Captions under the track ends */
  minLabel: ReactNode
  maxLabel: ReactNode
  ariaLabel: string
}

/** Two sliders on one track */
export function RangeSlider({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled = false,
  valueLabel,
  minLabel,
  maxLabel,
  ariaLabel
}: RangeSliderProps) {
  const [from, to] = value
  const inputProps = {
    type: 'range',
    className: 'Slider',
    min,
    max,
    step,
    disabled,
    'aria-label': ariaLabel
  }

  return (
    <div className="rangeSlider">
      <span className="rangeSlider__value">{valueLabel}</span>
      <div
        className="rangeSlider__track"
        style={
          {
            '--from': sliderFill(from, min, max),
            '--to': sliderFill(to, min, max)
          } as CSSProperties
        }
      >
        <input
          {...inputProps}
          value={from}
          // Both at the end: only this one can move
          style={{ zIndex: from > (min + max) / 2 ? 1 : 0 }}
          onChange={({ target }) =>
            onChange([Math.min(target.valueAsNumber, to), to])
          }
        />
        <input
          {...inputProps}
          value={to}
          onChange={({ target }) =>
            onChange([from, Math.max(target.valueAsNumber, from)])
          }
        />
      </div>
      <div className="rangeSlider__bounds">
        <span>{minLabel}</span>
        <span>{maxLabel}</span>
      </div>
    </div>
  )
}

interface TextInputFieldProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'onChange'
> {
  htmlId: string
  inputIcon?: ReactNode
  afterInput?: ReactNode
  label?: string
  info?: ReactNode
  placeholder?: string
  extraClass?: string
  value: string
  onChange: (newValue: string) => void
}

export const TextInputField = ({
  htmlId,
  label,
  info,
  extraClass = '',
  inputIcon,
  afterInput,
  value,
  onChange,
  ...inputProps
}: TextInputFieldProps) => {
  const { isRTL } = useContext(ContextProvider)

  return (
    <div
      className={classNames(`textInputFieldWrapper Field ${extraClass}`, {
        isRTL
      })}
    >
      {label && (
        <label htmlFor={htmlId}>
          {label}
          {info && <InfoTooltip content={info} label={label} />}
        </label>
      )}
      {inputIcon}
      <input
        type="text"
        id={htmlId}
        value={value}
        {...inputProps}
        onChange={(event) => onChange(event.target.value)}
      />
      {afterInput}
    </div>
  )
}

interface TextInputWithIconFieldProps {
  htmlId: string
  value: string
  onChange: (newValue: string) => void
  icon: JSX.Element
  onIconClick: () => void
  afterInput?: ReactNode
  label?: string
  info?: ReactNode
  placeholder?: string
  disabled?: boolean
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void
}

export const TextInputWithIconField = ({
  icon,
  onIconClick,
  disabled = false,
  ...props
}: TextInputWithIconFieldProps) => {
  return (
    <TextInputField
      {...props}
      disabled={disabled}
      inputIcon={
        <SvgButton
          disabled={disabled}
          onClick={onIconClick}
          className="inputIcon"
        >
          {icon}
        </SvgButton>
      }
    />
  )
}

interface Props {
  htmlId: string
  handleChange: ChangeEventHandler<HTMLInputElement>
  value: unknown
  title: string
  disabled?: boolean
  description?: string
  info?: ReactNode
  fading?: boolean
  // Shows the mixed state of a checkbox that controls a list of items.
  indeterminate?: boolean
}

export function ToggleSwitch({
  handleChange,
  value,
  disabled,
  title,
  htmlId,
  description,
  info,
  fading,
  indeterminate = false
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const infoAsDescription = !description && info

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate
    }
  }, [indeterminate])

  return (
    <SettingRow
      label={title}
      labelAfter={
        !infoAsDescription &&
        info && <InfoTooltip content={info} label={title} />
      }
      description={infoAsDescription ? info : description}
      htmlFor={htmlId}
      className={classNames('ToggleSwitch', {
        'ToggleSwitch--disabled': disabled,
        fading
      })}
    >
      <input
        ref={inputRef}
        id={htmlId}
        disabled={disabled}
        checked={Boolean(value)}
        type="checkbox"
        onChange={handleChange}
        aria-label={title}
        aria-checked={indeterminate ? 'mixed' : undefined}
        className="ToggleSwitch__input"
      />
      <label className="ToggleSwitch__track" htmlFor={htmlId} tabIndex={-1}>
        <span className="ToggleSwitch__thumb" />
      </label>
    </SettingRow>
  )
}
