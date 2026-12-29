/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import SteamGridDBPicker from '../SteamGridDBPicker'

jest.mock('frontend/helpers/gamepad', () => ({ isUsingGamepad: () => false }))

it('does not show covers which arrive after another choice', async () => {
  const answers: ((grids: object[]) => void)[] = []
  Object.assign(window, {
    api: {
      steamgriddb: {
        searchGame: async () =>
          Promise.resolve([
            { id: 1, name: 'First' },
            { id: 2, name: 'Second' }
          ]),
        getGrids: async () => new Promise((resolve) => answers.push(resolve))
      }
    }
  })
  const onSelect = jest.fn()
  await act(async () => {
    render(
      <SteamGridDBPicker
        initialTitle="Game"
        onSelect={onSelect}
        onClose={jest.fn()}
      />
    )
  })
  const covers = () =>
    document.querySelectorAll('.SteamGridDBPicker__grid-item')
  const answer = async (index: number) =>
    act(async () => answers[index]([{ id: index, url: `${index}`, thumb: '' }]))

  fireEvent.click(screen.getByText('First'))
  fireEvent.click(screen.getAllByRole('button')[0])
  await answer(0)
  expect(covers()).toHaveLength(0)

  fireEvent.click(screen.getByText('First'))
  fireEvent.click(screen.getAllByRole('button')[0])
  fireEvent.click(screen.getByText('Second'))
  await answer(1)
  expect(covers()).toHaveLength(0)
  await answer(2)
  fireEvent.click(covers()[0])
  expect(onSelect).toHaveBeenCalledWith('2')
})
