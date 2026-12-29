import type { Skill } from '../core/types'
import type { LocalText } from '../materials/text'
import { emptyPart, products, stepMode, type Product, type WorkPlan } from '../plans/state'
import { profiles, outputFor } from './specialists'

export type Format = Exclude<Product, 'code' | 'run'>
export type Brief = {
  topic: string
  audience: string
  focus: string
  constraints: string
  spec: Format[]
  check: boolean
}
type Hints = [audience: string, focus: string, requirements: string, review: string]

const hints: Record<string, Hints> = {
  科研: [
    '导师、答辩组、期刊读者…',
    '研究问题、样本、方法或正在修改的章节',
    '字数、引用方式、学校要求…',
    '原句、数据与推断分开，找不到来源时标为待核。',
  ],
  数据: [
    '数据使用者和决策场景',
    '来源表、统计口径、字段和单位',
    '期间、精度、空值与去重规则…',
    '保留原始单位、核对合计，不把缺失值直接当作零。',
  ],
  办公: [
    '收件人或使用这份材料的同事',
    '事项、负责人、时间、地点和已有决定',
    '文体、长度、模板、截止时间…',
    '人名、数字、日期和责任分工与材料一致，未决定的内容单列。',
  ],
  开发: [
    '使用者、开发者或联调方',
    '运行环境、当前行为和目标行为',
    '框架、可变更范围、兼容要求…',
    '只写有依据的路径和行为，未运行的验证单列。',
  ],
  创意: [
    '观众、玩家、展示场合…',
    '主题、风格、构图和要保留的细节',
    '时长、尺度、材质、交付平台…',
    '作品保持原创，核对关键限制和可编辑部件。',
  ],
  学习: [
    '学习阶段、已有基础…',
    '学习目标、教材范围和容易出错的点',
    '时长、题量、评分或难度要求…',
    '解法可复核，区分已知条件和新增假设。',
  ],
  生活: [
    '希望与谁一起使用…',
    '场景、个人偏好和已知条件',
    '时间、精力和不能改变的条件…',
    '标明仍需本人确认的信息，不代替现实决定。',
  ],
  default: [
    '使用者、场景…',
    '已有材料和关键事实',
    '格式、范围、长度或交付要求…',
    '符合要求，保留未核实的信息。',
  ],
}
const personal: Record<string, Hints> = {
  'research-team': [
    '学院、研究组或导师',
    '研究对象、已有证据、准备采用的方法',
    '篇幅、研究周期、学校要求、引文标准…',
    '区分研究假设与文献支持，列出证据缺口和可检验的问题。',
  ],
  'game-modeler': [
    '目标平台、引擎或展示用途',
    '主体、轮廓、相机方向和场景比例',
    '面数预算、材质、可动部件、比例…',
    '模型层级清晰，部件落点合理，不把未完成的资源写成已导出。',
  ],
  fortune: [
    '希望的讲述风格，例如轻松或古典',
    '愿望、节气或想讨论的意象，避免提供身份资料',
    '感兴趣的传统、希望避开的话题…',
    '只作传统文化娱乐，分开象征解释与现实建议，不作确定预测。',
  ],
  'advisor-log': [
    '课题组或修改稿的读者',
    '导师反馈的日期、批次、版本关系',
    '希望保留的列、修改时限、追踪方式…',
    '意见原话与行动项有明确对应，未核实的修改不标完成。',
  ],
  'thesis-zh': [
    '论文方向与目标读者',
    '当前章节的主张、依据和上下文',
    '行文要求、字数、术语、需原样保留的引文…',
    '保留引文编号，避免夸大因果和结论适用范围。',
  ],
  'roster-check': [
    '接收名单的团队',
    '基准表、对照表、唯一标识或列名',
    '重复项处理、前导零、隐私字段…',
    '不按同名合并个人，精确匹配、疑似和未匹配分别列出。',
  ],
  'edition-diff': [
    '审核部门或执行团队',
    '旧版、新版的文件名和重点比较范围',
    '不需要比较的变化、需要提醒的事项…',
    '版本关系明确，改写前后均有原文位置。',
  ],
  'usage-review': [
    '课题组或项目负责人',
    '分析期间、报表口径和关心的分组',
    '只附匿名报表，避免提供令牌或访问凭证…',
    '同一笔额度不重复汇总，缺报项和退款单列。',
  ],
  'commit-note': [
    '团队采用的提交风格',
    '已暂存的范围、变更动机和验证证据',
    '标题长度、语言、关联任务编号…',
    '区分暂存与工作区内容，不能宣称已经提交或推送。',
  ],
  'oral-exam': [
    '课程层次与考试语言',
    '口试范围和想加强的概念',
    '总轮数、每题用时、评分方式…',
    '一次只提出一道题，等待本人回答。',
  ],
}
export function fieldsFor(skill: Skill) {
  const key = profiles.get(skill.id)?.[0] ?? skill.id
  return (
    (!skill.source && Object.hasOwn(personal, key) ? personal[key] : undefined) ||
    (Object.hasOwn(hints, skill.group) ? hints[skill.group] : hints.default)
  )
}
export const formats: Format[] = [
  'answer',
  'document',
  'sheet',
  'slides',
  'note',
  'inspect',
  'bibliography',
  'schedule',
  'board',
  'scene',
  'study',
]
export function defaultBrief(skill: Skill): Brief {
  const primary = outputFor(skill.id) as Format
  return {
    topic: '',
    audience: '',
    focus: '',
    constraints: '',
    spec: [primary],
    check: !['answer', 'inspect', 'bibliography'].includes(primary),
  }
}
const names: Record<Format, string> = {
  answer: '整理结论',
  inspect: '核对依据',
  document: '起草文稿',
  sheet: '建立工作簿',
  slides: '制作演示',
  note: '保存资料笔记',
  schedule: '安排日程',
  bibliography: '检索候选题录',
  board: '组织图解白板',
  scene: '搭建三维场景',
  study: '制作学习卡组',
}
const deliverers: Partial<Record<Format, string>> = {
  sheet: 'spreadsheet',
  slides: 'slides',
  schedule: 'planner',
  bibliography: 'evidence',
  board: 'visualize',
  scene: 'game-modeler',
  study: '_ly_card-coach',
}
const outputDirections: Record<Format, string> = {
  answer: '直接在对话中给出清楚的文字答复。',
  inspect: '仅用已有材料和可用的只读工具核对，说明已核对范围与未核项。',
  document: '用创建作品工具整理为可编辑的 Word 文稿，标题与段落层次清楚。',
  sheet: '用创建作品工具整理为可编辑的 Excel 工作簿，列名、格式、数字与空值处理一致。',
  slides: '用创建作品工具制作可编辑的演示文稿，每页一个主题，讲者备注和可见文字分开。',
  note: '将需要保留的内容整理成一份本机资料笔记，使用保存笔记工具。',
  schedule: '按事实梳理时间、负责人和完成条件，先核对日期，再使用日程工具提交待办。',
  bibliography: '用题录检索工具查找候选记录，列出检索式、匹配理由与可核验的题录信息。',
  board: '用白板工具建立有明确关系和分区的可编辑图解。',
  scene: '用三维场景工具创建可以进一步调整的原创模型场景。',
  study:
    '使用 create_study_cards 提交一组可以自测的问答卡。每张只考一个重点，提取原话时核对原句和材料编号。没有明确根据时只说明缺口。',
}
function taskText(form: Brief) {
  return [
    form.topic.trim(),
    form.audience.trim() && '使用场景　' + form.audience.trim(),
    form.focus.trim() && '材料与重点　' + form.focus.trim(),
    form.constraints.trim() && '交付要求　' + form.constraints.trim(),
  ]
    .filter(Boolean)
    .join('\n')
}
export function toDraft(skill: Skill, form: Brief) {
  return {
    text: [
      taskText(form),
      form.check && !form.spec.includes('inspect')
        ? '先梳理已知事实、冲突和缺口，缺失的关键信息请先确认。'
        : '',
      ...form.spec.map((item, i) => (form.spec.length > 1 ? i + 1 + '. ' : '') + outputDirections[item]),
      '核对要点　' + fieldsFor(skill)[3],
      skill.id === 'fortune' ? '按民俗文化娱乐处理，不用这些内容替代现实决定。' : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    mode: form.spec.some((p) => stepMode(p) === 'execute')
      ? ('execute' as const)
      : form.spec.includes('inspect')
        ? ('plan' as const)
        : ('chat' as const),
  }
}
export function toPlan(skill: Skill, form: Brief, materials: LocalText[]): WorkPlan {
  const description = taskText(form)
  const first = form.check && !form.spec.includes('inspect')
  const result: WorkPlan = {
    title: form.topic.trim().replace(/\s+/g, ' ').slice(0, 74) || skill.name,
    goal: form.topic.trim(),
    updated: Date.now(),
    createdBy: 'user',
    materials,
    steps: first
      ? [
          {
            ...emptyPart(),
            title: '核对材料与要求',
            task:
              description +
              '\n只作材料核对，不生成成品。先简要列出已知事实、缺口和可能冲突，优先指出会影响交付的问题。通常控制在 300 字内，不重复抄录输入表格。',
            role: skill.id,
            product: 'inspect',
            pauseAfter: true,
            check: '未确定信息单列，说明已有材料的范围。',
          },
        ]
      : [],
  }
  const key = fieldsFor(skill)[3]
  for (const [i, item] of form.spec.entries()) {
    const role = i ? (deliverers[item] ?? skill.id) : skill.id
    const prefix = result.steps.length ? '结合已有步骤的实际结果，' : ''
    result.steps.push({
      ...emptyPart(),
      role,
      product: item,
      title: names[item],
      task: description + '\n' + prefix + outputDirections[item],
      check:
        key +
        (item === 'answer' || item === 'inspect' ? '' : ' 核对「' + products[item] + '」的实际工具回执。'),
    })
  }
  return result
}
