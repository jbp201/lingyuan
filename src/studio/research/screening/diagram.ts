import { type Project } from './model'
import type { Totals } from './counts'

type Fill = { type: 'rect'; x: number; y: number; w: number; h: number; color: string }
type Text = {
  type: 'text'
  x: number
  y: number
  w: number
  size: number
  value: string
  color: string
  bold: boolean
  right: boolean
}
export type Drawing = { w: number; h: number; items: (Fill | Text)[] }
const ink = '#173447',
  muted = '#496476',
  teal = '#006F66',
  white = '#FFFFFF',
  paper = '#E5F4F0',
  line = '#B7CFD0'
function fit(value: string, units: number) {
  let out = '',
    width = 0
  for (const ch of value.replace(/\s+/g, ' ')) {
    width += ch.charCodeAt(0) < 128 ? 0.68 : 1
    if (width > units - 1) return out + '…'
    out += ch
  }
  return out
}
export function diagram(p: Project, t: Totals): Drawing {
  const { a, b } = t,
    w = (210 * 72) / 25.4,
    h = (297 * 72) / 25.4
  const items: Drawing['items'] = []
  const rect = (x: number, y: number, w: number, h: number, color: string) =>
    items.push({ type: 'rect', x, y, w, h, color })
  const text = (
    value: string,
    x: number,
    y: number,
    w: number,
    size: number,
    color = ink,
    bold = false,
    right = false,
  ) => items.push({ type: 'text', x, y, w, size, color, bold, value, right })
  const section = (
    n: number,
    name: string,
    total: number,
    desc: string,
    side: string,
    sum: string,
    note: string,
    extra: string,
  ) => {
    const y = 127 + 94 * n,
      last = n === 4
    const bg = last ? teal : n === 0 ? ink : paper,
      fg = last || n === 0 ? white : ink
    rect(34, y, 253, 73, bg)
    text(name, 48, y + 12, 160, 15, fg, true)
    text(String(total), 210, y + 7, 63, 24, fg, true, true)
    text(desc, 48, y + 45, 222, 11, last || !n ? '#E2F2EF' : muted)
    if (!last) {
      rect(160, y + 73, 1.4, 19, teal)
      rect(156, y + 86, 9.4, 1.2, teal)
      rect(157.3, y + 87.2, 6.8, 1.2, teal)
      rect(158.6, y + 88.4, 4.2, 1.2, teal)
    }
    rect(287, y + 35, 28, 1.3, line)
    rect(315, y, 2, 73, line)
    text(side, 329, y + 3, 136, 13, ink, true)
    text(sum, 462, y + 1, 98, 17, last ? teal : ink, true, true)
    text(note, 329, y + 28, 228, 11, muted)
    text(extra, 329, y + 47, 228, 11, muted)
  }
  rect(34, 31, 5, 48, teal)
  text('文献筛选流程', 51, 28, 320, 24, ink, true)
  text(fit(p.pool.name, 38), 51, 65, 480, 12, muted)
  text(p.pool.demo ? '教学演练' : t.complete ? '筛选已记录' : '筛选中', 364, 34, 196, 13, teal, true, true)
  rect(34, 95, 526, 1.5, line)
  section(
    0,
    '选入本轮的题录',
    p.pool.records.length,
    `来自 ${p.pool.batches.length} 个来源批次`,
    '确认重复',
    String(t.duplicate.length),
    `待核对候选 ${t.suspects} 组`,
    '未经确认的记录仍保留',
  )
  section(
    1,
    '题名与摘要初筛范围',
    a.items.length,
    `已作判断 ${a.items.length - a.pending.length} 条`,
    '初筛排除',
    String(a.exclude.length),
    `未筛 ${a.pending.length}　待核实 ${a.hold.length}`,
    `未决分歧 ${a.conflicts.length}`,
  )
  section(
    2,
    '进入全文核对',
    a.pass.length,
    '按每条保留题录对应一份报告计',
    '未获取全文',
    String(b.missing.length),
    `待查全文 ${b.pending.length}`,
    `未决分歧 ${b.conflicts.length}`,
  )
  section(
    3,
    '已获取并记录',
    t.retrieved,
    '包括已获取后仍待核实的全文',
    '全文排除',
    String(b.exclude.length),
    `已获取待核实 ${b.hold.length}`,
    '每份排除报告记一个主要理由',
  )
  section(
    4,
    '当前纳入报告',
    b.pass.length,
    '仅计明确纳入且无未决分歧的报告',
    '关联研究',
    t.studies === undefined ? '待归组' : String(t.studies),
    `已填标识 ${t.groups.size} 个`,
    `尚有 ${t.unmapped} 份未填研究标识`,
  )
  text('全文排除的主要理由', 34, 602, 288, 14, ink, true)
  text(t.complete ? '' : '当前进度，仍有待核实项目', 304, 603, 256, 10, muted, false, true)
  rect(34, 627, 526, 1, line)
  if (!t.last.length) text('尚无全文排除记录。', 34, 641, 505, 12, muted)
  const checks = t.last.slice(0, 4)
  if (t.last.length > 4)
    checks.push([
      '其他 ' + (t.last.length - 4) + ' 类（合并展示）',
      t.last.slice(4).reduce((s, pair) => s + pair[1], 0),
    ])
  checks.forEach(([name, count], i) => {
    text(fit(name, 37), 36, 639 + i * 21, 448, 11.5, ink)
    text(String(count), 492, 639 + i * 21, 66, 11.5, teal, true, true)
  })
  rect(34, 753, 526, 1, line)
  text('本图以实际选入的题录为起点。入库前的检索命中与合并记录未计入。', 34, 766, 526, 10.5, muted)
  text('完整理由和分歧见筛选工作簿。请核对同一研究的多份报告后再报告研究数。', 34, 785, 526, 10.5, muted)
  text(
    p.pool.demo ? '仅供演练，均为模拟资料' : '供人工复核，未覆盖完整系统综述报告规范。',
    34,
    804,
    526,
    10,
    teal,
    true,
  )
  return { w, h, items }
}
