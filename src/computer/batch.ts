/** A form has its own payload and local approval. It is never interpreted
 * as a list of ordinary computer_act commands. */
export const formMarker = '本次只填写核对卡中选中的普通表单项。'
export const fieldLimit = 160
export type Field =
  | { control: string; action: 'set_value'; text: string }
  | { control: string; action: 'set_checked'; checked: boolean }
  | { control: string; action: 'select' }
export type FormIntent = { action: 'fill_form'; fields: Field[] }
export type FieldCard = {
  control: string
  target: string
  position: string
  change: string
}
export type FormPreview = {
  nonce: string
  window: string
  rows: FieldCard[]
  expiresAt: number
}
export type Choice = { nonce: string; controls: string[] }
export const marks = {
  waiting: '等待执行',
  working: '正在核对',
  excluded: '未勾选，未执行',
  sent: '替换已送达，未读回文字',
  verified: '已核对目标状态',
  satisfied: '已符合，无需改变',
  blocked: '核对未通过，未执行',
  uncertain: '结果未确认，请在窗口检查',
  notRun: '已停止，未执行',
} as const
export type Mark = keyof typeof marks
export const stopReasons = {
  changed: '窗口、字段或布局已变化。',
  focus: '目标窗口的焦点或可见性已变化。',
  ambiguous: '有字段无法唯一识别。',
  restricted: '检测到受保护的内容。',
  expired: '时间或授权范围已变化。',
  stopped: '已停止本机请求。',
  unknown: '未能确认最后一次操作。',
}
export type FormStop = keyof typeof stopReasons
export type Progress = { runId: string; callId: string; nonce: string; marks: Mark[]; reason?: FormStop }

const only = (row: object, keys: string[]) => Object.keys(row).every((k) => keys.includes(k))
export function formIntent(value: unknown): FormIntent {
  const invalid = () =>
    Error('请指定同一页 2 至 4 个不同的普通字段。仅支持文本替换、明确勾选状态和一个单选项。')
  if (
    !value ||
    typeof value !== 'object' ||
    !only(value, ['action', 'fields']) ||
    !('action' in value) ||
    value.action !== 'fill_form' ||
    !('fields' in value) ||
    !Array.isArray(value.fields) ||
    value.fields.length < 2 ||
    value.fields.length > 4
  )
    throw invalid()
  const seen = new Set<string>()
  let radio = false
  const fields = Array.from(value.fields, (item): Field => {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      typeof item.control !== 'string' ||
      !/^c[a-f0-9]{14}$/.test(item.control) ||
      seen.has(item.control)
    )
      throw invalid()
    const { action, control } = item
    seen.add(control)
    if (action === 'set_value' && only(item, ['action', 'control', 'text'])) {
      const text = item.text
      if (
        typeof text !== 'string' ||
        !text.trim() ||
        text.length > fieldLimit ||
        /[\p{Cc}\p{Cs}\p{Cf}\u2028\u2029]/u.test(text)
      )
        throw Error('同页填写只接受不含控制字符的单行文字，每项最多 160 个字符。')
      return { control, action, text }
    }
    if (
      action === 'set_checked' &&
      only(item, ['action', 'control', 'checked']) &&
      typeof item.checked === 'boolean'
    )
      return { control, action, checked: item.checked }
    if (action === 'select' && only(item, ['action', 'control']) && !radio) {
      radio = true
      return { control, action }
    }
    throw invalid()
  })
  return { action: 'fill_form', fields }
}

export function effect(row: Field, state: string) {
  if (row.action === 'set_value') return '替换全部文字为 ' + JSON.stringify(row.text)
  if (row.action === 'set_checked') {
    if (row.checked === (state === '已勾选')) return row.checked ? '保持勾选' : '保持未勾选'
    return row.checked ? '设为勾选' : '取消勾选'
  }
  return '选中此项（同组原选择可能取消）'
}

export function finishMarks(rows: Mark[]): Mark[] {
  return rows.map((mark) => (mark === 'waiting' ? 'notRun' : mark === 'working' ? 'uncertain' : mark))
}
