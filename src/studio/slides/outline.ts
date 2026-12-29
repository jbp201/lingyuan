import type { Deck } from '../model'
import { composeDeck } from './compose'
import { layouts, themes } from './format'

export { themes, layouts, emptySlide, bodyLines, plainLine, barSeries } from './format'

/** Keep old paste/import callers on the same path as structured creation. */
export function deckFromText(value: string, title = ''): Deck {
  return composeDeck(title, value)
}

export function outlineText(deck: Deck): string {
  return deck.slides
    .map((slide, index) =>
      [
        (index === 0 ? '# ' : '## ') + slide.title,
        !index && '> 主题：' + themes[deck.theme].label,
        '> 版式：' + layouts[slide.layout],
        slide.theme && '> 本页主题：' + themes[slide.theme].label,
        slide.build && '> 呈现：' + (slide.build === 'each' ? '逐项' : '每次两项'),
        slide.kicker && '> 章节：' + slide.kicker,
        slide.subtitle && '> 副标题：' + slide.subtitle.replace(/\n/g, ' '),
        slide.body,
        slide.source && '> 来源：' + slide.source,
        slide.notes && '> 讲稿：' + slide.notes,
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
    .join('\n\n---\n\n')
}
