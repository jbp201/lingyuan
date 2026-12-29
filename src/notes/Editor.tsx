import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Bold,
  CalendarDays,
  Check,
  CheckSquare,
  Code2,
  Columns2,
  Copy,
  Download,
  Ellipsis,
  Eye,
  FileDown,
  FileText,
  GraduationCap,
  Heading2,
  History,
  Italic,
  LibraryBig,
  Languages,
  Link2,
  List,
  NotebookPen,
  Pin,
  Quote,
  RotateCcw,
  Share2,
  Trash2,
} from 'lucide-react'
import { go, id, newChat, openPlan, openStudio, scope, toast, useData, warn, when } from '../core/app'
import type { Note, NoteSnapshot } from '../core/types'
import { attachNote } from '../core/material'
import { openPdfExport } from '../core/pdf'
import { platform, isDesktop } from '../platform'
import { saveNewDesktopFile } from '../platform/desktop'
import { copyText } from '../core/clipboard'
import { Confirm, IconButton, Modal, Row, Spinner } from '../ui/primitives'
import { beginSend } from '../ui/Reach'
import { titleOf, trashNote } from './library'
import { useNote } from './session'

const Markdown = lazy(() => import('../ui/Markdown').then((m) => ({ default: m.Markdown })))
const formats = [
  ['二级标题', Heading2, '## ', '', '标题'],
  ['粗体', Bold, '**', '**', '重点'],
  ['斜体', Italic, '*', '*', '斜体'],
  ['无序列表', List, '- ', '', '事项'],
  ['待办清单', CheckSquare, '- [ ] ', '', '待办事项'],
  ['引用', Quote, '> ', '', '原文'],
  ['代码', Code2, '`', '`', '代码'],
  ['链接', Link2, '[', '](https://)', '链接名称'],
] as const
const modeLabels = [
  ['edit', '编辑', NotebookPen],
  ['preview', '预览', Eye],
  ['split', '分栏', Columns2],
] as const

