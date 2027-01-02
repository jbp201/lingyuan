import type { Binding } from './types'
import type { DirectRoute } from '../engine'

type Personal = Binding & { route: DirectRoute }
type Custom = Binding & { route: Extract<DirectRoute, { kind: 'custom' }> }

// Credentials are scoped to a saved service. Two entries for the same public
// endpoint with different keys are intentionally different services.
function serviceKey(r: DirectRoute) {
  return r.kind === 'deepseek' ? 'deepseek' : JSON.stringify([r.secretId, r.baseUrl])
}
function modelKey(r: DirectRoute) {
  return JSON.stringify([serviceKey(r), r.protocol, r.model])
}

export function savedServices(bindings: Binding[]) {
  const rows = new Map<string, { entry: Custom; count: number }>()
  for (const binding of bindings) {
    if (binding.route.kind !== 'custom') continue
    const key = serviceKey(binding.route)
    const found = rows.get(key)
    if (found) found.count++
    else rows.set(key, { entry: { ...binding, route: binding.route }, count: 1 })
  }
  return [...rows.values()]
}

export function providerRows(
  previous: Binding[],
  primary: DirectRoute,
  alias: string,
  additional: string[],
  nextId: () => string,
  now = Date.now(),
) {
  const known = new Map<string, Personal>()
  for (const b of previous) {
    if (b.route.kind === 'station') continue
    known.set(modelKey(b.route), { ...b, route: b.route })
  }
  const provider = primary.kind === 'deepseek' ? 'DeepSeek' : new URL(primary.baseUrl).hostname
  const names = new Set([primary.model, ...additional.map((n) => n.trim()).filter(Boolean)])
  const selected = [...names].map((model): Personal => {
    const route = { ...primary, model }
    const old = known.get(modelKey(route))
    const title = model === primary.model ? alias.trim() : ''
    return {
      id: old?.id ?? nextId(),
      created: old?.created ?? now,
      limits: old?.limits,
      name: title || old?.name || provider + ' · ' + model,
      route,
    }
  })
  const ids = new Set(selected.map((v) => v.id))
  return {
    primary: selected[0],
    bindings: [...selected, ...previous.filter((b) => !ids.has(b.id))],
    count: selected.length,
  }
}
