import type { Link, Unit } from './catalogue'
import type { Plan } from './plan'
import type { Recipe } from './recipe'

export type Picks = { ids: Set<string>; previous?: Set<string> }

export function toggleMember(picks: Picks, id: string): Picks {
  const ids = new Set(picks.ids)
  if (!ids.delete(id)) ids.add(id)
  return { ids, previous: picks.ids }
}

/** A temporary constraint in the recipe, never a reparenting operation.
 * Existing member overrides stay dormant until the link is undone. */
export function linkParts(recipe: Recipe, plan: Plan, selected: Set<string>, name: string) {
  const { selection, settings } = recipe
  const links = selection.links ?? []
  const members = plan.inventory.units
    .filter((u) => u.actors.length === 1 && selected.has(u.id))
    .map((u) => u.id)
  if (members.length !== selected.size || members.length < 2 || members.length >= plan.all.length)
    throw new Error('请选至少两项，并保留一个其他组件。')
  const id = crypto.randomUUID()
  const link: Link = { id, members, name: name.trim().slice(0, 48) || '联动组 ' + (links.length + 1) }
  const anchor = selected.has(plan.anchor.id) ? id : plan.anchor.id
  const order = [...new Set(plan.all.map((r) => (selected.has(r.unit.id) ? id : r.unit.id)))]
  const tuning = new Map(settings.tuning)
  if (members.some((key) => tuning.get(key)?.fixed)) tuning.set(id, { fixed: true })
  const next: Recipe = {
    ...recipe,
    selection: { ...selection, links: [...links, link] },
    settings: { ...settings, anchor, order, tuning },
  }
  return { id, recipe: next }
}

export function unlink(recipe: Recipe, plan: Plan, unit: Unit): Recipe {
  const { selection, settings } = recipe
  const members = unit.actors.map((a) => a.part.id)
  if (members.length < 2) return recipe
  const order = plan.all.flatMap((r) => (r.unit === unit ? members : [r.unit.id]))
  const anchor =
    plan.anchor === unit ? (unit.actors.find((a) => a.blocked)?.part.id ?? members[0]) : plan.anchor.id
  const tuning = new Map(settings.tuning)
  const guides = new Map(recipe.notes.guides)
  tuning.delete(unit.id)
  guides.delete(unit.id)
  return {
    ...recipe,
    selection: { ...selection, links: selection.links?.filter((link) => link.id !== unit.id) },
    settings: { ...settings, order, anchor, tuning },
    notes: { ...recipe.notes, guides },
  }
}
