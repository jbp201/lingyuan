import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight,
  AudioLines,
  AtSign,
  BookOpen,
  Check,
  ChevronRight,
  Code2,
  CornerDownLeft,
  FileText,
  Filter,
  MessageCircle,
  MessagesSquare,
  Pin,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { safeError, short, threadById, useData, when } from '../../core/app'
import { selected } from '../../core/material'
import type { Attachment } from '../../core/types'
import MaterialPreview from '../../ui/MaterialPreview'
import { formatBytes } from '../../shared/lan'
import { fileMatches, fileQuery, type ProjectQuote } from './project'
import { DocumentRange } from './DocumentRange'
import { documentGroup } from '../../code/project-documents'
import { useProjectFiles } from './useProjectFiles'
import { localDestination, useHistory } from './useHistory'
import { readReply, readTranscript, normal, sample, wordsFor } from './history'
import ChatQuote, { chatTime, type ChatSelection } from './ChatQuote'
import { CodeRange } from './CodeRange'
import { Modal, Spinner, errorCaption } from '../../ui/primitives'
import { kinds, records, suggestions, textOf, type Source, type Group } from './catalog'
import { placeAt, quotation } from './find'
import { stillHere, type Session } from './useMention'
import './quote.css'
import './project.css'

type Props = {
  session: Session
  area: RefObject<HTMLTextAreaElement | null>
  keys: RefObject<((key: string) => void) | undefined>
  finish: (result?: ReturnType<typeof placeAt>) => void
}
const icons = {
  笔记: BookOpen,
  作品: FileText,
  回复: MessageCircle,
  对话: MessagesSquare,
  代码: Code2,
  文字稿: AudioLines,
}

function hitText(item: Source, term: string) {
  if (item.group === '对话') return item.content
  const hay = normal(item.content)
  const key = wordsFor(term).find((word) => hay.includes(word))
  return sample(item.content, key ? hay.indexOf(key) : 0)
}

function measure(area: HTMLTextAreaElement, panel: HTMLElement) {
  const space = window.visualViewport
  const top = space?.offsetTop || 0
  const height = space?.height || innerHeight
  const width = space?.width || innerWidth
  const rect = area.getBoundingClientRect()
  if (!rect.width) {
    panel.style.visibility = 'hidden'
    return
  }
  panel.style.visibility = 'visible'
  const start = area.closest('.compose-shell')?.getBoundingClientRect() ?? rect
  const upper = start.top - top - 11,
    lower = height + top - start.bottom - 11
  const up = upper >= Math.min(290, height * 0.44) || upper > lower
  const y = up ? Math.max(120, start.top - 6) : Math.min(top + height - 120, start.bottom + 6)
  const w = Math.min(484, width - 20, Math.max(285, start.width))
  const x = Math.max(10, Math.min(width - w - 10, start.left))
  const h = Math.max(120, Math.min(382, up ? upper : lower))
  Object.assign(panel.style, {
    width: w + 'px',
    left: x + 'px',
    top: y + 'px',
    transform: up ? 'translateY(-100%)' : 'none',
    maxHeight: h + 'px',
  })
}

