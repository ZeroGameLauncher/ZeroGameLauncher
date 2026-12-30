// available entries can be found here:
// https://github.com/CorporalQuesadilla/Steam-Shortcut-Manager/wiki/Steam-Shortcuts-Documentation#shortcut-entry-structure
export interface ShortcutEntry {
  appid: number
  AppName: string
  Exe: string
  StartDir: string
  icon: string
  ShortcutPath: string
  LaunchOptions: string
  IsHidden: boolean
  AllowDesktopConfig: boolean
  AllowOverlay: boolean
  OpenVR: boolean
  Devkit: boolean
  DevkitGameID: string
  DevkitOverrideAppID: boolean
  LastPlayTime: Date
  FlatpakAppID: string
  tags: string[]
}

export interface ShortcutObject {
  shortcuts: ShortcutEntry[]
}

// What stands before the name of a property
const OBJECT = 0
const STRING = 1
const NUMBER = 2
const OBJECT_END = 8

/** Reads the content of Steam's shortcuts.vdf */
export function parseShortcuts(content: Buffer): Partial<ShortcutObject> {
  let position = 0

  const readString = () => {
    const end = content.indexOf(0, position)
    if (end < 0) throw new RangeError('The file ends in the middle of a text')
    const text = content.toString('utf8', position, end)
    position = end + 1
    return text
  }

  const readNumber = (name: string) => {
    const value = content.readInt32LE(position)
    position += 4
    if (name === 'LastPlayTime') return new Date(value * 1000)
    return value === 0 || value === 1 ? !!value : value
  }

  const readObject = (): object => {
    const entries: [string, unknown][] = []
    do {
      const type = content.readUInt8(position++)
      if (type === OBJECT_END) break
      const name = readString()
      if (type === OBJECT) entries.push([name, readObject()])
      else if (type === STRING) entries.push([name, readString()])
      else if (type === NUMBER) entries.push([name, readNumber(name)])
      else throw new Error(`${name} has the unknown type ${type}`)
    } while (position < content.length)

    const object = Object.fromEntries(entries)
    const isList = Object.keys(object).every((name) => /^\d+$/.test(name))
    return isList ? Object.values(object) : object
  }

  return readObject()
}

/** The content for Steam's shortcuts.vdf */
export function writeShortcuts(shortcuts: Partial<ShortcutObject>): Buffer {
  const parts: Buffer[] = []

  const add = (type: number, name: string, value: Buffer) =>
    parts.push(Buffer.from([type]), Buffer.from(`${name}\0`), value)

  const addObject = (object: object) => {
    for (const [name, value] of Object.entries(object) as [string, unknown][]) {
      if (value === null || value === undefined || typeof value === 'string') {
        add(STRING, name, Buffer.from(`${value ?? ''}\0`))
      } else if (typeof value === 'object' && !(value instanceof Date)) {
        add(OBJECT, name, Buffer.alloc(0))
        addObject(value)
      } else {
        const number = Buffer.alloc(4)
        number.writeInt32LE(
          value instanceof Date ? value.getTime() / 1000 : Number(value)
        )
        add(NUMBER, name, number)
      }
    }
    parts.push(Buffer.from([OBJECT_END]))
  }

  addObject(shortcuts)
  return Buffer.concat(parts)
}
