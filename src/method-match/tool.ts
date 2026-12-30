import type { Skill } from '../core/types'
import type { Tool } from '../engine'
import { rankSkills } from './rank'
import type { Method } from './choice'

export function selected(skill: Skill): Method {
  const { id, name, description, system, group, version, source } = skill
  return {
    id,
    name,
    description,
    system,
    group,
    version,
    origin: source === 'catalog' ? 'catalog' : 'builtin',
  }
}
export const instruction = (role: Method) =>
  [
    '本轮已按用户选择采用「' +
      role.name +
      '」的处理方法。用户指定的内容、交付格式、工具范围和权限始终优先。',
    role.system,
    '没有提供的工具不能假称已经使用。交付文件仍需对应的实际操作。',
  ].join('\n')

/** The tool owns a fixed, short snapshot of public role instructions.
 * It cannot read arbitrary paths, install a role, invoke it recursively,
 * add tools, switch the route or contact the catalogue service. */
function extension(pool: Method[], alive: () => boolean): Tool {
  let read = false
  const name = 'load_skill'
  return {
    name,
    risk: 'read',
    description:
      '仅在当前任务确实还需要第二种专业方法时，读取下列一项公开技能作为参考，一轮任务限一次。一般任务直接完成。不会新增工具权限。\n' +
      pool.map((s, i) => String(i + 1) + ' ' + s.name + '：' + s.description).join('\n'),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['choice'],
      properties: {
        choice: { type: 'integer', enum: pool.map((_, i) => i + 1), description: '本次清单的序号' },
      },
    },
    async prepare(args, ctx) {
      const method = pool[Number(args.choice) - 1]
      if (!alive() || !method) throw Error('本次技能清单已经失效。')
      if (read) throw Error('本轮已读取补充技能，请使用已有信息继续。')
      const text =
        '补充参考 · ' +
        method.name +
        '\n' +
        method.system +
        '\n按原任务和当前授权处理。请求文件时仍需实际交付，保留用户要求的文件格式。'
      if (ctx.outputChars !== undefined && text.length > ctx.outputChars)
        throw Error('剩余上下文放不下完整的补充技能，继续使用原有方法。')
      return { summary: '补充技能 · ' + method.name, prepared: { method, text } }
    },
    async execute(_, ctx) {
      ctx.signal.throwIfAborted()
      if (!alive() || read) throw Error('本次技能选择已结束。')
      const { method, text } = ctx.prepared as { method: Method; text: string }
      read = true
      return { text, reference: 'skill:' + method.id }
    },
  }
}
export function prepareMethods(pool: Skill[], text: string, extra: boolean, current: () => boolean) {
  const candidates = rankSkills(
    pool.filter((s) => s.name.length <= 80 && s.system.length <= 2400 && s.description.length <= 220),
    text,
    5,
  ).map(selected)
  const [primary, ...choices] = candidates
  if (!primary) return
  return {
    primary,
    prompt: instruction(primary),
    tool: extra && choices.length ? extension(choices, current) : undefined,
  }
}
