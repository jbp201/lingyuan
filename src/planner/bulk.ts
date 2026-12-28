import type { ImportSet, MilestonePreset, Task } from './contracts'
import { addDays, dateKey, dateValid, monday, pad, timed, weekday } from './dates'
import { fresh, normalize, step } from './tasks'

interface Plan {
  title: string
  duration: number
  items: [number, string, string[]][]
}
export const milestones: Record<MilestonePreset, Plan> = {
  thesis: {
    title: '论文与答辩',
    duration: 84,
    items: [
      [84, '确认论文问题与边界', ['明确研究对象和主要问题', '与导师确认时间表和交付要求']],
      [
        72,
        '完成文献综述框架',
        ['整理检索式和纳排标准', '核实关键原文与引用页码', '记录矛盾证据和研究缺口'],
      ],
      [60, '定稿研究方案', ['核对样本、变量和分析方法', '确认伦理、授权及隐私要求', '完成开题反馈记录']],
      [42, '整理研究资料', ['检查原始记录和缺失值', '存档数据字典及处理步骤']],
      [30, '复核分析与图表', ['复核统计假设或论证链', '核对图表单位和引用', '保留可复核的计算过程']],
      [20, '提交论文初稿', ['完成结果与讨论', '逐条核对参考文献', '发送初稿并记录反馈']],
      [9, '完成论文修订与格式检查', ['按意见逐条修订', '核对学校模板与材料清单']],
      [3, '预演答辩', ['排练汇报时间', '准备评委可能追问的证据']],
      [0, '完成答辩与归档', ['备好演示和论文副本', '整理答辩记录及后续修订清单']],
    ],
  },
  delivery: {
    title: '团队项目交付',
    duration: 21,
    items: [
      [21, '确认交付目标', ['标明范围、负责人和验收指标', '梳理外部依赖']],
      [18, '评审流程与原型', ['走查主流程和异常状态', '记录争议及决策']],
      [14, '冻结接口约定', ['确认数据契约与变更方式', '对齐联调样例']],
      [8, '完成阶段实现', ['核查关键功能', '记录待解决问题']],
      [5, '完成联调与验收', ['验证跨端流程', '复核数据和权限边界']],
      [2, '准备发布', ['整理发布说明和回退条件', '确认值守与反馈渠道']],
      [0, '交付并复盘', ['交付成果和使用说明', '归档验收结果与后续行动']],
    ],
  },
  office: {
    title: '会议与办公',
    duration: 10,
    items: [
      [10, '确定议题与参会范围', ['明确要形成的决定', '确认参会人和时间']],
      [7, '收集会议材料', ['核对数据口径和来源', '收齐各方意见']],
      [4, '完成文稿复核', ['核对日期、姓名和金额', '确认审阅和审批状态']],
      [2, '发送通知与会前资料', ['检查附件和访问权限', '确认场地或线上会议入口']],
      [0, '主持会议并记录决议', ['核实决策与保留意见', '记录责任人和截止时间']],
      [-1, '分发纪要并登记跟进项', ['请相关方复核原话', '跟进尚未确认的事项']],
    ],
  },
}

export function buildPlan(kind: MilestonePreset, anchor: string, duration: number): ImportSet {
  if (!dateValid(anchor)) throw new Error('请选择有效的目标日期。')
  const source = milestones[kind]
  if (!Number.isInteger(duration) || duration < 1 || duration > 1100)
    throw new Error('请填写 1 到 1,100 天的整数周期。')
  const rows = source.items.map(([offset, title, steps]) => {
    const days = offset < 0 ? offset : Math.round((offset / source.duration) * duration)
    const task = fresh(title, addDays(anchor, -days))
    task.milestone = true
    task.priority = offset === 0 ? 'high' : 'normal'
    task.checklist = steps.map((title) => step(title))
    return { task }
  })
  return { rows, issues: [] }
}

const weekdays = '一二三四五六日'
function resolve(raw: string, today: string) {
  const key = raw.replace(/星期/g, '周').replace('天', '日')
  const relative = ['昨日', '今日', '明日', '后日', '大后日'].indexOf(key)
  if (relative >= 0) return addDays(today, relative - 1)
  if (/周/.test(key)) {
    const index = weekdays.indexOf(key.at(-1)!)
    const difference = key.startsWith('下')
      ? 7
      : key.startsWith('本')
        ? 0
        : index < weekdays.indexOf(weekday(today))
          ? 7
          : 0
    return addDays(monday(today), difference + index)
  }
  const parts = raw.match(/\d+/g)!.map(Number)
  const explicit = parts.length === 3
  const year = explicit ? parts[0] : +today.slice(0, 4)
  let day = [year, pad(parts.at(-2)!), pad(parts.at(-1)!)].join('-')
  if (!explicit && day < today) day = String(year + 1) + day.slice(4)
  if (!dateValid(day)) throw new Error('日期无效，已跳过此行。')
  return day
}
const dateTag =
  /(?:^|\s)(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d{1,2}月\d{1,2}日|大后天|今天|今日|明天|明日|后天|昨天|(?:本|下)?(?:周|星期)[一二三四五六日天])(?=$|[\d\sT，,：:\p{Script=Han}])/u
