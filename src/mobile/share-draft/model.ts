import { data, go, newChat, scope, show, ui, useData, useStoreStatus, useUI } from '../../core/app'
import { useDraftList, type Draft, type DraftItem } from '../../core/drafts'
import { asMaterial } from '../../core/material'
import type { Attachment, Data, Thread, UiState } from '../../core/types'

type Content = Pick<Draft, 'draft' | 'attachments'>
export type Target = {
  key: string
  title: string
  where: string
  thread?: string
  created?: number
  updated?: number
  private: boolean
  current: boolean
  draft: Content
}
export type Incoming = { files: File[]; text: string }
const empty: Content = { draft: '', attachments: [] }
const limit = 60_000
const maxFile = 50 * 1024 * 1024
const maxImage = 8 * 1024 * 1024

function eligible(t: Thread) {
  return (
    !t.origin &&
    !t.archived &&
    !t.sourceUnavailable &&
    !t.needsShare &&
    !t.entries.some((m) => m.windowTask)
  )
}

// A stashed draft also has a thread property. Only the live slot, keyed by its
// conversation ID (or "start" for Home), can be an append destination.
export function destinations(view: UiState, state: Data, records: DraftItem[], only?: string) {
  const drafts = new Map(records.map((r) => [r.key, r]))
  const projects = new Map(state.projects.map((p) => [p.id, p.title]))
  const label = (project?: string, folder?: string) =>
    [project && projects.get(project), folder].filter(Boolean).join(' · ')
  const home = view.page === 'home' ? view : drafts.get('start')?.value
  const fresh: Target = {
    key: 'new',
    title: '另起对话',
    where: '',
    private: !!state.privateByDefault,
    current: false,
    draft: empty,
  }
  const list: Target[] = []
  if (
    home &&
    (home.draft.trim() ||
      home.attachments.length ||
      home.project ||
      home.skillId ||
      home.nextWorkspace ||
      home.nextBinding ||
      home.knowledgeIds?.length ||
      home.mode !== state.defaultMode ||
      (home.web && home.web !== 'off') ||
      (home.localOnly !== undefined && home.localOnly !== !!state.privateByDefault))
  ) {
    list.push({
      key: 'home',
      title: '新对话草稿',
      where: label(home.project, home.nextWorkspace?.name),
      private: !!home.localOnly,
      current: view.page === 'home',
      draft: home,
      updated: drafts.get('start')?.when,
    })
  }
  for (const t of state.threads) {
    if ((only && only !== 'thread/' + t.id) || !eligible(t)) continue
    const current = view.page === 'thread' && view.thread === t.id
    const record = drafts.get(t.id)
    list.push({
      key: 'thread/' + t.id,
      thread: t.id,
      created: t.created,
      title: t.title.trim() || '未命名对话',
      where: label(t.project, t.workspace?.name),
      updated: Math.max(t.updated, record?.when ?? 0),
      private: !!t.private,
      current,
      draft: current ? view : (record?.value ?? empty),
    })
  }
  list.sort((a, b) => Number(b.current) - Number(a.current) || (b.updated ?? 0) - (a.updated ?? 0))
  return { fresh, list, here: list.find((t) => t.current) }
}

export function materialIssue(files: File[]) {
  if (files.length > 10) return '一次最多加入 10 份材料，请减少勾选。'
  for (const file of files) {
    if (!file.size) return '「' + file.name + '」是空文件，请取消勾选或重新分享。'
    const image = /\.(png|jpe?g|webp|gif)$/i.test(file.name)
    if (image && file.size > maxImage) return '「' + file.name + '」超过图片上限 8 MB，请缩小或取消勾选。'
    if (file.size > maxFile) return '「' + file.name + '」超过 50 MB，请取消勾选。'
    if (
      (file.type.startsWith('image/') && !image && !/\.svg$/i.test(file.name)) ||
      /\.(heic|avif|bmp|tiff?)$/i.test(file.name)
    )
      return '「' + file.name + '」请先用随手扫描，或换成 JPEG、PNG、WebP、GIF。'
    if (/\.(zip|wav|m4a|aac|mp3|opus|weba|webm|mp4|ogg|flac|mov)$/i.test(file.name))
      return '「' + file.name + '」请用对应工具打开，或先取消勾选。'
  }
  return ''
}

function combine(before: string, text: string) {
  return text.trim() ? (before ? before + '\n\n' + text : text) : before
}

