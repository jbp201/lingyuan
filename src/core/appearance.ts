export const palettes = {
  ink: { name: '墨青', color: '#09675e' },
  iris: { name: '鸢尾', color: '#5149d7' },
  tide: { name: '深海', color: '#1d61bb' },
  pine: { name: '松青', color: '#007160' },
  dusk: { name: '落霞', color: '#b84d20' },
  mulberry: { name: '桑葚', color: '#a63470' },
}
export type Palette = keyof typeof palettes
export type Appearance = {
  color: Palette
  size: number
  leading: number
  serif: boolean
  still: boolean
  contrast: boolean
  solid: boolean
}
export const standard: Appearance = {
  color: 'ink',
  size: 16,
  leading: 1.8,
  serif: false,
  still: false,
  contrast: false,
  solid: false,
}
const prefKey = 'ly.reading'
export function appearance(): Appearance {
  try {
    const v = JSON.parse(localStorage.getItem(prefKey) || '{}') as Partial<Appearance>
    return {
      color: v.color && Object.hasOwn(palettes, v.color) ? v.color : standard.color,
      size: typeof v.size === 'number' ? Math.min(22, Math.max(14, v.size)) : standard.size,
      leading: typeof v.leading === 'number' ? Math.min(2.1, Math.max(1.5, v.leading)) : standard.leading,
      still: v.still === true,
      serif: v.serif === true,
      contrast: v.contrast === true,
      solid: v.solid === true,
    }
  } catch {
    return standard
  }
}
export function applyAppearance(v = appearance(), save = false) {
  const root = document.documentElement
  root.dataset.ink = v.color
  root.toggleAttribute('data-quiet', v.still)
  root.toggleAttribute('data-serif', v.serif)
  root.toggleAttribute('data-contrast', v.contrast)
  root.toggleAttribute('data-solid', v.solid)
  root.style.setProperty('--ly-size', v.size + 'px')
  root.style.setProperty('--ly-leading', String(v.leading))
  if (save) localStorage.setItem(prefKey, JSON.stringify(v))
}
