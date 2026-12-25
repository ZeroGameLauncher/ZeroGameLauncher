/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react'
import type { GameStatus } from 'common/types'

let progressListener: (e: unknown, payload: GameStatus) => void

const load = async () => {
  Object.assign(window, {
    api: {
      onProgressUpdate: (listener: typeof progressListener) => {
        progressListener = listener
      }
    }
  })
  return import('../InstallProgress')
}

const sendProgress = (percent: number) =>
  act(() =>
    progressListener(
      {},
      {
        appName: 'game-1',
        runner: 'legendary',
        status: 'installing',
        progress: { percent, eta: '00:01:00', bytes: 1 }
      }
    )
  )

describe('mergeProgress', () => {
  it.each([
    ['keeps the percent when a resumed download reports less', 60, 10, 60],
    ['accepts a higher percent', 60, 80, 80],
    ['uses the new percent when nothing is stored', undefined, 10, 10]
  ])('%s', async (_name, stored, percent, merged) => {
    const { mergeProgress } = await load()
    expect(
      mergeProgress(
        stored === undefined ? undefined : { percent: stored, eta: '00:10:00' },
        { percent, eta: '00:01:00' }
      )
    ).toEqual({ percent: merged, eta: '00:01:00' })
  })
})

describe('useProgress', () => {
  it('only goes back once the progress was cleared', async () => {
    const { useProgress, clearInstallProgress } = await load()
    const { result } = renderHook(() => useProgress('game-1', 'legendary'))

    for (const [sent, shown] of [
      [50, 50],
      [7, 50],
      [0, 50],
      [60, 60]
    ]) {
      sendProgress(sent)
      expect(result.current.percent).toBe(shown)
    }

    act(() => clearInstallProgress('game-1', 'legendary'))
    sendProgress(5)
    expect(result.current.percent).toBe(5)
  })
})
