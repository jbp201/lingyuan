import { data, id } from '../core/app'
import type { Binding } from '../core/types'
import type { TeamMember, TeamMode, TeamPreset, TeamRecord } from './contracts'

type Definition = {
  title: string
  example: string
  members: [string, string, string][]
}
export const presets: Record<TeamPreset, Definition> = {
  research: {
    title: '科研团队',
    example: '评估这项研究能否回答核心问题，核对证据与方法，提出开题前最值得补做的一项验证。',
    members: [
      ['证据审阅', 'evidence', '核实材料中的原始论断和证据等级，标明来源位置及仍缺失的资料。'],
      ['方法审查', 'statistics', '评估研究设计、样本与测量是否支持推断，给出能排除替代解释的改进。'],
      ['反方评审', 'review', '以审稿人视角提出最强反例和可证伪的质疑，写清怎样的证据能改变结论。'],
    ],
  },
  design: {
    title: '设计评审',
    example: '为这个功能做一次设计评审。先找到最影响完成任务的问题，再给出桌面和手机都能验证的修改。',
    members: [
      ['用户研究', 'product', '沿用户的真实目标梳理阻力，说明证据来自哪里，优先找出会导致放弃的环节。'],
      ['交互与视觉', 'ui', '核对层级、操作顺序、文案和焦点，给出桌面与窄屏的具体改稿和验收条件。'],
      ['技术可行性', 'architecture', '从实现复杂度、性能、无障碍与异常恢复审查设计，列出取舍。'],
    ],
  },
  delivery: {
    title: '全栈交付',
    example: '将需求拆成能交付的最小版本，分别检查接口、实现、交互和回归风险，标出相互依赖。',
    members: [
      ['架构与接口', 'architecture', '给出接口、数据和兼容边界，明确需要上游确认的依赖。'],
      ['实现负责人', 'full-stack', '按最短可验证路径组织前后端改动，并给出关键实现或伪代码。'],
      ['用户体验', 'ui', '审查核心流程、移动端和空错误状态，提出可验收的界面改动。'],
      ['质量复核', 'debug', '列出最需要证伪的假设、最小复现和关键的回归场景。'],
    ],
  },
  office: {
    title: '办公复核',
    example: '把材料整理成一份能直接发送的工作通报，保留原始数字，核对承诺、负责人和时间。',
    members: [
      ['文稿起草', 'office-clerk', '先给收件人可直接采用的成稿，用占位符标出未知信息。'],
      ['事实复核', 'meeting', '核对决议、发言归属、人名、数字和截止时间，逐项给出依据。'],
      ['行动跟进', 'project', '按轻重缓急列行动项，明确需要确认的归属和完成条件。'],
    ],
  },
  bilingual: {
    title: '双语互校',
    example: '把原文译为自然准确的英文，核对关键术语、数字和语气，说明容易造成误读的表达。',
    members: [
      ['原意与术语', 'translate', '以忠实原文为先，给出完整译文和术语对照，标明一词多义的处理。'],
      ['表达与校对', 'academic', '独立给出目标语成稿，核对语气、限定条件、方向、单位及易被误译之处。'],
    ],
  },
}
export const letters = ['A', 'B', 'C', 'D']
export const mergeSeat = 'editor'
export const regularBinding = (list: Binding[], current: string) => list.find((row) => row.id === current)
export function roster(preset: TeamPreset, mode: TeamMode): TeamMember[] {
  const { bindings, activeBinding } = data()
  const first = regularBinding(bindings, activeBinding)
  const second =
    bindings.find((row) => row.route.model !== first?.route.model) ??
    bindings.find((row) => row.id !== first?.id)
  const roles =
    mode === 'roles'
      ? presets[preset].members
      : [
          ['', '', ''],
          ['', '', ''],
        ]
  return roles.map(([name, skill, focus], i) => ({
    id: id(),
    name,
    skill,
    focus,
    binding: mode === 'models' && i === 1 ? (second?.id ?? '') : (first?.id ?? ''),
  }))
}
export function fresh(preset: TeamPreset = 'research', mode: TeamMode = 'roles'): TeamRecord {
  const now = Date.now()
  return {
    id: id(),
    created: now,
    updated: now,
    preset,
    mode,
    prompt: '',
    members: roster(preset, mode),
    sharedSkill: '',
    thinking: data().thinking,
    maxTokens: 4096,
    attachments: [],
    calls: [],
    marks: [],
    drafts: {},
  }
}
export function duplicate(doc: TeamRecord) {
  const next = fresh(doc.preset, doc.mode)
  return {
    ...next,
    prompt: doc.prompt,
    sharedSkill: doc.sharedSkill,
    attachments: doc.attachments,
    maxTokens: doc.maxTokens,
    thinking: doc.thinking,
    members: doc.members.map((row) => ({ ...row, id: id() })),
  }
}
