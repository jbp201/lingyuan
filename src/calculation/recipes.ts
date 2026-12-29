import type { Line } from './math'
export const forms = [
  {
    name: '分组与增减',
    inputs: ['组数', '每组数量', '另加', '减去'],
    sample: ['5', '9', '3', '0'],
    expression: ([a, b, c, d]: string[]) =>
      a + ' × ' + b + (c !== '0' ? ' + ' + c : '') + (d !== '0' ? ' - ' + d : ''),
    unit: '人',
  },
  {
    name: '完成率',
    inputs: ['实际量', '目标量'],
    sample: ['771', '785'],
    expression: ([a, b]: string[]) => a + ' ÷ ' + b + ' × 100',
    unit: '%',
  },
  {
    name: '变化率',
    inputs: ['当前值', '基期值'],
    sample: ['135', '120'],
    expression: ([a, b]: string[]) => '(' + a + ' - ' + b + ') ÷ ' + b + ' × 100',
    unit: '%',
  },
  {
    name: '加权平均',
    inputs: ['数值一', '权重一', '数值二', '权重二'],
    sample: ['85', '4', '92', '6'],
    expression: ([a, b, c, d]: string[]) =>
      '(' + a + ' × ' + b + ' + ' + c + ' × ' + d + ') ÷ (' + b + ' + ' + d + ')',
    unit: '',
  },
  {
    name: '差额',
    inputs: ['需要量', '现有量'],
    sample: ['91', '85'],
    expression: ([a, b]: string[]) => a + ' - ' + b,
    unit: '',
  },
  {
    name: '折后合计',
    inputs: ['标价', '数量', '优惠百分比'],
    sample: ['25', '4', '15'],
    expression: ([a, b, c]: string[]) => a + ' × ' + b + ' × (1 - ' + c + '%)',
    unit: '元',
  },
]
export function fromParts(i: number, parts: string[], unit: string): Line {
  const values = parts.map((v) => v.trim())
  if (values.some((r) => !/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(r)))
    throw Error('请填写所有数字，不需要输入单位。')
  const form = forms[i]
  if (i === 0 && values.some((v) => Number(v) < 0)) throw Error('分组数量请填非负数，减少量放在「减去」。')
  if (i === 1 && Number(values[1]) <= 0) throw Error('目标量应大于零。')
  if (i === 2 && Number(values[1]) <= 0) throw Error('请用正数作基期值。负数或零基期可改用差额。')
  if (
    i === 3 &&
    (Number(values[1]) < 0 || Number(values[3]) < 0 || Number(values[1]) + Number(values[3]) === 0)
  )
    throw Error('两项权重需要非负，合计大于零。')
  if (i === 5 && (Number(values[2]) < 0 || Number(values[2]) > 100))
    throw Error('优惠百分比请填写 0 到 100。')
  const safe = values.map((v) => (/^[+-]/.test(v) ? '(' + v + ')' : v))
  return { expression: form.expression(safe), unit: unit.trim(), label: form.name }
}
