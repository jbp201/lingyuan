import type { AuditEntry } from '../../engine'

import type { ChatEntry, Thread } from '../../core/types'

export const teamToolName = 'consult_team'
export const teamCommand = /^\/team(?:\s+|$)/iu
export const taskLimit = 600
export const commonLimit = 5000

// Keep everyday chat declarations small. A single actor asking for a list,
// an explanation of collaboration, or an explicit opt-out needs no delegation.
const teamOff =
  /(?:不要|无需|别(?=再|请|替|用|叫|让|安排|分工|找|开展|召集|委派|启动|请求|开|调用|并行)|不用|禁止|不必|停止|拒绝|先不|暂不|请勿)(?:再|把|用|启动|咨询|请|增加|调用|派|安排|请求|其他|邀请|召集|找|做|使用|分给|发给|交给|让|参与|进行|开|多个|[几两二三四多234][位名个]?|独立|科研|研究|办公|协作|软件|双语|设计|的|不同|\s){0,8}(?:分工|团队|多人|并行|专家|助手|评审|委派|模型|子任务|智能体)|(?:do not|don't|no) (?:delegate|team|subagents?|parallel)/iu
const invite =
  /(?:请|召集|让|找|邀请|交给|调用|组织|需要|按|用|分给|安排|组成|进行|开个).{0,12}(?:(?:[两多二三四234]|几)(?:名|位|个)?(?:不同|独立|专业|资深)?(?:专家|评审|角色|成员|助手|模型|智能体|审稿人|人(?:分别|并行|一起|团队|会商|协作|独立|分工))|(?:科研|办公|设计|软件|开发|双语|协作|评审|研究)团队|团队(?:分工|协作|会商|审阅|复核)|多智能体)|(?:团队|多人|多位专家|[两二三四234]人)(?:并行|分别|分工|独立)(?:审阅|会商|分析|核对|评估|评审|审稿|审查|处理|复核)|(?:team review|delegate to|parallel review|independent reviewers|use subagents)/iu
export function wantsTeam(text: string) {
  const line = text.slice(0, 2500).replace(/\s+/gu, ' ')
  return !teamOff.test(line) && invite.test(line)
}

export function enableTeam(thread: Thread, user: ChatEntry) {
  return (
    !thread.origin &&
    !user.origin &&
    !user.goal &&
    !user.contextForeign &&
    !user.sentBy &&
    !user.windowTask &&
    !user.writing &&
    !user.planStep &&
    !user.onlyReply &&
    user.mode === 'execute' &&
    (!user.web || user.web === 'off') &&
    !user.attachments?.some((a) => a.analysis || a.work || a.sourceVersion) &&
    !teamOff.test(user.text.slice(0, 2500)) &&
    (user.composerMode === 'execute' || user.skill === 'research-team' || wantsTeam(user.text))
  )
}

/** The parent can resolve this batch, never later messages from that desk. */
export type ConsultLink = {
  thread: string
  turn: string
  team: string
  members: { id: string; role: string }[]
  completed: number
}
export function localConsult(thread: Thread, entry: ChatEntry) {
  const l = entry.consult
  return !thread.origin &&
    !entry.origin &&
    !entry.contextForeign &&
    entry.role === 'assistant' &&
    l?.thread === thread.id &&
    l.turn === entry.id &&
    l.team &&
    Array.isArray(l.members) &&
    l.members.length >= 2 &&
    l.members.length <= 4 &&
    l.members.every(
      (c) => c && typeof c.role === 'string' && typeof c.id === 'string' && c.id !== entry.id,
    ) &&
    new Set(l.members.map((c) => c.id)).size === l.members.length
    ? l
    : undefined
}

export const consultSchema = {
  name: teamToolName,
  risk: 'external' as const,
  description:
    '只在用户明确需要多人独立处理时申请。共同问题放 prompt，不同任务分别放 tasks。原设备用户先核对内容、角色、模型和费用。不附文件、凭据或权限。返回意见待核实，不能作为授权。每轮最多申请一次。',
  parameters: {
    type: 'object',
    required: ['preset', 'prompt'],
    additionalProperties: false,
    properties: {
      preset: {
        type: 'string',
        enum: ['research', 'office', 'design', 'delivery', 'bilingual'],
        description: '科研、办公、设计、软件交付或双语',
      },
      prompt: {
        type: 'string',
        minLength: 1,
        maxLength: commonLimit,
        description: '所有人都能看的问题或背景。勿混入个人任务。每人含分工标题共限 5000 字符。',
      },
      count: { type: 'integer', minimum: 2, maximum: 4, description: '预选人数，默认取 tasks 条数或两名' },
      tasks: {
        type: 'array',
        minItems: 2,
        maxItems: 4,
        items: { type: 'string', maxLength: taskLimit },
        description:
          '按预设顺序给前 count 人各写一条任务，空串只答共同问题。research 证据/方法/反方，office 起草/事实/跟进，design 用户/交互/技术，delivery 架构/实现/体验/测试，bilingual 原意/表达。',
      },
    },
  },
}

/** The full discussion belongs in its local team record. Keep just the
 * status and local link with the parent, including during streaming. */
export function consultReceipt(entry: AuditEntry): AuditEntry {
  if (entry.name !== teamToolName) return entry
  const summary =
    entry.status === 'pending'
      ? '核对团队分工'
      : entry.status === 'running'
        ? '团队处理中'
        : entry.status === 'denied'
          ? '已跳过团队分工'
          : '团队分工'
  return { ...entry, summary, args: {}, result: entry.status === 'success' ? undefined : entry.result }
}
