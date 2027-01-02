import type { PageId } from '../core/types'
import { entries } from './directory'

const sources = import.meta.glob<string>(
  '../../docs/{accounts,answer-review,arrange-files,backup,bilingual,captions,card-files,chat-files,chat-quotes,code-lookup,coding,conversation-context,creative,crossrefs,deck-finish,defense,delivery-goal,devices,execution-loops,explode,figures,flowchart,folder-drop,folder-guides,getting-started,git,git-index,git-review,knowledge,layout-check,listen,match,materials,mcp,office-check,organize,paper-cards,pdf-assemble,pdf-compare,pdf-evidence,pdf-export,pdf-plans,pivot,planner,poster,presentation-designs,preview,print-cards,project-preview,project-recall,projects,python,reading,refproof,reply-links,resume-tasks,return-review,route-review,scan,screening,share-pictures,sheet-delivery,side-chat,skills,slide-composition,slide-remote,stack-sheets,studio,study,submission,survey,task-plans,task-progress,task-time,team-consult,terminal,text-reader,toolbox,turn-outline,word-delivery,word-merge,worktrees,writing}.md',
  { query: '?raw', import: 'default', eager: true },
)

type Chapter = { name: string; title: string; examples: string; page: PageId; action: string }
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
            tasks: 'task-plans',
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
