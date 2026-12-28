/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react'
import type { DLCInfo } from 'common/types'
import { DLCDownloadListing } from '../DLCDownloadListing'

const dlcs = [
  { app_name: 'dlc-1', title: 'DLC One' },
  { app_name: 'dlc-2', title: 'DLC Two' }
] as DLCInfo[]

describe('DLC master toggle', () => {
  it.each([
    ['off', [], ['dlc-1', 'dlc-2']],
    ['mixed', ['dlc-1'], ['dlc-1', 'dlc-2']],
    ['on', ['dlc-1', 'dlc-2'], []]
  ])('is %s for the selection %j', (state, dlcsToInstall, afterClick) => {
    const setDlcsToInstall = jest.fn()
    render(
      <DLCDownloadListing
        DLCList={dlcs}
        dlcsToInstall={dlcsToInstall}
        setDlcsToInstall={setDlcsToInstall}
      />
    )

    const master = screen.getByLabelText<HTMLInputElement>('Install all DLCs')
    expect(master.checked).toBe(state === 'on')
    expect(master.indeterminate).toBe(state === 'mixed')

    fireEvent.click(master)
    expect(setDlcsToInstall).toHaveBeenCalledWith(afterClick)
  })
})
