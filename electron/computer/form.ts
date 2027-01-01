import type { Control, Intent, StepMap, Surface } from '../../src/computer/contracts'

// One accepted page within one local run. The helper independently checks
// elapsed time and the same form again before preparing and applying a step.
type Field = Extract<Intent, { control: string }>
type Write = Exclude<Intent, { action: 'observe' }>
type Entry = Omit<Control, 'name' | 'state'>
const eligible = (c: Entry, action: Field['action']) =>
  c.actions.includes(action) &&
  ((action === 'set_value' && c.kind === '输入框') ||
    (action === 'toggle' && c.kind === '复选框') ||
    (action === 'select' && c.kind === '单选项'))

export class ApprovedPage {
  private readonly entries: Entry[]
  private readonly width: number
  private readonly height: number
  private readonly end = performance.now() + 120_000
  private used = 0
  private allowed?: Set<string>

  get deadline() {
    return this.used ? this.end : Infinity
  }

  constructor(
    private readonly run: string,
    page: Surface,
  ) {
    this.width = page.width
    this.height = page.height
    this.entries = page.controls.map(({ id, x, y, width, height, kind, actions }) => ({
      id,
      x,
      y,
      width,
      height,
      kind,
      actions,
    }))
  }

  available(run: string, intent: Write) {
    if (this.run !== run) return false
    if (
      intent.checkStatus &&
      !this.entries.some(
        (c) =>
          c.id === intent.checkStatus && (c.kind === '文字' || c.kind === '状态栏') && !c.actions.length,
      )
    )
      return false
    // A single action after an ordinary observation keeps its original
    // semantics. Coordinates never address another item after this step.
    if (intent.action === 'point') return !this.allowed
    if (!this.allowed)
      return this.entries.some((c) => c.id === intent.control && c.actions.includes(intent.action))
    if (performance.now() >= this.end || !this.allowed.has(intent.control)) return false
    return this.entries.some((c) => c.id === intent.control && eligible(c, intent.action))
  }

  checked(control: Control | undefined, id: string) {
    const index = this.entries.findIndex((c) => c.id === id)
    const entry = this.entries[index]
    if (
      !entry ||
      !control ||
      control.id !== id ||
      entry.kind !== control.kind ||
      (entry.kind !== '文字' && entry.kind !== '状态栏') ||
      entry.actions.length ||
      entry.x !== control.x ||
      entry.y !== control.y ||
      entry.width !== control.width ||
      entry.height !== control.height
    )
      throw Error('核对位置已变化，请重新观察。')
    return index
  }

  locate(control: Control, x: number | undefined, y: number | undefined): StepMap {
    const selected = this.entries.findIndex((c) => c.id === control.id)
    const item = this.entries[selected]
    if (
      !item ||
      item.kind !== control.kind ||
      item.x !== control.x ||
      item.y !== control.y ||
      item.width !== control.width ||
      item.height !== control.height ||
      x === undefined ||
      y === undefined ||
      x < item.x ||
      y < item.y ||
      x >= item.x + item.width ||
      y >= item.y + item.height
    )
      throw Error('目标与上次允许的窗口位置不一致，请重新观察。')
    return {
      width: this.width,
      height: this.height,
      selected,
      x,
      y,
      step: this.used + 1,
      boxes: this.entries.map(({ x, y, width, height }) => ({ x, y, width, height })),
    }
  }

  remaining(action: Write['action'], used: number, unused?: readonly string[]) {
    const item = this.entries[used]
    if (
      !item ||
      !unused?.length ||
      action === 'point' ||
      !eligible(item, action) ||
      ++this.used >= 4 ||
      performance.now() >= this.end
    )
      return []
    // Never introduce new controls, or re-enable one consumed earlier.
    const ids = this.entries
      .filter(
        (c) =>
          c.id !== item.id &&
          (!this.allowed || this.allowed.has(c.id)) &&
          unused.includes(c.id) &&
          c.actions.some((a) => eligible(c, a)),
      )
      .map((c) => c.id)
    this.allowed = new Set(ids)
    return ids
  }
}
