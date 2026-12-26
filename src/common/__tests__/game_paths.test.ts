import type { GameInfo } from '../types'
import { gamePaths } from '../utils'

it.each([
  ['a store', { runner: 'gog', install: { install_path: '/g' } }, ['/g']],
  [
    'a program',
    { install: { executable: '/p/a.exe' }, folder_name: '/x' },
    ['/p/a.exe']
  ],
  [
    'a shortcut',
    { install: { executable: '/p/a.lnk' }, folder_name: '/g' },
    ['/p/a.lnk', '/g']
  ],
  [
    'a link',
    { install: {}, launchUrl: 'uplay://launch/1/0', folder_name: '/g' },
    ['/g']
  ],
  ['an unknown link', { install: {}, launchUrl: 'other://1' }, []]
])('knows where the files of %s are', (_name, info, paths) => {
  const game = { runner: 'sideload', ...info } as unknown as GameInfo
  expect(gamePaths(game)).toEqual(paths)
})
