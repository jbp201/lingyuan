import type { Tool } from '../engine'

export const arithmeticTool: Tool = {
  name: 'calculate',
  description:
    '本机算式核算，无需联网。计算数量、比率、合计、增长率等时先使用这个工具。接受数字与 +-*/^% 括号，以及 SUM、AVERAGE、MIN、MAX、ROUND、ABS、SQRT 等函数。单位写在说明中，不能用代码、文字或表格引用。按输入逐项返回。',
  risk: 'read',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 12,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'expression'],
          properties: {
            label: {
              type: 'string',
              minLength: 1,
              maxLength: 55,
              description: '运算含义和单位，不写个人身份信息',
            },
            expression: {
              type: 'string',
              minLength: 1,
              maxLength: 500,
              description: '纯数值算式，例如 (135-120)/120*100',
            },
          },
        },
      },
    },
  },
  async prepare(args) {
    const list = args.items as unknown[]
    return { summary: '本机核算 · ' + list.length + ' 个算式' }
  },
  async execute(args, ctx) {
    const { lineText } = await import('./math')
    ctx.signal.throwIfAborted()
    const lines = args.items as { label: string; expression: string }[]
    let ok = true
    const values = lines.map((item, i) => {
      try {
        return i + 1 + '. ' + lineText(item)
      } catch (e) {
        ok = false
        return i + 1 + '. 本项未计算。' + (e instanceof Error ? e.message : '请检查算式。')
      }
    })
    return { text: values.join('\n'), ok }
  },
}
