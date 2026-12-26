import { TextInputField } from 'frontend/components/UI'
import { useTranslation } from 'react-i18next'

type Props = {
  title: string
  setTitle: (val: string) => void
  platformSelection: React.ReactNode
}

export default function MetadataStep({
  title,
  setTitle,
  platformSelection
}: Props) {
  const { t } = useTranslation('gamepage')

  return (
    <div className="sideloadMetadataForm">
      <TextInputField
        label={t('sideload.info.title')}
        placeholder={t('sideload.placeholder.title')}
        onChange={setTitle}
        htmlId="sideload-title"
        value={title}
      />
      {platformSelection}
    </div>
  )
}
