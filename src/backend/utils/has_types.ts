/**
 * Whether something read from outside is an object with values of these types.
 * With a question mark, the value may be missing.
 */
export const hasTypes = <T extends object>(
  value: unknown,
  types: { [key in keyof T]-?: string }
): value is T =>
  typeof value === 'object' &&
  value !== null &&
  Object.entries<string>(types).every(([key, type]) => {
    const found = (value as Record<string, unknown>)[key]
    return type.endsWith('?')
      ? found === undefined || typeof found === type.slice(0, -1)
      : typeof found === type
  })
