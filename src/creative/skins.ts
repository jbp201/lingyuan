import { Color, SRGBColorSpace } from 'three'
import type { Part, SceneData } from './scene'

export type Skin = { id: string; name: string; base: string; accent: string }
export const skins: Skin[] = [
  { id: 'lagoon', name: '潮汐', base: '#157f91', accent: '#ffad42' },
  { id: 'ember', name: '赤砂', base: '#c04b2d', accent: '#7de7d2' },
  { id: 'iris', name: '鸢尾', base: '#6453be', accent: '#ff8fc3' },
  { id: 'moss', name: '苔原', base: '#4d7657', accent: '#ecd858' },
]
function paintable(item: Part) {
  return item.kind !== 'group' && !item.originalMaterial
}
export function paintColors(scene: SceneData) {
  const totals = new Map<string, number>()
  for (const item of scene.parts) {
    if (!paintable(item)) continue
    const color = item.color.toLowerCase()
    totals.set(color, (totals.get(color) ?? 0) + 1)
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1])
}

function tint(base: string, source: string) {
  const target = new Color(base).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace)
  const value = new Color(source).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace)
  // Preserve the original light/dark hierarchy, including neutral trims and recessed feet.
  const light = value.l * 0.82 + target.l * 0.18
  const saturation = target.s * (0.48 + 0.52 * value.s)
  return '#' + new Color().setHSL(target.h, saturation, light, SRGBColorSpace).getHexString()
}

export function skinScene(source: SceneData, skin: Skin, onlyColor = '') {
  const parts = source.parts.map((p) => {
    if (!paintable(p) || (onlyColor && p.color.toLowerCase() !== onlyColor)) return p
    const accent = p.glow > 0.12 || p.opacity < 0.9
    const color = onlyColor ? skin.base : tint(accent ? skin.accent : skin.base, p.color)
    return { ...p, color }
  })
  return { ...source, parts, title: source.title + ' · ' + skin.name }
}
