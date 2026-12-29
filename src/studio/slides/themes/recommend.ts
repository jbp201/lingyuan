import type { SlideTheme } from '../../model'
import { themes } from '../format'
import { designIds, type CollectionId } from './catalog'

const academic =
  /论文|学术|答辩|研究|科研|论证|文献|实验报告|课题|期刊|开题|学会|学位|研讨会|调研报告|thesis|research|defen[cs]e/i
const team =
  /复盘|经营|团队|业务|交付|销售|月报|年报|周报|季度|业绩|成本|预算|绩效|目标达成|回款|董事会|项目进度|汇报|retrospective|review|business/i
const product =
  /产品|发布会|演示发布|产品演示|技术|开发者|软件|工程|网络|工具链|人工智能|新功能|算法|迭代|编程|数码|product|launch|devops|\bai\b/i
const teaching =
  /课堂|教学|新生|学生|课程|校园|教案|培训|入门|初中|小学|高中|大一|学习|科普|讲座|实践课|工作坊|tutorial|lesson|classroom/i
const prefer = (text: string): CollectionId | undefined => {
  if (/黑橙|橙黑|橙色|商务风|年报风/.test(text)) return 'briefing'
  if (/深色|暗色|夜间|夜景|黑底|科技风|发布会风|极夜|dark mode/i.test(text)) return 'launch'
  if (/宋体|蓝白|海军蓝|书卷|学刊|期刊风|杂志风/.test(text)) return 'journal'
  if (/黄绿|鹅黄|亮黄|黑板|暖黄|明快|活泼|明亮/.test(text)) return 'seminar'
}
function subjectStyle(text: string): CollectionId | undefined {
  if (academic.test(text)) return 'journal'
  if (/复盘|周报|年报|月报|经营|季度|销售|预算|绩效|项目进度|交付情况/.test(text)) return 'briefing'
  if (/发布会|产品发布|新品|技术分享|上线/.test(text)) return 'launch'
  if (teaching.test(text)) return 'seminar'
  if (product.test(text)) return 'launch'
  if (team.test(text)) return 'briefing'
}

/** Called only for new conversation deliveries, never for a stored deck.
 * Read style intent locally. The request is never placed in a slide or note. */
export function recommendDesign(request: string, subject: string, declared?: SlideTheme): SlideTheme {
  const hint = request.slice(0, 3500).normalize('NFKC')
  const avoid = new Set<SlideTheme>()
  const positive = hint.replace(
    /(?:不要|避免|不用|不使用|不想要|不喜欢|去掉|舍弃|换掉|别用|禁用)(?:采用|使用)?(?:学院蓝|深墨绿|风信子|群青|杉林|夜幕|学刊蓝|复盘橙|极夜青|讲义黄|紫色?|橙色?|深色|浅色|黑底|暗色|明亮|[^\s,，。；;、]{1,7}?(?=[\s,，。；;、]|$))/g,
    (phrase) => {
      for (const [id, theme] of Object.entries(themes))
        if (phrase.includes(theme.label)) avoid.add(id as SlideTheme)
      const rejected = prefer(phrase)
      if (rejected) avoid.add(rejected)
      if (/紫/.test(phrase)) avoid.add('iris')
      if (/暗|深色|黑底/.test(phrase)) avoid.add('launch')
      return ''
    },
  )
  const selected = (Object.keys(themes) as SlideTheme[]).find((key) => {
    const label = themes[key].label
    const at = positive.indexOf(label)
    if (at < 0) return false
    return (
      designIds.some((id) => id === key) ||
      /(?:用|选|选择|配色|风格|改为|换成|主题色)[「“"『 ：:]*$/.test(positive.slice(0, at)) ||
      /^[」”"』 ]*(?:配色|风格|主题色|色系)/.test(positive.slice(at + label.length))
    )
  })
  const candidates = [
    selected,
    prefer(positive),
    declared,
    subjectStyle(positive),
    subjectStyle(subject),
    'briefing' as const,
    ...designIds,
  ]
  return candidates.find((choice): choice is SlideTheme => !!choice && !avoid.has(choice)) ?? 'briefing'
}
