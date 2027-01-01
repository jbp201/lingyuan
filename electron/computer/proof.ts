import { actions, type ActionRecord, type CheckOptions, type Operation } from '../../src/computer/contracts'
import { signals } from '../../src/computer/limits'
import type { NativeReply } from './process'

export type Step = CheckOptions & { action: Operation | 'point' }
export function expected(item: Step) {
  const op = item.action
  if (item.expect)
    return (
      '核准后只核对标出的原文字控件是否新显示' +
      signals[item.expect] +
      '。仅返回是否核实，不能证明业务已办妥。'
    )
  if (op === 'toggle') return '核对是否切换勾选状态。'
  if (op === 'select') return '核对是否已选中。'
  if (op === 'expand' || op === 'collapse') return '核对是否已' + actions[op] + '。'
  if (op.startsWith('scroll_'))
    return '滚动一次（' + (item.amount === 'small' ? '小步' : '整页') + '），核对方向和前后百分比。'
  if (op === 'set_value') return '不读取输入框的原文或新值。请手动核对填写结果。'
  return '只确认动作已送达，实际结果须另行核对。'
}

const ordinal = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100

/** Only numbers and a fixed, opt-in yes/no signal are accepted after
 * approval. Never relay arbitrary provider text from the new UI. */
export function receipt(step: number, item: Step, proof?: NativeReply['check']): ActionRecord {
  const operation = item.action
  function outcome(verdict: ActionRecord['verdict'], detail: string): ActionRecord {
    return { step, operation, ...(item.amount === 'small' && { small: true }), verdict, detail }
  }
  const uncertain = () => outcome('unconfirmed', '未能核实控件的新状态，请先在目标窗口检查。')
  if (item.expect) {
    return proof?.appeared === true
      ? outcome('changed', '已在原控件核对到新提示，符合约定的' + signals[item.expect] + '。')
      : outcome('unconfirmed', '未能核实约定的新提示，请查看目标窗口。')
  }
  if (operation === 'set_value') return outcome('sent', '未读取输入框内容，填写结果请在目标窗口核对。')
  if (operation === 'point' || operation === 'invoke')
    return outcome('sent', '只取得动作回执，未核对结果提示。')
  const before = proof?.before,
    after = proof?.after
  if (!ordinal(before) || !ordinal(after)) return uncertain()
  if (operation.startsWith('scroll_')) {
    const vertical = operation === 'scroll_up' || operation === 'scroll_down'
    const increment = operation === 'scroll_down' || operation === 'scroll_right'
    const hit = increment ? after > before : after < before
    const edge =
      after === 0
        ? vertical
          ? '，已到顶部'
          : '，已到最左端'
        : after === 100
          ? vertical
            ? '，已到底部'
            : '，已到最右端'
          : ''
    const delta = (vertical ? '垂直' : '水平') + '位置 ' + before + '% → ' + after + '%' + edge + '。'
    if (after === before) return outcome('unchanged', delta + '未见移动，先核对当前位置。')
    return hit ? outcome('changed', delta) : outcome('unexpected', delta + '方向不符，请在目标窗口核对。')
  }
  const labels =
    operation === 'toggle'
      ? ['未勾选', '已勾选', '部分勾选']
      : operation === 'select'
        ? ['未选中', '已选中']
        : ['已收起', '已展开', '部分展开']
  const a = labels[before],
    b = labels[after]
  if (!a || !b) return uncertain()
  if (before === after) return outcome('unchanged', a + ' → ' + b + '，未见变化。')
  const matched = operation === 'toggle' ? after !== 2 : after === (operation === 'collapse' ? 0 : 1)
  return matched
    ? outcome('changed', a + ' → ' + b + '。')
    : outcome('unexpected', a + ' → ' + b + '，请核对目标状态。')
}