const timeTag =
  /(?:^|[\sT])((?:(?:上午|下午|早上|晚上|中午|凌晨)\s*)?\d{1,2}(?:[:：]\d{2}|点(?:半|\d{1,2}分?)?))(?:\s*[-–—~至]\s*(\d{1,2}[:：]\d{2}))?(?=$|[\s，,：:\p{Script=Han}])/u
const chineseHour = /(上午|下午|早上|晚上|中午|凌晨)([一二两三四五六七八九十]{1,3})点/g
function hourText(original: string, period: string, raw: string) {
  const digits = '零一二三四五六七八九'
  const normalized = raw.replace('两', '二')
  const head = normalized.startsWith('十')
  const value =
    head && normalized.length < 3
      ? 10 + (normalized.length > 1 ? digits.indexOf(normalized[1]) : 0)
      : normalized.length === 1
        ? digits.indexOf(normalized)
        : -1
  return value > 0 && value <= 12 ? period + value + '点' : original
}
function parseLine(raw: string, today: string) {
  let title = raw.trim().replace(/^(?:[-*•]|\d{1,3}[.、)])\s*/, '')
  const check = /^\[([xX ])\]\s*/.exec(title)
  if (check) title = title.slice(check[0].length)
  const priority = /^(?:!|！|【紧急】|【优先】)/.test(title)
  title = title.replace(/^(?:[!！]+|【紧急】|【优先】)\s*/, '')
  if (/^(?:每天|每日|每周|每月|每年|隔周)/.test(title))
    throw new Error('暂不支持重复事项，请改成具体日期。')
  const date = dateTag.exec(title)
  let day = date ? resolve(date[1], today) : undefined
  let warning = date && /^\d{1,2}月/.test(date[1]) ? '未写年份，按下一次该日期安排。' : ''
  if (date) title = title.replace(date[0], ' ').trim()
  title = title.replace(chineseHour, hourText)
  const time = timeTag.exec(title)
  let end: string | undefined
  if (time) {
    const period = time[1]
    const parts = period.match(/\d+/g)!.map(Number)
    let hour = parts[0]
    const minute = period.endsWith('半') ? 30 : (parts[1] ?? 0)
    if (/下午|晚上|中午/.test(period) && hour < 12) hour += 12
    if (/早上|上午|凌晨/.test(period) && hour === 12) hour = 0
    if (!day) warning = '只提供了时间，按今天安排。'
    if (time[2]) {
      const [h, m] = time[2].split(/[:：]/)
      end = timed(day ?? today, pad(+h) + ':' + m)
    }
    day = timed(day ?? today, pad(hour) + ':' + pad(minute))
    title = title.replace(time[0], ' ').trim()
  }
  title = title.replace(/^[，,：:\-\s]+/, '').replace(/\s+/g, ' ')
  const task = fresh(title, day)
  task.end = end
  if (priority) task.priority = 'high'
  if (check && check[1] !== ' ') task.state = 'done'
  return { task: normalize(task), warning }
}

export function fromText(input: string, today = dateKey()): ImportSet {
  if (input.length > 120000) throw new Error('请将单次粘贴限制在 12 万字以内。')
  const result: ImportSet = { rows: [], issues: [] }
  let parent: Task | undefined
  let baseIndent = 0
  for (const [index, line] of input
    .replace(/^\uFEFF/, '')
    .split(/\r\n?|\n/)
    .entries()) {
    if (!line.trim()) continue
    if (result.rows.length >= 500) {
      result.issues.push('一次最多整理 500 项，后续行未载入。')
      break
    }
    const indent = line.length - line.trimStart().length
    if (parent && indent > baseIndent) {
      const sub = line.trim().replace(/^[-*•]\s*/, '')
      const title = sub.replace(/^\[[ xX]\]\s*/, '')
      if (!title || title.length > 240 || parent.checklist.length >= 80)
        result.issues.push('第 ' + (index + 1) + ' 行步骤过多或过长，已忽略。')
      else parent.checklist.push(step(title, /^\[[xX]\]/.test(sub)))
      continue
    }
    try {
      const added = parseLine(line, today)
      baseIndent = indent
      parent = added.task
      result.rows.push(added)
    } catch (error) {
      parent = undefined
      result.issues.push(
        '第 ' + (index + 1) + ' 行 · ' + (error instanceof Error ? error.message : '未能识别。'),
      )
    }
  }
  return result
}
