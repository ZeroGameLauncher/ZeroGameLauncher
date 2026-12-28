import '../index.scss'
import { useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  SvgButton,
  TextInputField,
  Button,
  Icon,
  InfoTooltip
} from 'frontend/components/UI'
import { EnviromentVariable } from 'common/types'
import {
  ModalContent,
  ModalFooter,
  Modal,
  ModalHeader
} from 'frontend/components/UI/Modal'
import { useSetting } from 'frontend/hooks'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  Eraser,
  ListChecks,
  Plus,
  Check,
  Copy,
  Pencil,
  Trash2,
  X
} from 'lucide-react'

const validateEnvKey = (key: string, t: (k: string) => string): string => {
  const trimmedKey = key.trim()
  if (!trimmedKey) {
    return t('options.env_variables.error.empty_key')
  }
  if (trimmedKey.match(/=/)) {
    return t('options.env_variables.error.equal_sign_in_key')
  }
  if (trimmedKey.match(/ /)) {
    return t('options.env_variables.error.space_in_key')
  }
  return ''
}

interface EnvFieldsProps {
  id: string
  envKey: string
  value: string
  onChange: (key: string, value: string) => void
}

const EnvFields = ({ id, envKey, value, onChange }: EnvFieldsProps) => {
  const { t } = useTranslation()

  return (
    <>
      <TextInputField
        htmlId={`${id}-key`}
        value={envKey}
        onChange={(text) => {
          // NAME=VALUE pasted into the name
          const split = value ? -1 : text.indexOf('=')
          if (split < 0) onChange(text, value)
          else onChange(text.slice(0, split), text.slice(split + 1))
        }}
        placeholder={t('options.advanced.placeHolderKey')}
        aria-label={t('options.advanced.key')}
      />
      <span className="env-var-connector">=</span>
      <TextInputField
        htmlId={`${id}-value`}
        value={value}
        onChange={(text) => onChange(envKey, text)}
        placeholder={t('options.advanced.placeHolderV')}
        aria-label={t('options.advanced.value')}
      />
    </>
  )
}

interface EnvVariableRowProps {
  env: EnviromentVariable
  onSave: (newKey: string, newValue: string) => string | null
  onRemove: () => void
  onDuplicate: () => void
}

const EnvVariableRow = ({
  env,
  onSave,
  onRemove,
  onDuplicate
}: EnvVariableRowProps) => {
  const { t } = useTranslation()
  const [isEditing, setIsEditing] = useState(false)
  const [editKey, setEditKey] = useState(env.key)
  const [editValue, setEditValue] = useState(env.value)
  const [error, setError] = useState('')
  const rowRef = useRef<HTMLDivElement | null>(null)

  const focus = (selector: string) =>
    rowRef.current?.querySelector<HTMLElement>(selector)?.focus()

  useEffect(() => {
    if (isEditing) focus('.env-var-edit-fields input')
  }, [isEditing])

  const startEdit = () => {
    setEditKey(env.key)
    setEditValue(env.value)
    setError('')
    setIsEditing(true)
  }

  const endEdit = () => {
    setIsEditing(false)
    setError('')
    setTimeout(() => focus('.env-var-row-actions .svg-button'), 0)
  }

  const saveEdit = () => {
    const newError =
      validateEnvKey(editKey, t) || onSave(editKey.trim(), editValue.trim())
    if (newError) setError(newError)
    else endEdit()
  }

  return (
    <div ref={rowRef} className="env-var-row">
      {isEditing ? (
        <div className="env-var-edit-fields">
          <EnvFields
            id={`edit-${env.key}`}
            envKey={editKey}
            value={editValue}
            onChange={(key, value) => {
              setEditKey(key)
              setEditValue(value)
              if (key !== editKey) setError(validateEnvKey(key, t))
            }}
          />
        </div>
      ) : (
        <div className="env-var-info">
          <span className="env-var-key" title={env.key}>
            {env.key}
          </span>
          <span className="env-var-connector">=</span>
          <span className="env-var-value" title={env.value}>
            {env.value}
          </span>
        </div>
      )}

      {error && <div className="env-var-error">{error}</div>}

      <div className="env-var-row-actions">
        {isEditing ? (
          <>
            <SvgButton
              onClick={saveEdit}
              title={t('common.save')}
              disabled={!editKey.trim()}
            >
              <Check color="var(--success)" size={32} />
            </SvgButton>
            <SvgButton onClick={endEdit} title={t('button.cancel')}>
              <X color="var(--danger)" size={32} />
            </SvgButton>
          </>
        ) : (
          <>
            <SvgButton onClick={startEdit} title={t('common.edit')}>
              <Pencil size={28} />
            </SvgButton>
            <SvgButton onClick={onDuplicate} title={t('common.duplicate')}>
              <Copy size={28} />
            </SvgButton>
            <SvgButton onClick={onRemove} title={t('common.remove')}>
              <Trash2 color="var(--danger)" size={28} />
            </SvgButton>
          </>
        )}
      </div>
    </div>
  )
}

