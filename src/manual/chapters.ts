import type { PageId } from '../core/types'

const sources = import.meta.glob<string>(
  '../../docs/{getting-started,devices,materials,accounts,skills,backup,bilingual,coding,creative,knowledge,organize,pdf-assemble,pdf-export,planner,projects,python,reading,scan,studio,submission,task-plans}.md',
  { query: '?raw', import: 'default', eager: true },
)

type Chapter = { name: string; title: string; examples: string; page: PageId; action: string }
const entries: [string, string, string, PageId, string][] = [
  ['getting-started', '第一次使用', '安装、练习与快捷键', 'samples', '试用练习材料'],
  ['task-plans', '任务计划与交付', '拆分步骤、补答、审批、用量与打包', 'tasks', '打开任务中心'],
  ['projects', '项目空间', '目标、里程碑、固定资料与进度简报', 'spaces', '打开项目空间'],
  ['devices', '手机与电脑接力', '配对、同步、后台提醒', 'link', '打开设备接力'],
  ['accounts', '账号与费用', '登录、分组、令牌和用量', 'models', '选择模型与分组'],
  ['materials', '发送与引用', '附件、选段与追问范围', 'home', '回到对话'],
  ['skills', '技能与工作流', '专题包、个人技能、团队', 'skills', '浏览技能市场'],
  ['studio', '科研与办公', '论文、文献、Word、Excel、PPT', 'studio', '打开科研办公'],
  ['reading', '多篇研读与回查', '多篇对照、原句、题录、文稿和证据表', 'studio', '进入科研办公'],
  ['submission', '论文送审检查', '匿名副本、身份线索与批注', 'studio', '打开科研办公'],
  ['knowledge', '知识库与综述', '检索摘录、来源与证据矩阵', 'knowledge', '检索本机资料'],
  ['bilingual', '双语精读', '对照翻译、审校与术语', 'bilingual', '打开双语精读'],
  ['python', '数据分析', '离线 Python、图表和复现', 'python', '打开 Python 实验室'],
  ['coding', '编程助手', '项目文件、选区与差异', 'code', '进入编程工作台'],
  ['creative', '三维创作', '部件、材料与动作', 'creative', '进入创作工坊'],
  ['planner', '日程待办', '提醒、重复、日历与联动', 'planner', '管理日程'],
  ['scan', '扫描与识字', '照片校正、遮挡与提取', 'scan', '开始扫描'],
  ['pdf-assemble', 'PDF 组卷', '选页、排序、拆分与合并', 'assemble', '编排 PDF'],
  ['pdf-export', '导出 PDF', '排版、中文字体和分页', 'studio', '打开作品库'],
  ['organize', '文件整理', '批量改名、去重与清单', 'organize', '整理文件'],
  ['backup', '资料加密备份', '换机、导入和密码', 'vault', '打开加密备份'],
]
type Topic = { heading: string; body: string; index: string }
function sections(raw: string, title: string): Topic[] {
  const topics: { heading: string; lines: string[] }[] = []
  let fenced = false
  for (const line of raw.replace(/\r/g, '').split('\n')) {
    if (!fenced && /^#{1,2} /.test(line))
      topics.push({ heading: line.replace(/^#+ /, '').trim(), lines: [] })
    else {
      if (!topics.length) topics.push({ heading: title, lines: [] })
      topics.at(-1)!.lines.push(line)
    }
    if (line.trimStart().startsWith('```')) fenced = !fenced
  }
  return topics.map(({ heading, lines }) => ({
    heading,
    body: lines.join('\n').trim(),
    index: (heading + ' ' + lines.join(' ')).toLowerCase().replace(/[#*`|>]/g, ''),
  }))
}
export const chapters = entries.flatMap(([name, title, examples, page, action]) => {
  const raw = sources['../../docs/' + name + '.md']
  if (!raw) return []
  const chapter: Chapter = { name, title, examples, page, action }
  return [{ ...chapter, sections: sections(raw, title) }]
})

export type ChapterInfo = (typeof chapters)[number]
export type SectionMatch = { chapter: ChapterInfo; section: number; excerpt: string; title: string }
export function findTopics(input: string) {
  const q = input.trim().toLocaleLowerCase()
  const parts = q.split(/\s+/).filter(Boolean)
  const results: SectionMatch[] = []
  if (!q) return results
  for (const chapter of chapters) {
    for (const [i, section] of chapter.sections.entries()) {
      const title = i === 0 ? chapter.title : section.heading
      const raw = [title, chapter.title, i === 0 ? chapter.examples : '', section.index]
        .join(' ')
        .toLocaleLowerCase()
      if (!parts.every((part) => raw.includes(part))) continue
      const text = section.body
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[\s*#|>`-]+/g, ' ')
        .trim()
      const match = parts.map((part) => text.toLowerCase().indexOf(part)).find((n) => n !== -1)
      const start = Math.max(0, (match ?? 0) - 16)
      const excerpt =
        (start ? '…' : '') + text.slice(start, start + 72) + (start + 72 < text.length ? '…' : '')
      results.push({ chapter, section: i, excerpt, title })
    }
  }
  return results.sort(
    (a, b) =>
      Number(b.title.toLocaleLowerCase().includes(q)) - Number(a.title.toLocaleLowerCase().includes(q)),
  )
}
export function chapterFor(page: PageId) {
  return (
    chapters.find(
      (i) =>
        i.name ===
        (
          {
            thread: 'materials',
            home: 'getting-started',
            tasks: 'devices',
            usage: 'accounts',
            workflow: 'skills',
            team: 'skills',
            library: 'knowledge',
            settings: 'getting-started',
          } as Partial<Record<PageId, string>>
        )[page],
    ) ||
    chapters.find((i) => i.page === page) ||
    chapters[0]
  )
}
