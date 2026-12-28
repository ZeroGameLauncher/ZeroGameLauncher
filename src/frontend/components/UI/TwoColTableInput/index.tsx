import { ReactNode, useContext, useState } from 'react'
import { SvgButton, InfoTooltip, Icon } from '../basics'
import { TextInputField } from '../fields'
import { ArrowUp, Pencil, Trash2, Plus } from 'lucide-react'
import Button from '../Button'
import classnames from 'classnames'
import ContextProvider from 'frontend/state/ContextProvider'
import { useTranslation } from 'react-i18next'

interface ColumnProps {
  key: string
  value: string
}

interface FullFillProps {
  key: boolean
  value: boolean
}

interface Props {
  label: string
  info?: ReactNode
  htmlId: string
  header: ColumnProps
  rows: ColumnProps[]
  fullFills?: FullFillProps
  onChange: (values: ColumnProps[]) => void
  inputPlaceHolder?: ColumnProps
  warning?: ReactNode
}

const EMPTY_INPUTS = { key: '', value: '' }

export function TableInput({
  label,
  info,
  htmlId,
  header,
  rows,
  fullFills = { key: true, value: true },
  onChange,
  inputPlaceHolder = EMPTY_INPUTS,
  warning
}: Props) {
  const { isRTL } = useContext(ContextProvider)
  const { t } = useTranslation()
  const [rowData, setRowData] = useState(rows)
  const [input, setInput] = useState<ColumnProps>(EMPTY_INPUTS)
  const [original, setOriginal] = useState<ColumnProps>(EMPTY_INPUTS)

  const isDirty = input.key !== original.key || input.value !== original.value

  function saveRows(newRows: ColumnProps[]) {
    setRowData(newRows)
    onChange(newRows)
  }

  function addRow() {
    if ((!input.key && fullFills.key) || (!input.value && fullFills.value)) {
      return
    }

    const has = (name: string) => rowData.some(({ key }) => key === name)
    // A row whose key was changed keeps its place
    const replaced = has(input.key) ? input.key : original.key
    saveRows(
      has(replaced)
        ? rowData.map((row) => (row.key === replaced ? input : row))
        : [...rowData, input]
    )
    setInput(EMPTY_INPUTS)
    setOriginal(EMPTY_INPUTS)
  }

  function editRow({ key, value }: ColumnProps) {
    setInput({ key, value })
    setOriginal({ key, value })
  }

  return (
    <div className={classnames('tableFieldWrapper Field', { isRTL })}>
      {label && (
        <label className="settingsSectionTitle" htmlFor={htmlId}>
          {label}
          {info && <InfoTooltip content={info} label={label} />}
        </label>
      )}
      {!!rowData.length && (
        <ul className="tableFieldWrapper__rows">
          {rowData.map((row, key) => (
            <li key={key} className="tableFieldWrapper__row">
              <span className="tableFieldWrapper__key" title={row.key}>
                {row.key}
              </span>
              <span className="tableFieldWrapper__value" title={row.value}>
                {row.value}
              </span>
              <span className="tableFieldWrapper__rowActions">
                <SvgButton
                  className="tableFieldWrapper__editButton"
                  onClick={() => editRow(row)}
                  title={t('common.edit')}
                >
                  <Icon glyph={Pencil} size="md" />
                </SvgButton>
                <SvgButton
                  className="tableFieldWrapper__deleteButton"
                  onClick={() =>
                    saveRows(rowData.filter((other) => other !== row))
                  }
                  title={t('two_col_table.remove')}
                >
                  <Icon glyph={Trash2} size="md" />
                </SvgButton>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="tableFieldWrapper__add">
        <TextInputField
          label={header.key}
          value={input.key}
          htmlId={`${header.key}-key`}
          placeholder={inputPlaceHolder.key}
          title={input.key}
          onChange={(key) => setInput({ ...input, key })}
        />
        <TextInputField
          label={header.value}
          value={input.value}
          htmlId={`${header.value}-key`}
          placeholder={inputPlaceHolder.value}
          title={input.value}
          onChange={(value) => setInput({ ...input, value })}
        />
        <Button
          variant="ghost"
          aria-label={t('common.add')}
          title={t('common.add')}
          onClick={addRow}
          icon={<Icon glyph={Plus} size="lg" strokeWidth={2.25} />}
        />
      </div>

      {isDirty && input.key && (
        <p className="tableFieldWrapper__hint">
          {t('two_col_table.save_hint')}
          <Icon glyph={ArrowUp} size="sm" />
        </p>
      )}

      {input.value && warning}
    </div>
  )
}
