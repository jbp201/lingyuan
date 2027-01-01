import type { Control, WindowLevel, Operation, CheckOptions, SignalKind } from './contracts'
export const levels: Record<WindowLevel, string> = { full: '逐步操作', form: '仅填表', view: '仅查看' }
export const explains: Record<WindowLevel, string> = {
  full: '可申请读取、填写、点击、展开和滚动。每次都要你批准。',
  form: '可申请读取和填写普通输入框、复选框和单选项。同页可合并最多 4 项，不能点击提交。应用自身仍可能自动保存。',
  view: '只可申请读取可见控件。不能填写、点击或滚动。',
}
export const signals: Record<SignalKind, string> = {
  saved: '“已保存”“保存成功”或“Saved”',
  exported: '“导出完成”“导出成功”或“Exported”',
  completed: '“已完成”“操作完成”或“Completed”',
}
export function validLevel(value: unknown): value is WindowLevel {
  return value === 'view' || value === 'form' || value === 'full'
}
export function narrower(before: WindowLevel, after: WindowLevel) {
  return (
    (before === 'full' && (after === 'view' || after === 'form')) || (before === 'form' && after === 'view')
  )
}
export function permits(level: WindowLevel, op: Operation | 'point', kind?: string) {
  if (level === 'full') return true
  if (level !== 'form') return false
  const field = op === 'set_value' ? '输入框' : op === 'toggle' ? '复选框' : op === 'select' ? '单选项' : ''
  return !!field && (kind === undefined || kind === field)
}
export function scopedControls(level: WindowLevel, items: Control[]) {
  return items.map((c) => ({ ...c, actions: c.actions.filter((op) => permits(level, op, c.kind)) }))
}
export function checks(op: string, args: CheckOptions): CheckOptions {
  const { amount, expect, checkStatus } = args
  if (amount !== undefined) {
    if (!op.startsWith('scroll_') || (amount !== 'small' && amount !== 'page'))
      throw Error('只有滚动动作可设置 small 或 page。')
  }
  if (expect !== undefined || checkStatus !== undefined) {
    if (
      (op !== 'invoke' && op !== 'point') ||
      typeof expect !== 'string' ||
      !Object.hasOwn(signals, expect) ||
      typeof checkStatus !== 'string' ||
      !/^c[a-f0-9]{14}$/.test(checkStatus)
    )
      throw Error('核对提示只用于点击，须同时指定已确认的文字或状态栏编号与一种固定提示。')
    return { expect, checkStatus }
  }
  return amount ? { amount } : {}
}
