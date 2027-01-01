import { pathOf } from '../lookup/schema'
import { maySearch } from '../find/glob'
import { showable } from '../after-edit/visibility'

export const leaf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
export const folder = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')))
export const scriptName = (path: string) => leaf(path).replace(/\.(?:[cm]?[jt]sx?|py)$/i, '')
export const testFile = (path: string) =>
  /(?:^|\/)(?:__tests__|tests?|specs?)\//i.test(path) ||
  /^(?:test|spec)[_.-]|[_.-](?:test|spec)$/i.test(scriptName(path))
export const stem = (path: string) =>
  scriptName(path)
    .replace(/^(?:test|spec)[_.-]|[_.-](?:test|spec)$/gi, '')
    .toLowerCase()
export const mainName = (path: string) =>
  /^(?:__main__|main|index|app|cli|server|bootstrap)$/i.test(scriptName(path))
export function eligible(path: string) {
  try {
    return (
      pathOf(path) === path &&
      maySearch(path) &&
      showable(path) &&
      !/(?:^|\/)(?:\.agents|\.codex|\.claude|\.cursor|\.dsh|\.vscode|\.github\/instructions)\//i.test(
        path,
      ) &&
      !/\.d\.[cm]?ts$/i.test(path)
    )
  } catch {
    return false
  }
}
export function near(a: string, b: string) {
  const left = a.split('/'),
    right = b.split('/')
  let i = 0
  while (i < Math.min(left.length, right.length) - 1 && left[i] === right[i]) i++
  return i
}
