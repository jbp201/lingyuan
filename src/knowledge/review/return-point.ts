/** A short-lived return address for checking an original in Studio or Notes. No excerpts are cached here. */
type Address = { scope: string; review: string; row: string; until: number }
let address: Address | undefined
export function remember(scope: string, review: string, row: string) {
  address = { scope, review, row, until: Date.now() + 15 * 60_000 }
}
export function resumeReview(scope: string) {
  return address?.scope === scope && Date.now() < address.until ? address : undefined
}
export function forgetReview() {
  address = undefined
}
if (typeof window !== 'undefined') window.addEventListener('lingyuan:scope-leave', forgetReview)
