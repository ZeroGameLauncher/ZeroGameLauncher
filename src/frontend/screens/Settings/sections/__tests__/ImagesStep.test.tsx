/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import ImagesStep from 'frontend/screens/Library/components/InstallModal/SideloadDialog/steps/ImagesStep'

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }))
jest.mock('frontend/helpers/gamepad', () => ({ isUsingGamepad: () => true }))

function Form() {
  const [image, setImage] = useState('old')
  return (
    <ImagesStep
      title=""
      hasSgdbKey
      backdropClick={jest.fn()}
      imageUrl={image}
      setImageUrl={setImage}
      heroUrl="wide"
      setHeroUrl={jest.fn()}
    />
  )
}

it('moves the controller into the search for covers, and back after it', async () => {
  jest
    .spyOn(HTMLElement.prototype, 'getClientRects')
    .mockReturnValue([{}] as unknown as DOMRectList)
  Object.assign(window, {
    api: {
      steamgriddb: {
        searchGame: jest.fn().mockResolvedValue([{ id: 1, name: 'Game' }]),
        getGrids: jest
          .fn()
          .mockResolvedValue([{ id: 1, url: 'new', thumb: 'thumb' }])
      }
    }
  })
  render(<Form />)
  const preview = document.querySelector<HTMLElement>('.appImageContainer')!
  preview.focus()
  fireEvent.click(preview)
  const picker = document.querySelector('.SteamGridDBPicker')!
  expect(picker.contains(document.activeElement)).toBe(true)

  const search = document.getElementById('steamgriddb-search')!
  fireEvent.change(search, { target: { value: 'Game' } })
  await act(async () => {
    fireEvent.keyDown(search, { key: 'Enter' })
  })
  fireEvent.click(document.querySelector('.SteamGridDBPicker__grid-item')!)
  expect(document.querySelector('.SteamGridDBPicker')).toBeNull()
  expect(screen.getByDisplayValue('new')).toBeTruthy()
  expect(document.activeElement).toBe(preview)
  expect(preview.closest('[hidden]')).toBeNull()
})
