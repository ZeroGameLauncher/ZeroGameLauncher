import React, { type ReactElement } from 'react'
import { Menu } from 'frontend/components/UI/Menu'
import { MenuItem } from 'frontend/components/UI/basics'

export interface Item {
  icon: ReactElement
  label: string
  onclick: () => void
  show: boolean
  tone?: 'default' | 'danger'
}

interface Props {
  children: React.ReactNode
  /** A function is only called once the menu opens */
  items: Item[] | (() => Item[])
  className?: string
}

/** Leaves links, selected text and text fields to the menu for copying them */
export function keepCopyMenu(event: React.MouseEvent) {
  const element = event.target as Element
  const selection = getSelection()
  if (
    element.closest('a[href^="http"], :read-write') ||
    (selection?.toString() && selection.getRangeAt(0).intersectsNode(element))
  ) {
    event.stopPropagation()
  }
}

function ContextMenu({ children, items, className }: Props) {
  const [position, setPosition] = React.useState<{
    top: number
    left: number
  }>()
  const hasVisibleItems =
    typeof items === 'function' || items.some((item) => item.show)

  const handleContextMenu = (event: React.MouseEvent) => {
    if (!hasVisibleItems) return
    event.preventDefault()
    setPosition({ top: event.clientY - 2, left: event.clientX })
  }

  const handleClose = () => setPosition(undefined)

  return (
    <div
      className={className}
      onContextMenu={handleContextMenu}
      style={{ cursor: hasVisibleItems ? 'context-menu' : undefined }}
    >
      {children}
      {position && (
        <Menu position={position} onClose={handleClose}>
          {(typeof items === 'function' ? items() : items).map(
            ({ label, onclick, show, icon, tone }, i) =>
              show && (
                <MenuItem
                  key={i}
                  icon={icon}
                  tone={tone}
                  onClick={() => {
                    handleClose()
                    onclick()
                  }}
                >
                  {label}
                </MenuItem>
              )
          )}
        </Menu>
      )}
    </div>
  )
}

export default React.memo(ContextMenu)