interface BulkEditModalProps {
  initialEnvs: EnviromentVariable[]
  onSave: (envs: EnviromentVariable[]) => void
  onCancel: () => void
}

const BulkEditModal = ({
  initialEnvs,
  onSave,
  onCancel
}: BulkEditModalProps) => {
  const { t } = useTranslation()
  const [text, setText] = useState(() =>
    initialEnvs.map(({ key, value }) => `${key}=${value}`).join('\n')
  )
  const [error, setError] = useState('')

  const handleSave = () => {
    const envs = new Map<string, string>()
    for (const line of text.split('\n')) {
      if (!line.trim()) continue

      const split = line.indexOf('=')
      if (split < 0) {
        return setError(t('options.env_variables.bulk_edit_error'))
      }

      const key = line.slice(0, split).trim()
      const keyError = validateEnvKey(key, t)
      if (keyError) return setError(keyError)
      envs.set(key, line.slice(split + 1).trim())
    }
    onSave(Array.from(envs, ([key, value]) => ({ key, value })))
  }

  return (
    <>
      <ModalContent className="bulk-edit-wrapper">
        <textarea
          className="bulk-edit-textarea"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setError('')
          }}
          placeholder="KEY=VALUE"
        />
        {error && <div className="env-var-error">{error}</div>}
      </ModalContent>
      <ModalFooter>
        <Button onClick={handleSave}>{t('common.save')}</Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('button.cancel')}
        </Button>
      </ModalFooter>
    </>
  )
}

interface EnvVariablesTableProps {
  /** Controlled list. Useful outside the Settings screen, e.g. the Add Game modal. */
  environmentOptions?: EnviromentVariable[]
  onEnvironmentOptionsChange?: (options: EnviromentVariable[]) => void
}

