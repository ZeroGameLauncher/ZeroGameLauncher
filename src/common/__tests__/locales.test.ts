import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

const folder = join(process.cwd(), 'public/locales')

/** How many line breaks every text of a language has */
function countLineBreaks(file: string) {
  const counts: Record<string, number> = {}
  const read = (value: unknown, key: string) => {
    if (typeof value === 'string') counts[key] = value.split('\n').length - 1
    else {
      Object.entries(value as object).forEach(([name, child]) =>
        read(child, `${key}.${name}`)
      )
    }
  }
  read(JSON.parse(readFileSync(join(folder, file), 'utf-8')), '')
  return counts
}

const english = countLineBreaks('en.json')

it.each(readdirSync(folder))('%s has the line breaks of English', (file) => {
  const wrong = Object.entries(countLineBreaks(file)).filter(
    ([key, count]) => key in english && english[key] !== count
  )
  expect(wrong).toEqual([])
})
