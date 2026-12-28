import ContextProvider from 'frontend/state/ContextProvider'
import { useContext, useState } from 'react'
import SettingsContext from '../SettingsContext'
import { Divider, TextInputField, ToggleSwitch } from 'frontend/components/UI'
import { useTranslation } from 'react-i18next'
import {
  Modal,
  ModalContent,
  ModalFooter,
  ModalHeader
} from 'frontend/components/UI/Modal'
import Button from 'frontend/components/UI/Button'
import { Icon } from 'frontend/components/UI/basics'
import { Trash2 } from 'lucide-react'

const CategorySettings = () => {
  const { customCategories } = useContext(ContextProvider)
  const { appName, runner } = useContext(SettingsContext)

  const [newCategory, setNewCategory] = useState('')
  const [categoryToDelete, setCategoryToDelete] = useState('')
  const { t } = useTranslation()

  const game = `${appName}_${runner}`
  const categories = customCategories.listCategories()
  const isInCategory = (category: string) =>
    customCategories.list[category].includes(game)
  const name = newCategory.trim()

  const handleSubmit = () => {
    customCategories.addCategory(name)
    customCategories.addToGame(name, game)
    setNewCategory('')
  }

  const handleRemoveCategory = () => {
    customCategories.removeCategory(categoryToDelete)
    setCategoryToDelete('')
  }

  return (
    <>
      {categoryToDelete && (
        <Modal
          showCloseButton
          size="sm"
          tone="destructive"
          onClose={() => setCategoryToDelete('')}
        >
          <ModalHeader>{t('box.warning.title')}</ModalHeader>
          <ModalContent>{t('category-settings.delete-question')}</ModalContent>
          <ModalFooter>
            <Button variant="dangerSubtle" onClick={handleRemoveCategory}>
              {t('category-settings.remove-category')}
            </Button>
            <Button variant="secondary" onClick={() => setCategoryToDelete('')}>
              {t('button.cancel')}
            </Button>
          </ModalFooter>
        </Modal>
      )}
      <div className="CategorySettings__row">
        <TextInputField
          label={t('category-settings.new-category')}
          htmlId="new-category-input"
          onChange={setNewCategory}
          value={newCategory}
          maxLength={33}
          extraClass="NewCategoryInput"
        />
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={!name || categories.includes(name)}
          className="CategorySettings__addButton"
        >
          {t('category-settings.add-new-category')}
        </Button>
      </div>
      <Divider className="CategorySettings__divider" />
      <div className="CategorySettings__list">
        {categories.map((category) => (
          <div key={category} className="CategorySettings__row">
            <ToggleSwitch
              title={category}
              htmlId={`category-checkbox-${category}`}
              value={isInCategory(category)}
              handleChange={() =>
                isInCategory(category)
                  ? customCategories.removeFromGame(category, game)
                  : customCategories.addToGame(category, game)
              }
            />
            <Button
              size="sm"
              variant="dangerSubtle"
              title={t('category-settings.remove-category')}
              onClick={() => setCategoryToDelete(category)}
              icon={<Icon glyph={Trash2} size="md" />}
            />
          </div>
        ))}
      </div>
    </>
  )
}

export default CategorySettings
