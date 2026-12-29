import type { Tool, ToolArgs } from '../engine'
import {
  codeProduct,
  isProduct,
  maxParts,
  officeProduct,
  operations,
  products,
  type PlanLink,
  type Product,
  type WorkPlan,
} from './state'

export const planInstruction =
  '用户需要可执行的多步方案、工作安排或跨工具交付时，核实目标后调用一次 draft_plan，给出可以逐步执行的清单。要交付的每份作品单列一步，并写出输入、要求和可检查的成果。缺少关键条件可先用 ask_user 询问。简单问题直接回答。计划只是一份草案，未执行任何步骤。'

const enabled = (code: boolean) =>
  Object.entries(products).filter(([k]) => code || !codeProduct(k as Product))
const text = (maxLength: number) => ({ type: 'string', maxLength, minLength: 1 })
const clean = (t: unknown) => String(t ?? '').trim()

export function planTool(code: boolean, receive: (p: WorkPlan) => void): Tool {
  const allowed = enabled(code)
  let saved = false
  return {
    name: 'draft_plan',
    risk: 'read',
    description:
      '将待办步骤写进本次回答的计划卡，仅供用户编辑和决定是否执行。交付类型为' +
      allowed.map(([k, v]) => k + '=' + v).join('，') +
      '。每步只指定一种成果。不要把生成文稿写成文字答复。',
    parameters: {
      type: 'object',
      properties: {
        title: text(100),
        goal: text(450),
        steps: {
          type: 'array',
          minItems: 2,
          maxItems: maxParts,
          items: {
            type: 'object',
            properties: {
              title: text(80),
              task: { ...text(1200), description: '可独立理解的要求。说明材料与需参考的上一步成果。' },
              product: { type: 'string', enum: allowed.map(([k]) => k) },
              check: { ...text(260), description: '这一步如何核对结果' },
            },
            required: ['title', 'task', 'product', 'check'],
            additionalProperties: false,
          },
        },
      },
      required: ['title', 'goal', 'steps'],
      additionalProperties: false,
    },
    async prepare(args) {
      return { summary: '列出任务计划 · ' + clean(args.title) }
    },
    async execute(args, ctx) {
      if (saved) return { text: '计划已列出，请直接给出简短说明。', ok: false }
      const title = clean(args.title),
        goal = clean(args.goal)
      const steps = (args.steps as ToolArgs[]).map((s) => {
        if (
          !clean(s.title) ||
          !clean(s.task) ||
          !clean(s.check) ||
          !isProduct(s.product) ||
          (!code && codeProduct(s.product))
        )
          throw new Error('请补全步骤、核对要求和交付类型。')
        return {
          id: crypto.randomUUID(),
          title: clean(s.title),
          task: clean(s.task),
          check: clean(s.check),
          product: s.product,
        }
      })
      if (!title || !goal) throw new Error('请说明计划标题和目标。')
      ctx.signal.throwIfAborted()
      receive({ title, goal, steps, createdBy: 'assistant', updated: Date.now() })
      saved = true
      return {
        text:
          '已在回答中列出 ' +
          steps.length +
          ' 个待执行步骤。请简述目标和关键选择，用户核对后可点击执行。没有创建或修改实际文件。',
        reference: 'plan:' + ctx.runId,
      }
    },
  }
}

export function toolsForStep(tools: Tool[], link: PlanLink, checkingMaterial = false): Tool[] {
  const product = link.product
  if (product === 'answer') return []
  const expected = product === 'inspect' ? undefined : operations[product]
  const subset = tools.filter((tool) => {
    if (tool.name === expected) return true
    if (tool.risk !== 'read') return false
    if (tool.name === 'query_tasks')
      return product === 'schedule' || (product === 'inspect' && !checkingMaterial)
    return (
      product === 'inspect' ||
      codeProduct(product) ||
      ['ask_user', 'local_time', 'calculate'].includes(tool.name)
    )
  })
  if (expected && !subset.some((t) => t.name === expected))
    throw new Error('当前没有可用的「' + products[product] + '」工具，请核对原代码项目或调整计划。')
  if (!officeProduct(product)) return subset
  return subset.map((tool) => {
    if (tool.name !== 'create_work') return tool
    const properties = tool.parameters.properties as ToolArgs
    return {
      ...tool,
      parameters: {
        ...tool.parameters,
        properties: { ...properties, kind: { type: 'string', enum: [product] } },
      },
    }
  })
}
export const forStep = (link: PlanLink) =>
  '本次只处理已选计划的第 ' +
  (link.index + 1) +
  ' 步《' +
  link.title +
  '》。本步交付为' +
  products[link.product] +
  '，不可擅自继续之后的步骤。需要写入时，直接调用指定工具提交完整提案，灵元会在实际执行前弹出审批卡。不要在聊天正文中另行征求同意。不得重复创建，若被拒绝就停止该项。最终答复简要说明已确认结果、待核事项和下一步所需的信息。' +
  (officeProduct(link.product)
    ? '本步必须用 create_work 提交 kind=' +
      link.product +
      ' 的完整内容。表格请用一张带表头的制表符表格，每行重复必要的共同字段。'
    : '')
