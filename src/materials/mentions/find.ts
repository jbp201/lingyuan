/** A mention lives only during typing. Pasted or restored prompts never open a local record. */
export type Span = { draft: string; from: number; to: number; query: string }
export function findSpan(value: string, caret: number, files = false): Span | undefined {
  if (!caret || caret > value.length) return
  const prefix = value.slice(Math.max(0, caret - (files ? 636 : 52)), caret)
  const quoted =
    files &&
    /(?:^|[\s，。；！？、：《「（(,;!?:\p{Script=Han}])([@＠])(["“][^"”\n\r]{0,600}(?:["”](?:[:：#＃][0-9０-９lL\-－–]{0,21})?)?)$/u.exec(
      prefix,
    )
  const hit =
    quoted ||
    (files
      ? /(?:^|[\s，。；！？、：《「（(,;!?:\p{Script=Han}])([@＠])([^\s@＠，。；！？、：《》「」（）{}!?;,<>:]{0,600}(?:[:：][0-9０-９lL\-－–]{0,21})?)$/u
      : /(?:^|[\s，。；！？、：《「（(,;!?:\p{Script=Han}])([@＠])([^\s@＠，。；！？、：《》「」（）\[\]{}!?;,<>:]{0,48})$/u
    ).exec(prefix)
  if (!hit) return
  const from = caret - hit[2].length - 1
  if (from > 0 && /[\w.+\/\\\-@＠]/u.test(value[from - 1])) return
  return { draft: value, from, to: caret, query: hit[2] }
}

export function placeAt(target: Span, insert: string) {
  const a = target.draft.slice(0, target.from),
    b = target.draft.slice(target.to)
  let value = insert
  if (insert) {
    if (a && !a.endsWith('\n')) value = '\n' + value
    if (!b.startsWith('\n')) value += '\n'
  } else if (a.endsWith(' ') && b.startsWith(' ')) {
    return { draft: a + b.slice(1), offset: a.length }
  }
  return { draft: a + value + b, offset: a.length + value.length }
}
export function quotation(name: string, body: string) {
  const title = name.replace(/[\r\n]+/g, ' ').trim()
  return [
    '> 摘自「' + title + '」',
    ...body
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => '> ' + line),
  ].join('\n')
}
