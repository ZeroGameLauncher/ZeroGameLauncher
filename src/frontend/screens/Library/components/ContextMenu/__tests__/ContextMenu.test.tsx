/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react'
import ContextMenu, { keepCopyMenu, type Item } from '../index'

const makeItem = (overrides: Partial<Item> = {}): Item => ({
  icon: <span />,
  label: 'Copy',
  onclick: jest.fn(),
  show: true,
  ...overrides
})

describe('ContextMenu', () => {
  it('does not intercept the event when no item is visible', () => {
    const { container } = render(
      <ContextMenu items={[makeItem({ show: false })]}>
        <div>selectable log</div>
      </ContextMenu>
    )

    expect(fireEvent.contextMenu(screen.getByText('selectable log'))).toBe(true)
    expect(screen.queryByText('Copy')).toBeNull()
    expect((container.firstElementChild as HTMLElement).style.cursor).toBe('')
  })

  it('opens the menu and calls the action when an item is visible', () => {
    const onclick = jest.fn()
    render(
      <ContextMenu items={[makeItem({ onclick })]}>
        <div>selectable log</div>
      </ContextMenu>
    )

    expect(fireEvent.contextMenu(screen.getByText('selectable log'))).toBe(
      false
    )
    fireEvent.click(screen.getByText('Copy'))
    expect(onclick).toHaveBeenCalledTimes(1)
  })

  it('opens for a cover while text is selected', () => {
    render(
      <ContextMenu items={[makeItem()]}>
        <p>chosen</p>
      </ContextMenu>
    )
    getSelection()?.selectAllChildren(screen.getByText('chosen'))
    expect(fireEvent.contextMenu(screen.getByText('chosen'))).toBe(false)
    getSelection()?.removeAllRanges()
  })

  it('leaves links, selected text and fields to the menu for copying', () => {
    render(
      <ContextMenu items={[makeItem()]}>
        <div onContextMenu={keepCopyMenu}>
          <a href="https://www.gog.com">website</a>
          <a href="#/settings">settings</a>
          <p>chosen</p>
          <p>other</p>
          <input aria-label="path" />
          <input aria-label="option" type="checkbox" />
        </div>
      </ContextMenu>
    )
    getSelection()?.selectAllChildren(screen.getByText('chosen'))
    const isLeft = (element: Element) => fireEvent.contextMenu(element)
    expect(isLeft(screen.getByText('website'))).toBe(true)
    expect(isLeft(screen.getByText('chosen'))).toBe(true)
    expect(isLeft(screen.getByLabelText('path'))).toBe(true)
    expect(isLeft(screen.getByText('settings'))).toBe(false)
    expect(isLeft(screen.getByText('other'))).toBe(false)
    expect(isLeft(screen.getByLabelText('option'))).toBe(false)
    getSelection()?.removeAllRanges()
  })
})
