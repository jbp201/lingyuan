import { randomUUID } from 'node:crypto'
import type { Control, ActionRecord, Operation } from '../../src/computer/contracts'
import {
  effect,
  finishMarks,
  marks,
  type Choice,
  type Field,
  type FormPreview,
  type FormStop,
  type Mark,
} from '../../src/computer/batch'
import type { ApprovedPage } from './form'
import type { NativeReply } from './process'

type Host = {
  canContinue: () => boolean
  publish: (list: Mark[], reason?: FormStop) => void
  request: (index: number, selected?: number[]) => Promise<NativeReply>
  record: (entry: Omit<ActionRecord, 'step'>) => void
}
const operation = (field: Field): Operation => (field.action === 'set_checked' ? 'toggle' : field.action)
function reason(code: string, states: Mark[]): FormStop | undefined {
  if (!code) return
  if (code === 'private') return 'restricted'
  if (code === 'focus') return 'focus'
  if (code === 'expired') return 'expired'
  if (code === 'invalid') return 'ambiguous'
  if (code === 'lost' || states.includes('uncertain')) return 'unknown'
  return 'changed'
}

/** The approval binds a literal, ordered subset to this one native plan.
 * The renderer cannot supply an operation, value or replacement target here. */
export class FormBatch {
  readonly preview: FormPreview
  private selection?: number[]
  private readonly operations: Operation[]
  constructor(
    page: ApprovedPage,
    window: string,
    fields: Field[],
    controls: Control[] | undefined,
    expiresAt: number,
  ) {
    if (!controls || controls.length !== fields.length) throw Error('无法核实同一页的全部表单项。')
    const seen = new Set<string>()
    const rows = fields.map((field, i) => {
      const c = controls[i]
      page.confirmField(c, field)
      const key = c.name.normalize('NFKC').trim().toLowerCase()
      if (
        !key ||
        seen.has(key) ||
        c.name.endsWith('…') ||
        c.name.length > 96 ||
        (field.action === 'set_checked' && !['已勾选', '未勾选'].includes(c.state)) ||
        (field.action === 'select' && c.state !== '未选中')
      )
        throw Error('表单标签或状态不够明确，请重新观察后逐项核对。')
      seen.add(key)
      return {
        control: c.id,
        target: c.kind + ' · ' + JSON.stringify(c.name),
        position: c.id + ' · 左上 (' + c.x + ',' + c.y + ') · ' + c.width + '×' + c.height,
        change: effect(field, c.state),
      }
    })
    this.preview = { nonce: randomUUID(), window, rows, expiresAt }
    this.operations = fields.map(operation)
  }

  approve(selection?: Choice) {
    const { rows, nonce } = this.preview
    if (
      this.selection ||
      !selection ||
      selection.nonce !== nonce ||
      !Array.isArray(selection.controls) ||
      !selection.controls.length ||
      selection.controls.length > rows.length
    )
      return false
    const slots = Array.from(selection.controls, (id) => rows.findIndex((row) => row.control === id))
    if (slots.some((n, i) => n < 0 || (i > 0 && n <= slots[i - 1]))) return false
    this.selection = slots
    return true
  }

  async apply(host: Host) {
    if (!this.selection) throw Error('未收到本机逐项核对的范围。')
    const chosen = this.selection
    this.selection = undefined
    const list: Mark[] = this.operations.map((_, i) => (chosen.includes(i) ? 'waiting' : 'excluded'))
    let failure = ''
    const started = performance.now()
    for (const [cursor, index] of chosen.entries()) {
      if (cursor) await new Promise<void>((resolve) => setImmediate(resolve))
      if (!host.canContinue() || performance.now() - started >= 20000) {
        failure = 'expired'
        break
      }
      list[index] = 'working'
      host.publish([...list])
      if (!host.canContinue()) {
        list[index] = 'notRun'
        failure = 'expired'
        break
      }
      const op = this.operations[index]
      let reply: NativeReply
      try {
        reply = await host.request(index, cursor === 0 ? [...chosen] : undefined)
      } catch {
        list[index] = 'uncertain'
        failure = 'lost'
        break
      }
      const status = reply.formStatus
      if (reply.index !== index) {
        list[index] = 'uncertain'
        failure = 'lost'
        break
      }
      if (status === 'blocked' || status === 'uncertain') {
        list[index] = status
        failure = reply.failure || 'stale'
        break
      }
      const more = cursor + 1 < chosen.length
      if (
        !status ||
        reply.more !== more ||
        reply.failure ||
        !(op === 'set_value'
          ? status === 'sent'
          : status === 'verified' || (op === 'toggle' && status === 'satisfied'))
      ) {
        list[index] = 'uncertain'
        failure = 'lost'
        break
      }
      list[index] = status
      if (status !== 'satisfied')
        host.record({
          operation: op,
          subject: '表单第 ' + (index + 1) + ' 项 · ' + this.preview.rows[index].target,
          verdict: status === 'verified' ? 'changed' : 'sent',
          detail: marks[status] + '。',
        })
      host.publish([...list])
    }
    const final = finishMarks(list)
    host.publish(final, reason(failure, final))
    const text =
      '本页表单' +
      (failure ? '已中止' : '核对结束') +
      '。' +
      final.map((m, i) => i + 1 + ' ' + marks[m]).join('；') +
      '。不代表保存或提交完成。请用户核对，勿补做、重试或提交。'
    return { ok: !failure, text, failure }
  }
}