export function Editor({
  initial,
  close,
  onCopy,
}: {
  initial: Note
  close: () => void
  onCopy: (item: Note) => void
}) {
  const { state, draft, edit, save, discard, restore, checkpoint, error } = useNote(initial)
  const [mode, view] = useState<'edit' | 'preview' | 'split'>('edit')
  const [dialog, open] = useState<'actions' | 'history' | 'delete'>()
  const [version, read] = useState<NoteSnapshot>()
  const projects = useData((s) => s.projects)
  const body = useRef<HTMLTextAreaElement>(null)
  const title = useRef<HTMLInputElement>(null)
  const active = !!draft.content.trim()
  const stored = useData((s) => s.notes.some((n) => n.id === draft.id))
  const canPreview = draft.content.length < 350000
  const leave = async () => {
    try {
      await save()
      close()
    } catch (e) {
      warn(e)
    }
  }
  useEffect(() => {
    const back = (e: Event) => {
      if (e.defaultPrevented || document.querySelector('dialog[open],.drawer-dim')) return
      e.preventDefault()
      void leave()
    }
    window.addEventListener('lingyuan:back', back)
    if (!initial.title && !initial.content) title.current?.focus({ preventScroll: true })
    return () => window.removeEventListener('lingyuan:back', back)
  }, [])
  const insert = (prefix: string, end: string, hint: string) => {
    const input = body.current
    if (!input) return
    const start = input.selectionStart,
      to = input.selectionEnd
    const content = draft.content
    const picked = content.slice(start, to) || hint
    if (!end && start > 0 && content[start - 1] !== '\n') prefix = '\n' + prefix
    edit({ content: content.slice(0, start) + prefix + picked + end + content.slice(to) })
    requestAnimationFrame(() => {
      input.focus()
      input.setSelectionRange(start + prefix.length, start + prefix.length + picked.length)
    })
  }
  const carry = (action: (item: Note) => void) => {
    const owner = scope()
    void save()
      .then((item) => {
        if (item && owner === scope()) {
          open(undefined)
          return action(item)
        }
      })
      .catch(warn)
  }
  const toChat = (item: Note, text = '') => {
    newChat(text, { project: item.project })
    attachNote(item)
  }
  const exportMarkdown = () => {
    const download = isDesktop ? saveNewDesktopFile : platform.saveFile
    void download(
      titleOf(draft).replace(/[\\/:*?"<>|]/g, '_') + '.md',
      'text/markdown;charset=utf-8',
      new TextEncoder().encode('# ' + titleOf(draft) + '\n\n' + draft.content),
    )
      .then(() => {
        open(undefined)
        toast('已保存 Markdown 文稿。')
      })
      .catch(warn)
  }
  const history = draft.history || []
  const status =
    state === 'error'
      ? '保存失败'
      : state === 'writing'
        ? '正在保存'
        : state === 'changed'
          ? '编辑中'
          : stored
            ? '已保存 · ' + when(draft.updated)
            : '空白笔记'
  return (
    <article
      className="lyn-editor"
      data-mode={mode}
      aria-label="编辑笔记"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || document.querySelector('dialog[open]')) return
        if (e.key === 'Escape') {
          e.preventDefault()
          void leave()
        }
        if (e.ctrlKey || e.metaKey) {
          const key = e.key.toLowerCase()
          if (key === 's') {
            e.preventDefault()
            void save()
              .then(() => {
                checkpoint()
                toast('本机笔记已保存。')
              })
              .catch(warn)
          }
          if ((key === 'b' || key === 'i') && e.target === body.current) {
            e.preventDefault()
            const format = formats[key === 'b' ? 1 : 2]
            insert(format[2], format[3], format[4])
          }
        }
      }}
    >
      <header className="lyn-editor-bar">
        <IconButton icon={ArrowLeft} label="返回资料笔记" onClick={() => void leave()} />
        <span className="lyn-editor-status" data-error={!!error}>
          {status}
        </span>
        <span className="flex-1" />
        <IconButton
          icon={Pin}
          size={16}
          label={draft.pinned ? '取消置顶' : '置顶笔记'}
          active={draft.pinned}
          onClick={() => edit({ pinned: !draft.pinned })}
        />
        <IconButton
          icon={History}
          size={17}
          label="回看笔记版本"
          onClick={() => {
            read(undefined)
            open('history')
          }}
        />
        <IconButton icon={Ellipsis} label="笔记操作" onClick={() => open('actions')} />
        <button
          className="btn sm primary"
          disabled={!draft.content.trim() && !draft.title.trim() && !stored}
          onClick={() => void leave()}
        >
          <Check size={15} />
          保存笔记
        </button>
      </header>
      {error && (
        <p className="alert-panel" role="alert">
          {error} 可在笔记操作中先导出 Markdown。
        </p>
      )}
      <div className="lyn-sheet">
        <input
          className="lyn-title"
          aria-label="笔记标题"
          placeholder="笔记标题"
          value={draft.title}
          maxLength={160}
          ref={title}
          onChange={(e) => edit({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              body.current?.focus()
            }
          }}
        />
        <div className="lyn-fields">
          <select
            aria-label="笔记所属项目"
            value={draft.project || ''}
            onChange={(e) => edit({ project: e.target.value || undefined })}
          >
            <option value="">独立笔记</option>
            {projects.map((p) => (
              <option value={p.id} key={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <input
            value={draft.tags.join('，')}
            aria-label="笔记标签"
            placeholder="添加标签，逗号分隔"
            onChange={(e) => edit({ tags: e.target.value.split(/[,，]/).slice(0, 30) })}
          />
        </div>
        <div className="lyn-format">
          <div className="lyn-writing-tools">
            {mode !== 'preview' &&
              formats.map(([label, Icon, prefix, end, hint]) => (
                <button
                  key={label}
                  title={label}
                  aria-label={label}
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => insert(prefix, end, hint)}
                >
                  <Icon size={15} />
                </button>
              ))}
          </div>
          <div className="lyn-views">
            {modeLabels.map(([value, label, Icon]) => (
              <button
                key={value}
                title={label}
                aria-label={label}
                aria-pressed={mode === value}
                disabled={!canPreview && value !== 'edit'}
                onClick={() => view(value)}
              >
                <Icon size={14} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
        {!canPreview && <small className="footnote">长文本暂时只显示源文，导出会保留全部内容。</small>}
        <div className="lyn-panes">
          <textarea
            ref={body}
            data-note-body=""
            aria-label="笔记正文"
            placeholder="写下想法、会议记录或一段原文。支持 Markdown 和数学公式。"
            value={draft.content}
            onChange={(e) => edit({ content: e.target.value })}
          />
          {mode !== 'edit' && canPreview && (
            <section className="lyn-preview">
              <Suspense fallback={<Spinner />}>
                {active ? (
                  <Markdown text={draft.content} />
                ) : (
                  <p className="footnote">添加正文即可查看排版。</p>
                )}
              </Suspense>
            </section>
          )}
        </div>
        <footer className="lyn-foot">
          <small>
            {draft.content.length.toLocaleString()} 字符{draft.source ? ' · ' + draft.source : ''}
          </small>
          <button className="text-btn" disabled={!active} onClick={() => carry((n) => toChat(n))}>
            带入对话
            <ArrowUpRight size={14} />
          </button>
        </footer>
      </div>
      {dialog === 'actions' && (
        <Modal title="笔记操作" close={() => open(undefined)} small>
          <div className="group-list">
            <Row
              title="整理重点与下一步"
              icon={NotebookPen}
              note="将原笔记附在新对话中，发送前可修改要求。"
              onClick={
                !active
                  ? undefined
                  : () =>
                      carry((n) =>
                        toChat(n, '根据这份笔记梳理事实、仍需确认的问题和下一步。保留重要数字与原文依据。'),
                      )
              }
            />
            <Row
              title="加入知识库并提问"
              icon={LibraryBig}
              note="在本机建立文字索引，只提交你确认的摘录。"
              onClick={
                !active
                  ? undefined
                  : () =>
                      carry(async (item) => {
                        const owner = scope()
                        const { chatAbout } = await import('../knowledge/start-chat')
                        await chatAbout(item, owner)
                      })
              }
            />
            <Row
              title="送到双语精读"
              icon={Languages}
              note="打开独立副本，对照原文、译稿和术语。"
              onClick={
                active
                  ? () =>
                      carry((n) =>
                        go('bilingual', {
                          bilingualRequest: { id: id(), text: n.content, title: n.title },
                        }),
                      )
                  : undefined
              }
            />
            <Row
              title="做学习卡片"
              icon={GraduationCap}
              note="从笔记选词填空或制作问答，留一条回看原文的路径。"
              onClick={
                active
                  ? () =>
                      carry(async (n) => {
                        const owner = scope()
                        const { noteClips } = await import('../study/sources')
                        if (scope() === owner)
                          go('study', {
                            studyRequest: { id: id(), clips: noteClips(n.id, titleOf(n), n.content) },
                          })
                      })
                  : undefined
              }
            />
            <Row
              title="转为待办"
              icon={CalendarDays}
              onClick={() =>
                carry((n) => openPlan({ note: n.id, project: n.project, title: n.title, text: n.content }))
              }
            />
            <Row
              title="在科研办公继续写"
              icon={FileText}
              onClick={() =>
                carry((n) => openStudio({ kind: 'document', title: n.title, text: n.content }))
              }
            />
            <Row title="制作副本" icon={Copy} onClick={() => carry(onCopy)} />
            <Row
              title="发送到设备"
              icon={Share2}
              onClick={() => carry((n) => beginSend({ note: { title: n.title, text: n.content } }))}
            />
            <Row title="导出 Markdown" icon={Download} onClick={exportMarkdown} />
            <Row
              title="导出 PDF"
              icon={FileDown}
              onClick={() => {
                open(undefined)
                openPdfExport({ kind: 'text', title: titleOf(draft), text: draft.content })
              }}
            />
            <Row
              title="复制正文"
              icon={Copy}
              onClick={() =>
                void copyText(draft.content)
                  .then(() => {
                    open(undefined)
                    toast('已复制正文。')
                  })
                  .catch(warn)
              }
            />
            <Row title="移入回收站" icon={Trash2} onClick={() => open('delete')} />
          </div>
        </Modal>
      )}
      {dialog === 'history' && (
        <Modal
          title="历史版本"
          hint="每次重新打开并修改时，会保留编辑前的内容。最多保留 12 个版本，较长的笔记会更早整理旧版本。"
          close={() => open(undefined)}
        >
          {!version ? (
            <div className="group-list">
              {!history.length && (
                <p className="lyn-no-version">还没有历史版本。当前笔记会在本机自动保存。</p>
              )}
              {history.map((v) => (
                <Row
                  key={v.at}
                  title={titleOf(v)}
                  note={new Date(v.at).toLocaleString('zh-CN') + ' · ' + v.content.length + ' 字符'}
                  icon={History}
                  onClick={() => read(v)}
                />
              ))}
            </div>
          ) : (
            <div className="stack">
              <div className="row spread">
                <button className="text-btn" onClick={() => read(undefined)}>
                  <ArrowLeft size={15} />
                  所有版本
                </button>
                <button
                  className="btn primary"
                  onClick={() =>
                    void restore(version)
                      .then(() => {
                        open(undefined)
                        toast('已恢复，替换前的内容也保留在历史中。')
                      })
                      .catch(warn)
                  }
                >
                  <RotateCcw size={14} />
                  恢复这一版
                </button>
              </div>
              <h3>{titleOf(version)}</h3>
              <div className="lyn-history-text">{version.content}</div>
            </div>
          )}
        </Modal>
      )}
      {dialog === 'delete' && (
        <Confirm
          title="移入回收站？"
          action="移入回收站"
          danger
          close={() => open(undefined)}
          confirm={async () => {
            const current = await save()
            discard()
            if (current) trashNote(current)
            close()
          }}
        >
          原始文件和已经发出的对话内容保持不变。可以在资料笔记的回收站中恢复。
        </Confirm>
      )}
    </article>
  )
}