export function targetIssue(target: Target, input: Incoming) {
  const { attachments, draft } = target.draft
  if (input.files.length && attachments.some((f) => f.analysis))
    return '已有本机分析表，请选其他对话或另起对话。'
  if (attachments.length + input.files.length > 10)
    return '已有 ' + attachments.length + ' 份材料，加上所选内容会超过 10 份。请减少勾选或换个对话。'
  if (combine(draft, input.text).length > limit)
    return '合并后会超过 60,000 字符，请缩短分享文字或换个对话。'
  return ''
}

function currentTarget(key: string) {
  const { fresh, list } = destinations(ui(), data(), useDraftList.getState().items, key)
  return key === 'new' ? fresh : list.find((t) => t.key === key)
}

export function stillSame(a: Target, b?: Target) {
  return (
    !!b &&
    a.key === b.key &&
    a.created === b.created &&
    a.title === b.title &&
    a.where === b.where &&
    a.private === b.private &&
    a.current === b.current &&
    a.draft.draft === b.draft.draft &&
    a.draft.attachments === b.draft.attachments
  )
}

function focusDraft(owner: string, thread: string | undefined, content: Content) {
  let frames = 0
  const focus = () => {
    const now = ui()
    if (
      scope() !== owner ||
      !useStoreStatus.getState().ready ||
      document.hidden ||
      now.page !== (thread ? 'thread' : 'home') ||
      now.thread !== thread ||
      now.draft !== content.draft ||
      now.attachments !== content.attachments ||
      now.search ||
      now.sidebar ||
      now.activeDialog ||
      document.querySelector('dialog[open]')
    )
      return
    const field = document.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
    if (!field) {
      if (++frames < 10) requestAnimationFrame(focus)
      return
    }
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
    field.scrollTop = field.scrollHeight
  }
  requestAnimationFrame(focus)
}

// Resolve the complete batch before changing any conversation. An away-and-back
// navigation or a target being deleted mid-read invalidates this attempt permanently.
export async function appendTo(
  target: Target,
  input: Incoming,
  signal: AbortSignal,
  progress: (number: number) => void,
) {
  const owner = scope(),
    original = ui()
  const problem = materialIssue(input.files) || targetIssue(target, input)
  if (problem) throw Error(problem)
  if (!input.files.length && !input.text.trim()) throw Error('请先选择材料或填写文字。')
  let stale = false
  const check = () => {
    const view = ui()
    stale ||=
      scope() !== owner ||
      !useStoreStatus.getState().ready ||
      original.page !== view.page ||
      original.thread !== view.thread ||
      original.project !== view.project ||
      original.nextWorkspace !== view.nextWorkspace ||
      original.draft !== view.draft ||
      original.attachments !== view.attachments ||
      !stillSame(target, currentTarget(target.key))
  }
  const departed = () => {
    stale = true
  }
  const verify = () => {
    signal.throwIfAborted()
    check()
    if (stale) throw Error('对话或草稿已变化，未加入任何材料。请重新核对目标。')
  }
  const unsubscribe = [
    useStoreStatus.subscribe(check),
    useData.subscribe(check),
    useUI.subscribe(check),
    useDraftList.subscribe(check),
  ]
  window.addEventListener('lingyuan:scope-leave', departed)
  window.addEventListener('lingyuan:sign-out', departed)
  const added: Attachment[] = []
  let truncated = 0
  try {
    verify()
    for (const file of input.files) {
      progress(added.length + 1)
      added.push(
        await asMaterial(file, true, () => {
          truncated++
        }),
      )
      verify()
    }
  } finally {
    for (const off of unsubscribe) off()
    window.removeEventListener('lingyuan:scope-leave', departed)
    window.removeEventListener('lingyuan:sign-out', departed)
  }
  const draft = combine(target.draft.draft, input.text)
  const attachments = [...target.draft.attachments, ...added]
  const content = { draft, attachments }
  if (target.key === 'new') {
    // Another conversation may already have an identical, text-only Home draft.
    // Let newChat stash its context before the new materials are added.
    const home = useDraftList.getState().items.find((item) => item.key === 'start')?.value
    if (draft && home?.draft === draft && !home.attachments.length) {
      newChat()
      show(content)
    } else newChat(draft, { attachments })
  } else if (target.current) show(content)
  else if (target.thread) {
    const t = data().threads.find((t) => t.id === target.thread)!
    go('thread', { thread: t.id, project: t.project, ...content })
  } else {
    // Let the normal route restore the saved mode, skill and project. Passing
    // draft to go('home') would intentionally stash it as a different draft.
    go('home')
    show(content)
  }
  focusDraft(owner, target.thread, content)
  return truncated
}
