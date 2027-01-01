// A single device preference. No path, conversation or account data.
const key = 'lingyuan.code.check-edits.v1'
const listen = new Set<() => void>()
function initial() {
  try {
    return localStorage.getItem(key) !== 'off'
  } catch {
    return true
  }
}
let enabled = initial()
let temporary = false
export const checkEdits = () => enabled
export const sessionOnly = () => temporary
export function subscribeCheck(listener: () => void) {
  listen.add(listener)
  return () => {
    listen.delete(listener)
  }
}
function change(next: boolean) {
  enabled = next
  for (const notify of listen) notify()
}
export function setCheckEdits(next: boolean) {
  try {
    localStorage.setItem(key, next ? 'on' : 'off')
    temporary = false
  } catch {
    temporary = true
  }
  change(next)
}
if (typeof window !== 'undefined')
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) {
      temporary = false
      change(initial())
    }
  })
