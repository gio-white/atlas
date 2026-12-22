const DISPLAY_NAME_KEY = 'atlas-display-name'
const DEFAULT_DISPLAY_NAME = 'Alex'

export function normalizeDisplayName(value: string): string {
  const trimmed = value.trim()
  return trimmed === '' ? DEFAULT_DISPLAY_NAME : trimmed
}

export function readDisplayName(): string {
  try {
    return normalizeDisplayName(localStorage.getItem(DISPLAY_NAME_KEY) ?? '')
  } catch {
    return DEFAULT_DISPLAY_NAME
  }
}

export function persistDisplayName(value: string): string {
  const name = normalizeDisplayName(value)
  try {
    localStorage.setItem(DISPLAY_NAME_KEY, name)
  } catch {
    // private mode / disabled storage
  }
  return name
}
