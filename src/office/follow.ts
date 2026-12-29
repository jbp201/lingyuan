import type { Artifact, Thread } from '../core/types'
import { taskHint } from '../core/task-mode'

export type Editable = Artifact & { kind: 'document' | 'sheet' | 'slides' }
export function isEditable(item: Artifact): item is Editable {
  return item.kind === 'document' || item.kind === 'sheet' || item.kind === 'slides'
}

const change =
  /(?:修订|修改|改成|改为|改短|改长|改小|改大|改[一两几]?[下处]|改掉|改回|重写|重排|调整|更新|精简|润色|替换|换成|换掉|缩短|扩写|删掉|删除|移除|增加|补充|添加|插入|新增|再加|加[一两几个页条行列]|修正|纠正|重算|合并|移到|移动|调到|挪到|修改|\b(?:revise|edit|update|shorten|remove|reorder|insert|append|replace|rewrite)\b)/iu
const pointer =
  /(?:刚才|刚刚|刚做|刚生成|之前|前面|上一版|上一个|上一份|上面|这份|这个|原稿|原件|原来那|基于它|把它|将它|接着|原表|原文档|\b(?:previous|last|this)\s+(?:file|draft|version)\b)/iu
const advice =
  /^(?:我想知道|请问|先|能不能|帮我)?\s*(?:怎么|如何|为什么|教[我下]|解释|分析|有[哪些什么])|(?:不要|别|不必|先不|不用|暂时不|只需说明|只给建议|不需要)(?:再|实际|直接|动|对|改|修|删|增|操作|创建|使用|内容|任何)*(?:原稿|原件|改|修订|变动|文件|表格|幻灯片|文稿)|(?:新做|另做|重新做一份|从头做|另起一份)/u
const slide = /(?:pptx?|幻灯片|演示稿|演示文稿|投影片|讲者备注|讲稿|\bslides?\b)/iu
const sheet =
  /(?:xlsx?|excel|工作表|工作簿|单元格|表格|[A-Z]{1,3}\d+\s*(?:单元格|公式|[改为换的])|第[一二三四五六七八九十百\d]+[行列]|\bspreadsheet\b)/iu
const document =
  /(?:word|docx?|文稿|文档|通知|会议纪要|申请书|报告书|第[一二三四五六七八九十百\d]+[段章]|\bdocument\b)/iu
const page = /第\s*[一二三四五六七八九十百\d]+\s*[页张]|封面|目录页|最后一页|末页|\bpage\s*\d+/iu

/** Resolve only user-visible references in this thread; never open files while typing. */
export function revisionCandidates(thread: Thread, text: string): Editable[] {
  const intent = text.normalize('NFKC').trim()
  if (
    thread.origin ||
    intent.length > 1400 ||
    !change.test(intent) ||
    advice.test(intent) ||
    taskHint(intent).explain ||
    /(?:[.](?:vue|tsx?|jsx?|md|html?|py|css|go|java|json|svg)\b|项目文件|编程台|代码|网页|脚本|程序|函数实现|窗口|git\b|\x60{3}|\bPDF\b|转(?:换)?(?:为|成)?(?:\s*(?:pptx?|pdf|xlsx?|excel|docx?|word)))/iu.test(
      intent,
    )
  )
    return []
  const explicit = slide.test(intent)
    ? 'slides'
    : sheet.test(intent)
      ? 'sheet'
      : document.test(intent)
        ? 'document'
        : undefined
  const nearby = pointer.test(intent) || page.test(intent) || /\b[A-Z]{1,3}\d+\b/i.test(intent)
  const results: Editable[] = []
  const seen = new Set<string>()
  let turns = 0
  for (let i = thread.entries.length - 1; i >= 0 && turns < 10 && results.length < 10; i--) {
    const item = thread.entries[i]
    if (item.role !== 'assistant' || item.state !== 'done' || item.origin || item.sentBy) continue
    turns++
    for (const a of item.artifacts ?? []) {
      if (!isEditable(a) || seen.has(a.id)) continue
      if (explicit && a.kind !== explicit) continue
      if (!explicit && page.test(intent) && a.kind === 'sheet') continue
      if (!nearby && !explicit && !(a.title.length > 2 && intent.includes(a.title))) continue
      if (!nearby && explicit && turns > 2 && !intent.includes(a.title)) continue
      seen.add(a.id)
      results.push(a)
    }
  }
  return results.slice(0, 10)
}
