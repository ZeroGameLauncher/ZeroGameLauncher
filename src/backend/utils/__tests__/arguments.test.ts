import type { splitArguments as Split } from '../arguments'
import { quoteWindowsArg } from 'backend/utils'

const load = (isWindows: boolean) => {
  let split!: typeof Split
  jest.isolateModules(() => {
    jest.doMock('backend/constants/environment', () => ({ isWindows }))
    split = jest.requireActual('../arguments').splitArguments
  })
  return split
}
const onWindows = load(true)
const onLinux = load(false)

const SAME_EVERYWHERE: [string, string[]][] = [
  ['', []],
  ['  ', []],
  [' -a  -b\t-c\n', ['-a', '-b', '-c']],
  ['-name "Big Bob" -x', ['-name', 'Big Bob', '-x']],
  ["-name 'Big Bob' -x", ['-name', 'Big Bob', '-x']],
  ['--dir="/my games"/a', ['--dir=/my games/a']],
  ["--dir='/my games'", ['--dir=/my games']],
  ['-e "" -f', ['-e', '', '-f']],
  ["-e ''", ['-e', '']],
  ['-say "a \\"b\\" c"', ['-say', 'a "b" c']],
  ['-say \\"hi\\"', ['-say', '"hi"']],
  ['"it\'s" "say \'x\'"', ["it's", "say 'x'"]],
  ["'it'\\''s'", ["it's"]],
  ["it\\'s", ["it's"]],
  ['+map test a=b;c&d|e %x% $HOME', '+map test a=b;c&d|e %x% $HOME'.split(' ')],
  // Not quoted correctly
  ["-n it's -x", ['-n', "it's", '-x']],
  ['-n "My Game', ['-n', 'My Game']],
  ['-n "', ['-n', '']],
  ['-n x\\', ['-n', 'x\\']]
]

const WINDOWS_PROGRAMS: [string, string[]][] = [
  ['-dir C:\\Games\\x -y', ['-dir', 'C:\\Games\\x', '-y']],
  ['-dir "C:\\My Games\\x" -y', ['-dir', 'C:\\My Games\\x', '-y']],
  ['-dir "C:\\My Games\\" -y', ['-dir', 'C:\\My Games\\', '-y']],
  ['-dir "C:\\My Games\\\\" -y', ['-dir', 'C:\\My Games\\', '-y']],
  ['"-dir=C:\\My Games\\" -y', ['-dir=C:\\My Games\\', '-y']],
  ['-dir="C:\\" -y', ['-dir=C:\\', '-y']],
  ['/D=C:\\ /S', ['/D=C:\\', '/S']],
  ['/D=C:\\Games\\ /S', ['/D=C:\\Games\\', '/S']],
  ['C:\\"My Games"\\x -y', ['C:\\My Games\\x', '-y']],
  ["C:\\'My Games'\\x -y", ['C:\\My Games\\x', '-y']],
  ['\\\\server\\share\\ -y', ['\\\\server\\share\\', '-y']],
  ['"\\\\server\\my share\\" -y', ['\\\\server\\my share\\', '-y']],
  ['"-d=\\\\server\\my share\\" -y', ['-d=\\\\server\\my share\\', '-y']],
  ['-d "data\\my maps\\" -y', ['-d', 'data\\my maps\\', '-y']],
  ['-d data\\maps\\ -y', ['-d', 'data\\maps\\', '-y']],
  ['-exec data\\maps\\a.cfg', ['-exec', 'data\\maps\\a.cfg']],
  ['-run "C:\\a b.exe \\"C:\\c d\\" -e"', ['-run', 'C:\\a b.exe "C:\\c d" -e']],
  ["-n O'Brien's -x", ['-n', "O'Brien's", '-x']],
  ['http://a\\b', ['http://a\\b']]
]

describe.each([
  ['Windows', (line: string) => onWindows(line)],
  ['Linux, with Wine', (line: string) => onLinux(line, false)],
  ['Linux', (line: string) => onLinux(line)]
])('splitArguments on %s', (name, split) => {
  it.each(SAME_EVERYWHERE)('splits %j', (line, words) => {
    expect(split(line)).toEqual(words)
  })

  if (name === 'Linux') return
  it.each(WINDOWS_PROGRAMS)('keeps the paths of %j', (line, words) => {
    expect(split(line)).toEqual(words)
  })
})

it('keeps escaped characters for programs of Linux and macOS', () => {
  expect(onLinux('/my\\ games/a\\\\b "a\\\\b\\c"')).toEqual([
    '/my games/a\\b',
    'a\\b\\c'
  ])
  expect(onLinux('/my\\ games -x', false)).toEqual(['/my games', '-x'])
})

it('takes no arguments for none', () => {
  expect(onLinux(undefined)).toEqual([])
})

describe('quoteWindowsArg', () => {
  // Whether `&` and `|` are seen by cmd.exe, which only counts the quotes
  const outsideQuotes = (line: string) =>
    line.split('"').filter((_text, index) => index % 2 === 0)

  it.each(['a" & calc & "b', 'x"&calc', 'C:\\a\\" | b', '"'])(
    'keeps %j one argument for cmd.exe',
    (arg) => {
      const quoted = quoteWindowsArg(arg, '""')
      expect(outsideQuotes(quoted).join('')).not.toMatch(/[&|<>]/)
    }
  )

  it('ends with the quote it starts with', () => {
    expect(quoteWindowsArg('C:\\my games\\')).toBe('"C:\\my games\\\\"')
    expect(quoteWindowsArg('a "b"')).toBe('"a \\"b\\""')
  })
})
