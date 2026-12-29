import { isWindows } from 'backend/constants/environment'

/** Whether a word holds a Windows path, in which a backslash is only that */
const isWindowsPath = (word: string) =>
  /^[^"]*(?<![a-z])[a-z]:\\[^"]*$|^\\\\[^"]*$/i.test(word)

/**
 * Splits a line of arguments the way the system of its program does. Text which
 * is not quoted correctly must not stop a game: a `"` without an end lasts until
 * the end of the line, as on Windows, and a `'` without one is an apostrophe.
 * @param isNative Whether the program runs without Wine. Windows programs keep
 *   their backslashes, on other systems one escapes the character after it.
 */
export function splitArguments(line = '', isNative = true): string[] {
  const forWindows = isWindows || !isNative
  const words: string[] = []
  let word: string | undefined
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const char = line[i]

    if (!inQuotes && /[ \t\r\n]/.test(char)) {
      if (word !== undefined) words.push(word)
      word = undefined
      continue
    }

    word ??= ''
    if (char === '"') {
      inQuotes = !inQuotes
    } else if (char === "'" && !inQuotes) {
      const end = line.indexOf("'", i + 1)
      // Not the one of "it's"
      const isQuote = !forWindows || !/[\p{L}\d]/u.test(line[i - 1] ?? '')
      if (end > 0 && isQuote) {
        word += line.slice(i + 1, end)
        i = end
      } else {
        word += char
      }
    } else if (char === '\\') {
      const slashes = /^\\+/.exec(line.slice(i))![0]
      const next = line.charAt(i + slashes.length)
      const isPath = isWindowsPath(word + char)

      if (!forWindows) {
        const escaped = line.charAt(i + 1)
        const isEscape = inQuotes ? /["\\]/.test(escaped) : escaped
        word += isEscape ? escaped : char
        if (isEscape) i++
      } else if (next === '"') {
        const isEscaped = slashes.length % 2 === 1
        const isLast = /^([ \t\r\n]|$)/.test(line.slice(i + slashes.length + 1))
        if (isEscaped && isPath && (!inQuotes || isLast)) {
          // "C:\Games\": the quote is not part of the folder
          word += slashes
          i += slashes.length - 1
        } else {
          word += slashes.slice(0, slashes.length / 2) + (isEscaped ? '"' : '')
          i += slashes.length - (isEscaped ? 0 : 1)
        }
      } else if (
        !inQuotes &&
        !isPath &&
        slashes.length === 1 &&
        (next === "'" || (!isWindows && next === ' '))
      ) {
        // Also typed for Windows games on Linux: /my\ games
        word += next
        i++
      } else {
        word += slashes
        i += slashes.length - 1
      }
    } else {
      word += char
    }
  }
  if (word !== undefined) words.push(word)
  return words
}

/** Quotes a word for programs which split their text like a Unix shell */
export const quoteWord = (word: string) =>
  /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
