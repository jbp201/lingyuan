import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpenText,
  ChevronRight,
  FilePlus2,
  FileText,
  GalleryHorizontalEnd,
  LibraryBig,
  NotebookPen,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { data, go, id, newest, short, show, toast, ui, useData, useUI, warn, when } from '../core/app'
import type { Note } from '../core/types'
import { attachmentTypes } from '../core/material'
import { Confirm, Empty, IconButton, Modal, Spinner } from '../ui/primitives'
import { Editor } from './Editor'
import { deletePermanently, fresh, ingestFiles, templates, titleOf, untrash, writeNote } from './library'
import './notes.css'

export default function Notes() {
  const notes = useData((s) => s.notes)
  const trash = useData((s) => s.noteTrash)
  const projects = useData((s) => s.projects)
  const requested = useUI((s) => s.noteId)
  const createRequest = useUI((s) => s.newNoteRequest)
  const [project, chooseProject] = useState(() => ui().project || '')
  const [q, search] = useState('')
  const [tag, tagBy] = useState('')
  const [section, choose] = useState<'all' | 'pinned' | 'trash'>('all')
  const [opened, display] = useState<Note | undefined>(() => notes.find((n) => n.id === requested))
  const [deleting, remove] = useState<Note>()
  const [batch, setBatch] = useState<{ progress: number; total: number }>()
  const [skipped, review] = useState<string[]>([])
  const [picking, pick] = useState(false)
  const task = useRef<AbortController | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const bin = section === 'trash'
  const list = useMemo(() => {
    const term = q.trim().toLowerCase()
    const pool = bin ? trash : notes
    return newest(
      pool.filter((item) => {
        if (
          !bin &&
          ((project && item.project !== project) ||
            (tag && !item.tags.includes(tag)) ||
            (section === 'pinned' && !item.pinned))
        )
          return false
        return (
          !term ||
          item.title.toLowerCase().includes(term) ||
          item.tags.some((t) => t.toLowerCase().includes(term)) ||
          item.content.toLowerCase().includes(term)
        )
      }),
    ).sort((a, b) => (bin ? (b.removed || 0) - (a.removed || 0) : Number(!!b.pinned) - Number(!!a.pinned)))
  }, [q, tag, project, notes, trash, bin, section])
  const categories = useMemo(
    () =>
      Array.from(
        new Set(
          notes
            .filter((n) => !project || n.project === project)
            .flatMap((n) => n.tags)
            .filter(Boolean),
        ),
      ),
    [notes, project],
  )

  useEffect(() => {
    if (!requested) {
      display(undefined)
      return
    }
    const existing = data().notes.find((n) => n.id === requested)
    if (!existing) return
    display(existing)
    search('')
    tagBy('')
    choose('all')
    if (project && existing.project !== project) chooseProject(existing.project || '')
  }, [requested])
  useEffect(() => {
    if (!createRequest || ui().newNoteRequest !== createRequest) return
    const space = data().projects.find((p) => p.id === ui().project)?.id
    const row = fresh(space)
    chooseProject(space || '')
    choose('all')
    search('')
    tagBy('')
    pick(false)
    display(row)
    show({ noteId: row.id, newNoteRequest: undefined })
  }, [createRequest])
  useEffect(() => {
    const stop = () => task.current?.abort()
    window.addEventListener('lingyuan:scope-leave', stop)
    return () => {
      stop()
      window.removeEventListener('lingyuan:scope-leave', stop)
    }
  }, [])
  function select(note?: Note) {
    show({ noteId: note?.id })
    display(note)
  }
  function create(title = '', text = '') {
    const row = fresh(project || undefined, title, text)
    choose('all')
    tagBy('')
    search('')
    pick(false)
    if (text) writeNote(row, undefined, false)
    select(row)
  }
  function copy(item: Note) {
    const duplicate = {
      ...item,
      id: id(),
      title: titleOf(item) + ' · 副本',
      history: undefined,
      pinned: false,
      created: Date.now(),
      updated: Date.now(),
    }
    select(writeNote(duplicate, undefined, false))
    toast('已创建独立副本。')
  }
  async function ingest(files: File[]) {
    if (!files.length) return
    task.current?.abort()
    const ctrl = (task.current = new AbortController())
    review([])
    try {
      const result = await ingestFiles(files, project || undefined, ctrl.signal, (progress) =>
        setBatch({ progress, total: files.length }),
      )
      if (ctrl.signal.aborted) return
      choose('all')
      tagBy('')
      search('')
      review(result.skipped)
      toast('已导入 ' + result.saved + ' 份，跳过 ' + result.skipped.length + ' 份。')
    } catch (e) {
      if (!ctrl.signal.aborted) warn(e)
    } finally {
      if (task.current === ctrl) setBatch(undefined)
    }
  }
  const shelf = (
    <div className="lyn-template-list">
      {templates.map((t, i) => {
        const Icon = [GalleryHorizontalEnd, BookOpenText, NotebookPen, FileText][i]
        return (
          <button key={t.name} onClick={() => create(t.name, t.text)}>
            <span className={'tone ' + ['teal', 'indigo', 'amber', 'blue'][i]}>
              <Icon size={18} />
            </span>
            <span className="row-data">
              <strong>{t.name}</strong>
              <small>{t.summary}</small>
            </span>
            <ChevronRight size={14} />
          </button>
        )
      })}
    </div>
  )
  return (
    <div className="lyn" data-editing={!!opened}>
      <aside className="lyn-rail">
        <header>
          <h2>
            {bin ? '回收站' : '资料笔记'} <small>{list.length}</small>
          </h2>
          <span className="flex-1" />
          <input
            type="file"
            ref={input}
            hidden
            multiple
            accept={attachmentTypes}
            onChange={(e) => {
              void ingest([...(e.target.files || [])])
              e.target.value = ''
            }}
          />
          <IconButton
            icon={Upload}
            label="导入资料"
            disabled={!!batch}
            onClick={() => input.current?.click()}
          />
          <IconButton icon={GalleryHorizontalEnd} label="笔记模板" onClick={() => pick(true)} />
          <button className="btn sm primary" onClick={() => create()}>
            <Plus size={15} />
            笔记
          </button>
        </header>
        <div className="search-box">
          <Search size={15} />
          <input
            type="search"
            aria-label="查找笔记"
            placeholder="搜索标题、正文或标签"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <div className="lyn-categories">
          {(['all', 'pinned', 'trash'] as const).map((key, i) => (
            <button
              aria-pressed={key === section}
              key={key}
              onClick={() => {
                choose(key)
                if (key === 'trash') select()
              }}
            >
              {['全部', '已置顶', '回收站'][i]}
              {key === 'trash' && trash.length ? ' · ' + trash.length : ''}
            </button>
          ))}
        </div>
        {!bin && (!!projects.length || !!categories.length) && (
          <div className="lyn-filter">
            {projects.length > 0 && (
              <select
                aria-label="筛选项目"
                value={project}
                onChange={(e) => {
                  chooseProject(e.target.value)
                  tagBy('')
                }}
              >
                <option value="">所有项目</option>
                {projects.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            )}
            {categories.length > 0 && (
              <select aria-label="筛选标签" value={tag} onChange={(e) => tagBy(e.target.value)}>
                <option value="">所有标签</option>
                {categories.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {batch && (
          <div className="lyn-batch">
            <Spinner />
            正在导入 {batch.progress} / {batch.total}
            <button className="text-btn" onClick={() => task.current?.abort()}>
              停止
            </button>
          </div>
        )}
        {!!skipped.length && (
          <details className="lyn-skip">
            <summary>{skipped.length} 个文件无可读文字或格式不支持</summary>
            <p>{skipped.slice(0, 16).join('、')}</p>
          </details>
        )}
        <div className="lyn-records">
          {list.map((n) =>
            bin ? (
              <div className="lyn-bin-item" key={n.id}>
                <span className="row-data">
                  <strong>{titleOf(n)}</strong>
                  <small>移入于 {when(n.removed || n.updated)}</small>
                </span>
                <IconButton
                  label="恢复笔记"
                  icon={RotateCcw}
                  onClick={() => {
                    const restored = untrash(n)
                    choose('all')
                    select(restored)
                    toast('笔记已恢复。')
                  }}
                />
                <IconButton label="永久删除" icon={Trash2} onClick={() => remove(n)} />
              </div>
            ) : (
              <button
                className="lyn-note-entry"
                key={n.id}
                data-active={opened?.id === n.id}
                onClick={() => select(n)}
              >
                <span>
                  {n.pinned && <Pin size={12} />} <b>{titleOf(n)}</b> <time>{when(n.updated)}</time>
                </span>
                <p>
                  {short(
                    n.content.slice(Math.max(0, n.content.toLowerCase().indexOf(q.toLowerCase()) - 24)),
                    108,
                  ) || '暂无正文'}
                </p>
                {n.tags.length > 0 && (
                  <div>
                    {n.tags.slice(0, 4).map((t) => (
                      <small key={t}>#{t}</small>
                    ))}
                  </div>
                )}
              </button>
            ),
          )}
          {!list.length && (
            <Empty
              icon={bin ? Trash2 : NotebookPen}
              title={bin ? '回收站是空的' : q || tag ? '没有匹配的笔记' : '还没有笔记'}
              hint={bin ? '移入回收站后可以手动恢复。' : '可导入文稿、表格、图片和 PDF，也能从模板开始。'}
              action={
                bin ? undefined : (
                  <button className="btn" onClick={() => pick(true)}>
                    选择笔记模板
                  </button>
                )
              }
            />
          )}
        </div>
        <button
          className="lyn-knowledge"
          onClick={() => go('knowledge', { project: project || undefined })}
        >
          <LibraryBig size={16} />
          从知识库查找证据
          <ChevronRight size={14} />
        </button>
      </aside>
      {opened ? (
        <Editor key={opened.id} initial={opened} onCopy={copy} close={() => select()} />
      ) : (
        <div className="lyn-landing">
          <div>
            <div className="lyn-pencil">
              <NotebookPen size={26} />
            </div>
            <h1>从一页笔记开始</h1>
            <p>支持 Markdown、公式和表格。编辑自动保存在本机，可回看历史版本。</p>
            <div className="row wrap">
              <button className="btn primary" onClick={() => create()}>
                <FilePlus2 size={16} />
                空白笔记
              </button>
              <button className="btn" onClick={() => input.current?.click()}>
                <Upload size={16} />
                导入资料
              </button>
            </div>
            {shelf}
          </div>
        </div>
      )}
      {picking && (
        <Modal title="选择笔记模板" close={() => pick(false)}>
          {shelf}
        </Modal>
      )}
      {deleting && (
        <Confirm
          title="永久删除笔记和历史版本？"
          danger
          action="永久删除"
          close={() => remove(undefined)}
          confirm={() => {
            deletePermanently(deleting)
            remove(undefined)
          }}
        >
          《{titleOf(deleting)}》将无法从当前资料库恢复。不会移除对话摘录或已导出的副本。
        </Confirm>
      )}
    </div>
  )
}
