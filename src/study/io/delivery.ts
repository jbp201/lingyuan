import type { CardFace } from '../types'
import { checkedTitle, exportCards, serialize, type Included } from './cards'
import { asText, cellValue, literal, tableFields } from './tables'

export const formats = {
  json: { label: '灵元卡片', ext: '.lycards.json', mime: 'application/json', detail: '可再次导入' },
  xlsx: {
    label: 'Excel',
    ext: '.xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    detail: '双列工作表',
  },
  tsv: { label: 'TSV', ext: '.tsv', mime: 'text/tab-separated-values;charset=utf-8', detail: '制表符分隔' },
  csv: { label: 'CSV', ext: '.csv', mime: 'text/csv;charset=utf-8', detail: '逗号分隔' },
  docx: {
    label: 'Word',
    ext: '.docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    detail: '课堂测验卷',
  },
} as const
export type Format = keyof typeof formats
export type Settings = Included & { kind: Format; answers: boolean; lines: number }
export const defaults = (kind: Format): Settings => ({
  kind,
  hint: kind === 'json',
  tags: kind === 'json',
  source: false,
  quote: false,
  answers: false,
  lines: 2,
})
export type Plan = Settings & { title: string; filename: string; cards: CardFace[]; protectedCount: number }
export type Step = (message: string) => void

export function plan(title: string, rows: CardFace[], options: Settings): Plan {
  const visible = checkedTitle(title)
  const file =
    visible
      .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '_')
      .trim()
      .replace(/[. ]+$/u, '') || '学习卡片'
  const safe = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(file) ? '_' + file : file
  const { kind } = options
  const include = kind === 'json' ? { ...options, hint: true, tags: true } : options
  const cards = exportCards(rows, include)
  const quiz = kind === 'docx'
  if (quiz && !options.answers) for (const item of cards) item.back = ''
  const keys = tableFields(include)
  let protectedCount = 0
  if (kind === 'csv' || kind === 'tsv') {
    for (const item of cards)
      for (const key of keys) {
        const value = cellValue(item, key)
        if (literal(value) !== value) protectedCount++
      }
  }
  return {
    ...include,
    title: visible,
    cards,
    filename:
      safe + (quiz ? ' - 课堂测验' + (options.answers ? '（含答案）' : '') : '') + formats[kind].ext,
    answers: quiz && options.answers,
    lines: [1, 2, 3, 5].includes(options.lines) ? options.lines : 2,
    protectedCount,
  }
}

export async function yieldToScreen(signal: AbortSignal) {
  signal.throwIfAborted()
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  signal.throwIfAborted()
}

export async function render(file: Plan, signal: AbortSignal, step: Step) {
  signal.throwIfAborted()
  step('正在生成 ' + formats[file.kind].label)
  await yieldToScreen(signal)
  let bytes: Uint8Array
  if (file.kind === 'xlsx') bytes = await (await import('./excel')).workbook(file, signal, step)
  else if (file.kind === 'docx') bytes = await (await import('./quiz')).quiz(file, signal, step)
  else {
    const text =
      file.kind === 'json'
        ? serialize(file.title, file.cards, file)
        : asText(file.cards, file, file.kind === 'tsv' ? '\t' : ',')
    bytes = new TextEncoder().encode(text)
  }
  signal.throwIfAborted()
  return { name: file.filename, mime: formats[file.kind].mime, bytes }
}
