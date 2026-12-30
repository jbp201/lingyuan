import type { Skill } from '../core/types'

// Frequent words in a request say little about the type of work.
const ignore = new Set(
  '一个 一份 一些 一次 根据 帮我 请你 直接 生成 整理 这份 这个 这些 制作 需要 希望 如何 怎么 关于 最后 给我 工作 帮助 我们 完成 不要 不用 选择 输出 适合 技能 原文 材料 内容 问题 相关 专业 个人 准备 提供 说明 当前 建议 使用 支持 任务 效果 之前 我想 下面 处理 做成 列出 清楚 以下 已有 新建 就能 请用 请帮 自动 最好 需要的 我需要 我想要 项目 文件 查看 打开 你好 事情 交付 添加 结果 继续 写出 比较 更新 一下 详细 方法 有一 给我一 根据这 可以 资料 核对 检查 清单 确认 设计 报告 系统 同时 范围 实现 保留 计划 分享 工具 查找 方案 介绍 记录 安排 主要 过程 重点 文字 简单 原来 合适 挑选 合适的 选用 方式 提示 情况 简短 单独 适用 一起 专家 老师 师傅 这一 进行 给出 以及 接着 执行 请问 需求 指定 请帮忙 告诉 你会 这项 我是 再帮 什么事 询问 一段 这是 帮帮 先用 分析 具体 局部 用于 直接给 直接做 一张 两个 整理成 要求 对应 参考 最合适 之前的 帮我把 the and of for in on to an this with please from my is as it at me a can i ai'.split(
    ' ',
  ),
)
const hints: Record<string, string> = {
  'research-team': '调研 科研 研究课题 研究方案 科研团队 研究计划 研究设计 实证课题 开题报告 实验设计',
  'office-clerk': '通知 会议通知 活动通知 公文 word 办公文员 批量发函 行政通知 docx 邀请函',
  'full-stack':
    '编程 开发应用 写代码 coding javascript typescript 前端 后端 全栈开发 html 业务代码 应用程序 python',
  'game-modeler': '3d游戏建模 游戏模型 三维建模 模型师 blender glb 低多边形 网格建模 三维游戏道具',
  fortune: '算命 占卜 命理 八字 运势 星座 塔罗 紫微',
  evidence: '文献检索 检索文献 找论文 检索论文 学术搜索 文献研究 DOI',
  academic: '学术英语 学术润色 论文润色 学术表达',
  'idea-sieve': '科研选题 课题可行性 论文选题 课题取舍 选题',
  'data-cleanup': '空值 缺失值 数据缺失 重复值 空白列 异常值 清洗数据 数据清洗',
  'release-engineer': '软件构建 打包发布 github 流水线 github-actions docker 持续集成 CI/CD',
  'resume-proof': '求职简历 简历改写',
  review: '返修回复 论文返修 审稿意见 逐条回复',
  spreadsheet: 'excel xlsx 电子表格 工作簿 表格公式 表格计算 函数公式',
  slides: 'ppt pptx 演示文稿 幻灯片 powerpoint 做演示',
  meeting: '会议纪要 会议记录 组会纪要 会议要点',
  'minutes-mail': '写邮件 邮件回复 商务信函 回复邮件',
  statistics: '分析数据 分析结果 统计分析 数据分析 显著性 方差分析 回归分析 置信区间 假设检验',
  defense: '毕业答辩 答辩问题 模拟答辩',
  debug: '排查故障 调试 修复报错 代码报错 排查错误 报错 修复错误 bug 异常 traceback 调用栈',
  architecture: '软件架构 项目架构 技术选型 设计模式 代码架构',
  writer: '故事创作 写小说 续写 散文',
  tutor: '解题 讲解知识 数学题 一对一辅导',
  translate: '英语翻译 中译英 英译中 翻译成 翻译为 双语翻译',
  planner: '安排日程 待办清单 日历 时间规划',
  database: 'sql 数据库 关系模型 er图',
  visualize: '数据可视化 绘图 数据图表',
  survey: '问卷 问卷调查 调查问卷 设计问卷',
  '_ly_thesis-zh': '学位论文 毕业论文 写论文 论文写作 中文论文',
  '_ly_multi-sheet': '合并表格 合并工作表 合表 多表汇总',
  '_ly_card-coach': '复习卡 学习卡片 记忆卡 闪卡 问答卡',
  'paper-map': '文献综述 研究综述 综述提纲',
  'formula-audit': '公式 回查合计 金额核对 检查公式 漏算 公式错误 合计错误',
  'expense-index': '出差报销 差旅报销 报销清单',
  'blind-copy': '盲审 匿名送审 隐去作者',
  'response-letter': '审稿回复 回复审稿人 rebuttal',
}
const segments =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : undefined
function keywords(raw: string) {
  if (!segments) return new Set<string>()
  const natural = new Set<string>()
  for (const { segment: s, isWordLike } of segments.segment(fold(raw))) {
    if (isWordLike && s.length > 1 && !ignore.has(s)) natural.add(s)
  }
  return natural
}
const vocabulary = [...new Set(Object.values(hints).flatMap((tags) => tags.split(' ')))]
const fold = (s: string) => s.normalize('NFKC').toLowerCase()
function words(raw: string) {
  const values = new Set<string>()
  // Matching uses the title, description and public examples, never the
  // method body, old conversations or the contents of any attached files.
  for (const m of fold(raw).matchAll(/\p{Script=Han}{2,}|[23]d|[a-z][a-z0-9+#]*/gu)) {
    const word = m[0]
    if (/^[a-z0-9]/.test(word)) {
      if (word.length > 1 && !ignore.has(word)) values.add(word)
      continue
    }
    for (let n = 2; n <= 3; n++)
      for (let i = 0; i + n <= word.length; i++) {
        const bit = word.slice(i, i + n)
        if (!ignore.has(bit)) values.add(bit)
      }
  }
  return values
}
const cue = (id: string) => (Object.hasOwn(hints, id) ? hints[id] : '')
const library = new WeakMap<Skill, Map<string, number>>()
function features(s: Skill) {
  const known = library.get(s)
  if (known) return known
  const map = new Map<string, number>()
  const add = (v: string, weight: number) => {
    for (const w of words(v)) map.set(w, Math.max(map.get(w) || 0, weight))
  }
  add(s.name + ' ' + s.id.replace(/^_ly_/, ''), 4.3)
  add(cue(s.id), 3.4)
  add(s.description.slice(0, 300), 2)
  add(s.examples.slice(0, 5).join(' ').slice(0, 480), 1.05)
  add(s.group, 1.2)
  library.set(s, map)
  return map
}

export function rankSkills(pool: readonly Skill[], draft: string, limit = 5): Skill[] {
  const prompt = fold(draft.slice(0, 2500))
    .replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)|https?:\/\/[^\s]+/gu, ' ')
    .trim()
  if (
    !prompt ||
    /(?:不要|不必|不需要|不用|无需|请勿)(?:自动|帮我|再|给我)?(?:调用|选用|选择|启用|使用|匹配)(?:任何|其他|专业)?技能/u.test(
      prompt,
    )
  )
    return []
  const literals = words(prompt)
  const mentions = (tag: string) =>
    /[a-z]/i.test(tag) && !/[\u3400-\u9fff]/.test(tag)
      ? literals.has(fold(tag))
      : prompt.includes(fold(tag))
  const anchors = keywords(prompt)
  const query = segments
    ? new Set([...anchors].flatMap((word) => [...words(word)]))
    : words(
        prompt.replace(
          /帮我|一份|做一|你能|给我|这个|自动|这份|需要|一下|任务|合适的|最合适|材料|整理/g,
          ' ',
        ),
      )
  for (const topic of vocabulary)
    if (topic.length > 1 && mentions(topic)) {
      for (const token of words(topic)) query.add(token)
    }
  if (!query.size) return []
  const rows = pool.map((skill) => ({ skill, index: features(skill) }))
  const count = new Map<string, number>()
  for (const { index } of rows)
    for (const token of index.keys()) count.set(token, (count.get(token) || 0) + 1)
  const scores = rows.map(({ skill, index }) => {
    if (
      skill.id === 'fortune' &&
      (!/算命|命理|八字|运势|占卜|星座|塔罗|紫微/u.test(prompt) ||
        /(?:不要|不用|别|不想|避免).{0,6}(?:算命|命理|八字|运势|占卜|星座|塔罗|紫微)|(?:翻译|批判|学术|研究|辟谣|小说|游戏|设计稿)/u.test(
          prompt,
        ))
    )
      return 0
    let score = 0
    const relevant: number[] = []
    for (const [word, weight] of index)
      if (query.has(word)) {
        const idf = Math.log(1 + (pool.length + 1) / ((count.get(word) || 0) + 1))
        relevant.push(weight * idf * (word.length > 2 ? 1.35 : 1))
      }
    relevant.sort((a, b) => b - a)
    for (let i = 0; i < Math.min(relevant.length, 9); i++) score += relevant[i] / (1 + i * 0.3)
    const exact = prompt.includes(fold(skill.name))
    const alias = cue(skill.id)
      .split(' ')
      .some((w) => w.length >= 3 && mentions(w))
    if (
      skill.id === 'office-clerk' &&
      /(?:发|写|起草|制作|生成|拟|准备|交付|整理|做|一份).{0,14}通知/u.test(prompt)
    )
      score += 24
    if (
      skill.id === 'data-cleanup' &&
      /(?:表格|数据|sheet\d*|excel|csv).{0,16}(?:异常|缺失|重复|清洗|空值)/iu.test(prompt)
    )
      score += 24
    if (skill.id === 'release-engineer' && /github[ -]actions|持续集成|ci\/cd/i.test(prompt)) score += 23
    if (
      skill.id === 'debug' &&
      /修复|调试|排查|报错|bug|traceback/i.test(prompt) &&
      /代码|异常|报错|\b(?:bug|traceback|debug|python|typescript|js|ts)\b/i.test(prompt)
    )
      score += 30
    return score + (exact ? 65 : 0) + (alias ? 18 : 0)
  })
  const gate = Math.max(8.3, scores.reduce((best, value) => Math.max(best, value), 0) * 0.2)
  return rows
    .map(({ skill }, i) => ({ skill, score: scores[i] }))
    .filter((r) => r.score >= gate)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((row) => row.skill)
}