const EnvVariablesTable = ({
  environmentOptions: controlledEnvironmentOptions,
  onEnvironmentOptionsChange
}: EnvVariablesTableProps = {}) => {
  const { t } = useTranslation()
  const { showDialogModal } = useContext(ContextProvider)
  const [settingEnvironmentOptions, setSettingEnvironmentOptions] = useSetting(
    'enviromentOptions',
    []
  )

  const environmentOptions =
    controlledEnvironmentOptions ?? settingEnvironmentOptions
  const setEnvironmentOptions =
    onEnvironmentOptionsChange ?? setSettingEnvironmentOptions

  const [newKey, setNewKey] = useState('')
  const [newValue, setNewValue] = useState('')
  const [formError, setFormError] = useState('')
  const [showBulkEdit, setShowBulkEdit] = useState(false)

  const handleAdd = () => {
    const error = validateEnvKey(newKey, t)
    if (error) {
      setFormError(error)
      return
    }

    const trimmedKey = newKey.trim()
    const trimmedValue = newValue.trim()

    if (environmentOptions.some((env) => env.key === trimmedKey)) {
      setFormError(t('options.env_variables.error.duplicate_key'))
      return
    }

    setEnvironmentOptions([
      ...environmentOptions,
      { key: trimmedKey, value: trimmedValue }
    ])
    setNewKey('')
    setNewValue('')
    setFormError('')
  }

  const handleRemove = (index: number) => {
    setEnvironmentOptions(environmentOptions.filter((_, i) => i !== index))
  }

  const handleDuplicate = ({ key, value }: EnviromentVariable) => {
    const isTaken = (name: string) =>
      environmentOptions.some((env) => env.key === name)
    let copy = `${key}_COPY`
    for (let n = 2; isTaken(copy); n++) copy = `${key}_COPY${n}`
    setEnvironmentOptions([...environmentOptions, { key: copy, value }])
  }

  const handleSaveEdit = (
    index: number,
    newKey: string,
    newValue: string
  ): string | null => {
    if (
      environmentOptions.some((env, i) => i !== index && env.key === newKey)
    ) {
      return t('options.env_variables.error.duplicate_key')
    }
    const updated = [...environmentOptions]
    updated[index] = { key: newKey, value: newValue }
    setEnvironmentOptions(updated)
    return null
  }

  const handleClearAll = () => {
    showDialogModal({
      title: t('box.warning.title'),
      message: t('options.env_variables.clear_all_confirm'),
      buttons: [
        {
          text: t('common.confirm'),
          variant: 'dangerSubtle',
          onClick: () => setEnvironmentOptions([])
        },
        { text: t('button.cancel') }
      ]
    })
  }

  const envVariablesInfo = (
    <>
      {t('options.env_variables.info')}
      <br />
      {t('options.env_variables.example')}
    </>
  )

  return (
    <div className="env-vars-container">
      {showBulkEdit && (
        <Modal showCloseButton onClose={() => setShowBulkEdit(false)}>
          <ModalHeader>{t('options.env_variables.bulk_edit')}</ModalHeader>
          <BulkEditModal
            initialEnvs={environmentOptions}
            onCancel={() => setShowBulkEdit(false)}
            onSave={(envs) => {
              setEnvironmentOptions(envs)
              setShowBulkEdit(false)
            }}
          />
        </Modal>
      )}
      <div className="env-vars-header">
        <span className="env-vars-title">
          {t('options.advanced.title')}
          <InfoTooltip
            content={envVariablesInfo}
            label={t('options.advanced.title')}
          />
        </span>
        <div className="env-vars-actions">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowBulkEdit(true)}
            title={t('options.env_variables.bulk_edit')}
            icon={<Icon glyph={ListChecks} size="md" />}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClearAll}
            title={t('common.clear_all')}
            disabled={environmentOptions.length === 0}
            icon={<Icon glyph={Eraser} size="md" />}
          />
        </div>
      </div>

      <div className="env-vars-list">
        {environmentOptions.map((env, index) => (
          <EnvVariableRow
            key={env.key}
            env={env}
            onSave={(newKey, newValue) =>
              handleSaveEdit(index, newKey, newValue)
            }
            onRemove={() => handleRemove(index)}
            onDuplicate={() => handleDuplicate(env)}
          />
        ))}
      </div>

      <div className="env-var-add-section">
        <span className="env-var-add-title">
          {t('options.env_variables.add_new')}
        </span>
        <div className="env-var-add-inputs">
          <EnvFields
            id="new-env"
            envKey={newKey}
            value={newValue}
            onChange={(key, value) => {
              setNewKey(key)
              setNewValue(value)
              if (key !== newKey) setFormError(validateEnvKey(key, t))
            }}
          />
          <Button
            variant="ghost"
            onClick={handleAdd}
            disabled={!newKey.trim()}
            title={t('common.add')}
            icon={<Icon glyph={Plus} size="lg" strokeWidth={2.25} />}
          />
        </div>
        {formError && <div className="env-var-error">{formError}</div>}
      </div>

      {envVariablesInfo}
    </div>
  )
}

export default EnvVariablesTable
