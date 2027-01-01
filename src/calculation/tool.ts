import type { Tool } from '../engine'

export const arithmeticTool: Tool = {
  name: 'calculate',
  description:
    '本机数值核算。数量、比例、坐标等可合并为一次调用，最多 12 条独立算式，按顺序返回。支持 +-*/^%、括号、SUM、AVERAGE、MIN、MAX、ROUND、ABS、SQRT、POWER、PI()、LN、LOG、LOG10、EXP。SIN/COS/TAN 输入弧度，度数先用 RADIANS 转换。ASIN/ACOS/ATAN 和 Excel 顺序的 ATAN2(x,y) 返回弧度，可用 DEGREES 转为度。每项只需 label 和 expression，可选 unit 表示单位，不用代码、变量、表格引用或额外参数。',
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
            unit: {
              type: 'string',
              maxLength: 24,
              description: '可选的结果单位，只作显示。不会换算或更改精度。不要添加其他字段。',
            },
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
              description:
                '纯数值算式，例如 (135-120)/120*100、120*COS(RADIANS(30))、DEGREES(ATAN2(3,4))。ATAN2 先横坐标后纵坐标。',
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
    const lines = args.items as { label: string; expression: string; unit?: string }[]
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
