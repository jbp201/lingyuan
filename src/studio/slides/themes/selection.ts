import type { Deck, Slide, SlideTheme } from '../../model'

export function hasContent(page: Slide) {
  return !!(
    page.image ||
    page.title.trim() ||
    page.body.trim() ||
    page.kicker?.trim() ||
    page.subtitle?.trim() ||
    page.source?.trim()
  )
}

export interface ThemeChoice {
  theme: SlideTheme
  /** Undefined applies to the deck. A zero-based page index only changes that slide. */
  page?: number
  preserve: boolean
}

/** One immutable edit for undo. Do not reimport or paginate the deck just
 * to restyle it: the same page count, figures, notes and data are retained. */
export function restyle(deck: Deck, { theme, page, preserve }: ThemeChoice): Deck {
  if (page !== undefined) {
    const original = deck.slides[page]
    const next = theme === deck.theme ? undefined : theme
    if (!original || original.theme === next) return deck
    const slides = deck.slides.slice()
    slides[page] = { ...original, theme: next }
    return { ...deck, active: page, slides }
  }
  const clear = !preserve && deck.slides.some((s) => !!s.theme)
  if (!clear && deck.theme === theme) return deck
  return {
    ...deck,
    theme,
    slides: clear ? deck.slides.map((s) => (s.theme ? { ...s, theme: undefined } : s)) : deck.slides,
  }
}

/** Thumbnails preview the requested style, even if the actual page is pinned
 * to its own theme. Only a single (shallow) slide copy is necessary. */
export function previewWith(deck: Deck, index: number, theme: SlideTheme): Deck {
  let slides = deck.slides
  if (slides[index]?.theme) {
    slides = slides.slice()
    slides[index] = { ...slides[index], theme: undefined }
  }
  return { ...deck, theme, slides }
}

export function firstExample(deck: Deck) {
  const visible = deck.slides.findIndex(hasContent)
  if (visible < 0) return -1
  if (hasContent(deck.slides[deck.active])) return deck.active
  return visible
}

/** Jump between the most informative real pages without requiring a tour
 * through every slide. Never insert sample matter into a non-empty work. */
export function keyPages(deck: Deck) {
  if (deck.slides.length < 5) return []
  const groups: [string, Slide['layout'][]][] = [
    ['封面', ['cover']],
    ['正文', ['bullets', 'compare', 'steps', 'quote']],
    ['图表', ['columns', 'bars', 'line', 'table']],
    ['数字', ['metrics']],
    ['结尾', ['closing']],
  ]
  const positions = groups.flatMap(([name, kinds]) => {
    const index =
      kinds
        .map((kind) => deck.slides.findIndex((page) => kind === page.layout && hasContent(page)))
        .find((i) => i >= 0) ?? -1
    return index < 0 ? [] : [{ name, index }]
  })
  return positions.length >= 3 ? positions.sort((a, b) => a.index - b.index) : []
}