export default function Chooser({ session, area, keys, finish }: Props) {
  const [tabs, showTabs] = useState<string>()
  const project = useProjectFiles(session, tabs)
  const specific = !!project.folder
  const [base, initialize] = useState(() => (specific ? undefined : records(session.project)))
  const [works, add] = useState<Source[]>([])
  const [waiting, wait] = useState(true)
  const [wide, open] = useState(session.browser)
  const [search, find] = useState(session.query)
  const [kind, filter] = useState<Group>(specific ? '代码' : '全部')
  const [limit, more] = useState(50)
  const [loading, load] = useState('')
  const [failure, fail] = useState('')
  const [sourceIssue, alert] = useState('')
  const [focus, move] = useState(0)
  const [reading, read] = useState<{ item: Source; file: Attachment; code?: ProjectQuote }>()
  const [chat, quote] = useState<ChatSelection>()
  const originThread = reading?.item.origin?.thread
  const original = useData((s) => (originThread ? s.threads.find((t) => t.id === originThread) : undefined))
  const placed = useRef<ReturnType<typeof placeAt> | undefined>(undefined)
  const alive = useRef(true)
  const panel = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const term = wide ? search : session.query
  const editorOnly = wide && !specific && !!tabs && tabs === project.editor?.lease
  const codeOnly = (specific || editorOnly) && kind === '代码'
  const history = useHistory(session, term, kind)
  const historyOnly = kind === '对话' || kind === '回复'
  const pending = history.pending || (!codeOnly && !historyOnly && (!base || waiting))
  const query = useMemo(() => fileQuery(term), [term])
  const choices = useMemo(
    () =>
      codeOnly
        ? fileMatches(project.files, query)
        : suggestions([...(base?.rows ?? []), ...history.rows, ...works, ...project.files], term, kind),
    [base, works, term, kind, query, codeOnly, project.files, history.rows],
  )
  // Load the local summary index before enabling keyboard selection. A title match
  // from that index can rank above a recent message.
  const shown = pending ? [] : choices.slice(0, wide ? limit : 6)
  const active = Math.min(focus, Math.max(0, shown.length - 1))
  const filters = [
    ...(specific ? ['代码' as const] : []),
    ...kinds.filter(
      (g) =>
        g !== '代码' &&
        (g !== '本项目' || !!session.project) &&
        (g !== '对话' || history.available) &&
        (g !== '回复' || history.local),
    ),
  ]
  if (wide && project.editor) filters.splice(1, 0, '代码')
  function selectGroup(next: Group) {
    showTabs(next === '代码' ? project.editor?.lease : undefined)
    if (next !== '代码' && next !== '对话' && next !== '回复' && !base) initialize(records(session.project))
    filter(next)
    fail('')
  }
  useLayoutEffect(() => {
    if (tabs && project.editor?.lease !== tabs) {
      showTabs(undefined)
      filter('全部')
      read(undefined)
      fail('编程台已切换，请重新选择要引用的标签。')
    }
  }, [tabs, project.editor?.lease])
  useEffect(() => {
    alive.current = true
    if (!base)
      return () => {
        alive.current = false
      }
    let live = true
    void Promise.allSettled([
      import('../../studio/library')
        .then((m) => m.listStudioItems(base.owner))
        .then((items) => base.extend(items)),
      import('../../listen/references').then((m) => m.mentions(base.owner)),
    ])
      .then((results) => {
        if (!live) return
        add(results.flatMap((t) => (t.status === 'fulfilled' ? t.value : [])))
        const failure = results.find((t) => t.status === 'rejected')
        if (failure?.status === 'rejected') alert(safeError(failure.reason))
      })
      .catch((e) => {
        if (live) alert(safeError(e))
      })
      .finally(() => {
        if (live) wait(false)
      })
    return () => {
      alive.current = false
      live = false
    }
  }, [base])
  useLayoutEffect(() => {
    if (wide || reading || chat) return
    const node = panel.current,
      entry = area.current
    if (!node || !entry) return
    const screen = window.visualViewport
    const update = () => measure(entry, node)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(entry)
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    screen?.addEventListener('resize', update)
    screen?.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
      screen?.removeEventListener('resize', update)
      screen?.removeEventListener('scroll', update)
    }
  }, [area, wide, reading, chat])
  useLayoutEffect(() => {
    more(50)
    move(0)
    if (list.current) list.current.scrollTop = 0
  }, [term, kind, wide])
  const replyText = (item: Source) => {
    const origin = item.origin
    if (!origin?.answer || !stillHere(session) || !localDestination(session)) return ''
    return readReply(threadById(origin.thread), origin.answer, item.name)
  }
  const verifyReply = (item: Source, preview = false) => {
    if (!item.origin) return item
    const content = replyText(item)
    if (!content || (!preview && content !== item.content))
      throw Error('原回复或当前对话已变化，请重新选择。')
    return { ...item, content }
  }
  useLayoutEffect(() => {
    if (!reading?.item.origin) return
    const { item } = reading
    if (
      !history.local ||
      !original ||
      !item.origin?.answer ||
      readReply(original, item.origin.answer, item.name) !== item.content
    ) {
      read(undefined)
      fail('原回复已变化或不再可用，请重新选择。')
    }
  }, [original, reading, history.local])
  const pick = async (item: Source) => {
    if (loading) return
    fail('')
    load(item.key)
    try {
      if (item.group === '对话') {
        if (!item.origin || !localDestination(session) || !stillHere(session)) return
        const thread = item.origin.thread
        quote({
          thread,
          query: item.origin.bodyQuery ?? term,
          transcript: readTranscript(threadById(thread)),
        })
        return
      }
      item = verifyReply(item, true)
      const code = item.file ? await project.read(item.file, query) : undefined
      const file = code?.file ?? (await textOf(item))
      if (!alive.current || !stillHere(session)) return
      read({ item, file, code })
    } catch (error) {
      if (alive.current && stillHere(session)) fail(safeError(error))
    } finally {
      load('')
    }
  }
  useEffect(() => {
    const old = reading?.item.file
    if (old && project.project?.lease !== old.lease) {
      read(undefined)
      fail('项目已切换，请重新选择要引用的文件。')
    }
  }, [project.project?.lease, reading])
  const browse = (all = false) => {
    if (all) selectGroup('全部')
    find(session.query)
    open(true)
  }
  const browseChats = () => {
    selectGroup('对话')
    browse()
  }
  async function refresh() {
    if (loading) return
    fail('')
    load('project-refresh')
    try {
      await project.refresh()
      move(0)
      if (list.current) list.current.scrollTop = 0
    } catch (e) {
      fail(safeError(e))
    } finally {
      load('')
    }
  }
  async function reopen() {
    if (!project.folder || loading) return
    const { openFolders } = await import('../../folders/state')
    if (!alive.current || !stillHere(session)) return
    finish()
    openFolders({ intent: 'bind', threadId: session.thread, folderId: project.folder.id })
  }
  const keyPress = (key: string) => {
    if (loading || reading || pending || chat) return
    if (codeOnly && query.invalid) return
    if (key === 'Enter' || key === 'Tab') {
      if (shown[active]) void pick(shown[active])
      else if (!wide && codeOnly && key === 'Tab' && history.available) browseChats()
      else if (!wide) browse()
      return
    }
    const n = shown.length
    if (!n) return
    const index = (active + (key === 'ArrowDown' ? 1 : n - 1)) % n
    move(index)
    const item = list.current?.querySelectorAll<HTMLElement>('.ly-at-choice')[index]
    item?.scrollIntoView({ block: 'nearest' })
  }
  useLayoutEffect(() => {
    keys.current = keyPress
    return () => {
      keys.current = undefined
    }
  })
  const insert = (file: Attachment, inline: boolean) => {
    if (!stillHere(session)) throw Error('草稿或资料空间已切换，请重新选择。')
    const asText = inline || !!session.remote
    const result = placeAt(session, asText ? quotation(file.name, file.text || '') : '')
    if (asText && result.draft.length > 60000)
      throw Error('写进提问的文字过长，请截取选段，或改用文件传输。')
    if (!asText) selected(file)
    placed.current = result
  }
  const code = reading?.code
  if (chat)
    return (
      <ChatQuote
        source={chat}
        close={() => {
          quote(undefined)
          if (!wide)
            requestAnimationFrame(() => {
              if (stillHere(session)) area.current?.focus({ preventScroll: true })
            })
        }}
        attach={(file) => {
          if (!alive.current || !stillHere(session) || !localDestination(session))
            throw Error('当前草稿已变化，请重新选择。')
          insert(file, false)
          finish(placed.current)
        }}
      />
    )
  if (reading)
    return (
      <MaterialPreview
        file={reading.file}
        quote={{
          remote: session.remote,
          source: editorOnly
            ? (code?.source ?? reading.item.label) + ' · ' + short(project.editor!.name, 28)
            : (code?.source ?? reading.item.label),
          inline: (file) => insert(file, true),
          range: code
            ? (control) =>
                code.document ? (
                  <DocumentRange doc={code.document} path={code.path} control={control} />
                ) : (
                  <CodeRange source={code} control={control} />
                )
            : undefined,
          check: code
            ? (file, value, inline) => project.attach(code, file, value, inline)
            : reading.item.origin
              ? async (_, value) => {
                  verifyReply(reading.item)
                  return value
                }
              : undefined,
        }}
        change={(file) => insert(file, false)}
        close={() => {
          if (placed.current) finish(placed.current)
          else {
            read(undefined)
            if (!wide)
              requestAnimationFrame(() => {
                if (stillHere(session)) area.current?.focus({ preventScroll: true })
              })
          }
        }}
      />
    )
  const content = (
    <div ref={list} className="ly-at-results" role="group" aria-label="引用候选">
      {failure && errorCaption(failure)}
      {codeOnly && !project.project && (
        <div className="ly-at-empty" role="status">
          <p>本对话的「{project.folder?.name}」尚未打开。请在项目文件夹中核对。</p>
          <button type="button" className="text-btn" onClick={() => void reopen()}>
            项目文件夹
            <ArrowRight size={15} />
          </button>
        </div>
      )}
      {codeOnly && query.invalid && (
        <p className="ly-at-empty" role="status">
          请补全行号，例如 app.ts:8-16
        </p>
      )}
      {shown.map((item, i) => {
        const Icon = item.file?.kind === 'document' ? FileText : icons[item.group]
        return (
          <button
            key={item.key}
            className="ly-at-choice"
            data-active={i === active}
            data-kind={item.group}
            aria-label={item.label + ' · ' + item.name}
            disabled={!!loading || (!!item.file && !!query.invalid)}
            title={item.file?.path}
            onClick={() => void pick(item)}
            onMouseDown={(e) => e.preventDefault()}
          >
            <span className="ly-at-icon">
              <Icon size={17} />
            </span>
            <span className="ly-at-label">
              <b>
                {item.pinned && <Pin size={12} />}
                {item.file?.basename ?? item.name}
              </b>
              <small>
                {item.label}
                {item.file?.size !== undefined ? ' · ' + formatBytes(item.file.size) : ''}
                {item.file && query.lines
                  ? (item.file.kind === 'document' ? ' · 第 ' : ' · L') +
                    query.lines.from +
                    (query.lines.to === query.lines.from ? '' : '–' + query.lines.to) +
                    (item.file.kind === 'document' ? ' ' + documentGroup(item.file.path) : '')
                  : ''}
                {item.project && !item.label.includes('同文件夹') ? ' · 本项目' : ''}
                {item.group !== '代码' && ' · ' + (item.origin ? chatTime(item.time) : when(item.time))}
                {wide && item.tags ? ' · ' + short(item.tags, 30) : ''}
              </small>
              {item.file && item.file.path !== item.file.basename && (
                <span className="ly-at-path" dir="ltr">
                  {item.file.path}
                </span>
              )}
              {item.origin ? (
                <span className={wide ? '' : 'ly-at-chat-hit'}>{hitText(item, term)}</span>
              ) : (
                wide && item.content && <span>{short(item.content.replace(/\s+/g, ' '), 130)}</span>
              )}
            </span>
            {item.key === loading ? (
              <Spinner />
            ) : i === active ? (
              <CornerDownLeft size={15} />
            ) : (
              <ChevronRight size={15} />
            )}
          </button>
        )
      })}
      {!shown.length && (!codeOnly || (project.project && !query.invalid)) && (
        <p className="ly-at-empty" role="status">
          {pending
            ? '正在取本机清单…'
            : codeOnly
              ? editorOnly
                ? '已打开的标签中没有匹配的文件。'
                : term
                  ? '当前项目里没有匹配的文件。试试文件名或相对路径。'
                  : '当前项目没有可引用的文件。'
              : term
                ? '没找到匹配的资料。可换个关键词，或按 Esc 保留原文字。'
                : '当前没有可用资料。可先保存笔记、文稿或回复。'}
        </p>
      )}
      {!codeOnly && !historyOnly && sourceIssue && errorCaption(sourceIssue)}
      {codeOnly && project.truncated && (
        <p className="ly-at-empty">项目清单只包含部分文件，可在编程台检查其他路径。</p>
      )}
      {wide && choices.length > limit && (
        <button className="text-btn ly-at-next" onClick={() => more((n) => n + 50)}>
          继续显示 · 还有 {choices.length - limit} 项<ArrowRight size={15} />
        </button>
      )}
    </div>
  )
  const refreshButton = specific && codeOnly && project.project?.kind === 'desktop' && (
    <button
      type="button"
      className="icon-btn"
      aria-label="刷新项目文件列表"
      title="刷新项目文件列表"
      disabled={!!loading}
      onClick={() => void refresh()}
    >
      {loading === 'project-refresh' ? <Spinner /> : <RefreshCw size={15} />}
    </button>
  )
  if (wide)
    return (
      <Modal
        title={
          editorOnly
            ? '引用编程台内容'
            : codeOnly
              ? '引用项目文件'
              : kind === '对话'
                ? '查找本机对话'
                : '从本机选取文字'
        }
        hint={
          editorOnly
            ? '「' + project.editor!.name + '」 · 仅显示编程台已打开的标签和选段。不会关联文件夹。'
            : codeOnly
              ? '仅搜索「' + project.folder?.name + '」的文件名和相对路径。选中后才读取，预览只在本机显示。'
              : kind === '对话'
                ? '按标题、提问或回答查找。选取问答或片段后再加入草稿。'
                : '按名称或摘要查找，选中后可以核对原文。搜索和预览只在本机进行。'
        }
        extra="ly-at-library"
        close={() => finish()}
      >
        <div className="search-box">
          <Search size={16} />
          <input
            aria-label="查找可引用的资料"
            maxLength={historyOnly ? 600 : undefined}
            placeholder={
              codeOnly
                ? specific && project.project?.kind === 'desktop'
                  ? '文件名、路径、报告.pdf:2-5 或 app.ts:8-16'
                  : '文件名、路径或 app.ts:8-16'
                : kind === '对话'
                  ? '查找标题、提问或回答'
                  : history.available
                    ? '查找对话、笔记、作品和回复'
                    : '查找笔记、作品和回复'
            }
            autoFocus
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.nativeEvent.isComposing ||
                e.nativeEvent.keyCode === 229 ||
                !['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)
              )
                return
              e.preventDefault()
              keyPress(e.key)
            }}
          />
          {refreshButton}
        </div>
        <div className="categories" role="group" aria-label="资料范围">
          {filters.map((g) => (
            <button key={g} data-active={g === kind} onClick={() => selectGroup(g)}>
              {g === kind && <Check size={13} />}
              {g === '代码' ? (specific ? '项目文件' : '编程台已打开') : g}
            </button>
          ))}
        </div>
        {content}
        {editorOnly ? (
          <p className="footnote">
            引用已打开的编辑器副本，不读取其他文件。可在预览中调整行号，确认后加入草稿。
          </p>
        ) : codeOnly ? (
          <p className="footnote">
            可引用磁盘或内置项目中的已保存版本。文件有草稿时优先读取未保存内容。添加前可选取行号、编辑副本或遮去常见标识。
          </p>
        ) : historyOnly ? (
          <p className="footnote">
            {kind === '回复' ? '单条回复按最近 700 条查找。' : ''}
            跳过私密、归档、跨设备、窗口操作和未完成的问答。
          </p>
        ) : (
          <p className="footnote">
            作品按标题和摘要匹配。工作簿、PDF 和文献资料可能含私人内容，请先挑选需要的文字。
          </p>
        )}
      </Modal>
    )
  return createPortal(
    <div ref={panel} className="ly-at-picker">
      <header>
        <span>
          <AtSign size={14} />
          {session.remote ? (
            '摘录放入回复'
          ) : codeOnly ? (
            <button
              type="button"
              className="ly-at-open-files"
              title={project.folder?.name}
              aria-label="展开项目文件"
              onClick={() => browse()}
            >
              项目文件 · {project.folder?.name}
            </button>
          ) : (
            '引用本机文字'
          )}
          {pending && <Spinner />}
        </span>
        <div className="row">
          {refreshButton}
          {history.available && (
            <button type="button" className="text-btn" onClick={browseChats}>
              对话
            </button>
          )}
          <button className="text-btn" onClick={() => browse(true)}>
            <Filter size={13} />
            全部资料
          </button>
          <button className="icon-btn" aria-label="收起引用候选" onClick={() => finish()}>
            <X size={15} />
          </button>
        </div>
      </header>
      {content}
    </div>,
    document.body,
  )
}
