import type { Deck } from '../model'
import { composePresentation, type Composition } from './compose'
import { joinProse } from './brief-structure'

export function continuationCount(deck: Deck) {
  return joinProse(deck.slides).merges
}

export function reflowOutline(deck: Deck): Composition {
  const { pages, merges } = joinProse(deck.slides)
  const result = composePresentation(pages[0]?.title || '', {
    theme: deck.theme,
    slides: pages.map((s) => (s.layout === 'bullets' && !s.image ? { ...s, layout: undefined } : s)),
  })
  const notices = [...result.notices]
  if (merges) notices.unshift('已合并 ' + merges + ' 张同名文字续页。')
  return { ...result, deck: { ...deck, slides: result.deck.slides, active: 0 }, notices }
}
