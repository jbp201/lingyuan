import { scope } from '../core/app'
import { redactShare } from '../sync/wire'
import type { CardFace } from './types'
import { signature } from './core'
import { checkedTitle, limits, parseCards, serialize } from './io/cards'
import { loadBook } from './library'

export type DeckSelection = { request: string; version: number; ids: string[]; title: string }
export const onlyWords = (c: CardFace): CardFace => ({
  front: redactShare(c.front),
  back: redactShare(c.back),
  tags: [],
})
export function inspectCopy(bytes: Uint8Array) {
  const value = parseCards(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (value.cards.length > limits.import) throw Error('这份卡组超过 800 张，请原设备分批发送。')
  const cards = value.cards.map(onlyWords)
  return { title: redactShare(value.title), cards }
}
export async function selectedFile(owner: string, id: string, choice: DeckSelection) {
  const current = await loadBook(owner, id)
  if (current.updated !== choice.version || owner !== scope())
    throw Error('卡组刚刚有变动，请重新打开申请后核对。')
  const ids = new Set(choice.ids)
  const cards = current.cards.filter((c) => ids.has(c.id)).map(onlyWords)
  if (!cards.length || cards.length > limits.import || cards.length !== ids.size)
    throw Error('请重新核对要发送的卡片。')
  if (new Set(cards.map(signature)).size !== cards.length)
    throw Error('隐藏常见凭据后有问答重复，请分批选择。')
  const body = serialize(checkedTitle(redactShare(choice.title.trim())), cards, {
    quote: false,
    source: false,
  })
  return {
    bytes: new TextEncoder().encode(body),
    name: '灵元任务卡片.lycards.json',
    mime: 'application/json',
  }
}
