/** @jest-environment jsdom */
const saveInterfaceSettings = jest.fn()
const start = (kept: Record<string, string>) => {
  window.api = {
    readInterfaceSettings: () => kept,
    saveInterfaceSettings
  } as unknown as typeof window.api
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  jest.isolateModules(() => require('../kept_settings'))
}

it('takes over what the browser had, then follows every change', () => {
  localStorage.setItem('layout', 'list')
  start({})
  expect(saveInterfaceSettings).toHaveBeenLastCalledWith({ layout: 'list' })
  localStorage.setItem('sidebar-width', '300')
  localStorage.removeItem('layout')
  expect(saveInterfaceSettings).toHaveBeenLastCalledWith({
    'sidebar-width': '300'
  })
})

it('uses the file when there is one', () => {
  start({ layout: 'grid' })
  expect({ ...localStorage }).toEqual({ layout: 'grid' })
})
