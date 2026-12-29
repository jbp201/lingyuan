import type { Attachment, ChatEntry, Thread } from '../core/types'
import { priorRequest } from '../core/recovery'
import { checkedFiles, replyFiles, type FileSet } from './files'
import { focusNote, type PageFocus } from './page/focus'

export type SourceVersion = { entry: string; set: FileSet }
export type SourceSelection = {
  owner: string
  thread: string
  entry: string
  bundle: string
  paths: string[]
  page?: PageFocus
}
export const SOURCE_LIMIT = 96000

/** Read legacy text replies the same way as the file card. A failed or denied
 * project operation is never offered as an automatically generated source file. */
export function sourceSets(thread: Thread, entry: ChatEntry): FileSet[] {
  if (thread.origin || entry.role !== 'assistant' || entry.state !== 'done') return []
  if (entry.outputs?.length) return entry.outputs
  if (
    entry.artifacts?.length ||
    entry.steps?.some((s) => s.status === 'denied' || s.risk !== 'read') ||
    entry.text.length > 200000 ||
    !/\x60{3}|~{3}|^\s*<(?:svg|html|\?xml|!doctype)/i.test(entry.text)
  )
    return []
  const files = replyFiles(entry.text, priorRequest(thread, entry)?.text ?? '')
  return files.length ? [{ id: entry.id, title: '回复中的文件', files }] : []
}

export function recentSources(thread: Thread, draft: string): SourceVersion[] {
  const text = draft.trim().normalize('NFKC').toLowerCase()
  if (
    thread.origin ||
    text.length > 1400 ||
    !/(?:改|替换|加(?:入|上|个|一)|增[加添]|新增|添[上加]|修复|修正|调整|优化|删[掉除]|去掉|移除|修订|换[成为掉个]|完善|美化|迭代|重写|更新|\b(?:edit|change|fix|revise|add|replace|remove|update|improve)\b)/iu.test(
      text,
    )
  )
    return []
  if (
    /^(?:(?:请问|我想知道|先|帮我|请)\s*)?(?:怎么|怎样|如何|为什么|讲解|解释|说明|想了解)|(?:不要|不必|先不|别|只读|仅看)(?:再|继续|直接)?(?:改动|修改|改|写入|编辑)|(?:文件夹|项目目录|工作区|git\b|运行命令|工作簿|演示文稿|论文|答辩|pptx?|docx?|xlsx|word\b|excel|pdf|幻灯片|模型分组|切换账号)|\x60{3}/iu.test(
      text,
    )
  )
    return []
  const refers =
    /(?:刚才|刚生成|刚做|之前|上一个|上一版|上一份|刚给|这(?:份|个|张)|前一版|这段|把它|将它|继续|基于它|\b(?:previous|this|last)\b)/iu.test(
      text,
    )
  if (
    thread.workspace &&
    !/(?:刚[才做生成]|之前生成|回复里|对话里|刚给|交付的|副本|下载的|上一版|上一个|previous)/iu.test(text)
  )
    return []
  const web =
    /网页|页面|按钮|背景色|导航栏|小程序|网站|脚本|源文件|源码|动画|配色|代码|\b(?:svg|html|css|javascript|python|typescript|json|csv|md|zip|code)\b/iu.test(
      text,
    )
  const result: SourceVersion[] = []
  let count = 0
  for (let i = thread.entries.length - 1; i >= 0 && count < 6; i--) {
    const entry = thread.entries[i]
    if (entry.role !== 'assistant' || entry.state !== 'done') continue
    count++
    const sets = sourceSets(thread, entry)
    for (const set of sets) {
      const named = set.files.some((f) => text.includes((f.path.split('/').at(-1) || f.path).toLowerCase()))
      if (named || ((count === 1 || refers) && web) || (count === 1 && refers))
        result.push({ entry: entry.id, set })
    }
    if (!sets.length && count === 1 && !refers) break
  }
  return result.slice(0, 8)
}

export function fileProjection(set: FileSet, paths: string[], page?: PageFocus) {
  const targets = new Set(paths)
  const selected = checkedFiles(set.files).filter((f) => targets.has(f.path))
  if (!selected.length || selected.length !== paths.length) throw Error('请重新选择当前副本中的文件。')
  const content = selected.map((f) => '【' + f.path + '】\n' + f.text).join('\n\n')
  return page ? focusNote(page, selected) + '\n\n' + content : content
}

export function sourceAttachment(
  owner: string,
  thread: Thread,
  version: SourceVersion,
  paths: string[],
  page?: PageFocus,
): Attachment {
  const text = fileProjection(version.set, paths, page)
  if (text.length > SOURCE_LIMIT) throw Error('本轮最多带入 96,000 个字符。请减少所选文件。')
  const versionRef = {
    owner,
    thread: thread.id,
    entry: version.entry,
    bundle: version.set.id,
    paths: [...paths],
    ...(page && { page: structuredClone(page) }),
  }
  return {
    kind: 'file',
    id: 'ly-files-' + version.set.id,
    name: page
      ? '网页定位 · ' + (paths.length === 1 ? paths[0] : paths.length + ' 个源文件')
      : version.set.files.length === 1
        ? version.set.files[0].path
        : version.set.title + ' · ' + paths.length + ' 个源文件',
    text,
    size: new TextEncoder().encode(text).length,
    reuse: false,
    sourceVersion: versionRef,
  }
}

export function originalFiles(owner: string, thread: Thread | undefined, file: Attachment): FileSet {
  const ref = file.sourceVersion
  if (!thread || thread.origin || !ref || ref.thread !== thread.id || ref.owner !== owner || file.excerpt)
    throw Error('请回到原对话重新选择源文件。')
  const entry = thread.entries.find((e) => e.id === ref.entry)
  const current = entry && sourceSets(thread, entry).find((s) => s.id === ref.bundle)
  if (!current || file.text !== fileProjection(current, ref.paths, ref.page))
    throw Error('原始文件或授权范围已变化，请重新选择。')
  return current
}
