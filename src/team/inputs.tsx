import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  ChevronDown,
  FilePlus2,
  FileText,
  FolderOpen,
  Paperclip,
  Search,
  X,
} from 'lucide-react'
import { show, useData } from '../core/app'
import { asMaterial, attachmentTypes } from '../core/material'
import { allSkills } from '../core/skills'
import type { Attachment } from '../core/types'
import type { StudioSummary } from '../studio/contract'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import { routeTitle } from './plans'
import { letters } from './presets'
import { references } from './records'
import type { Desk } from './session'
import type { TeamRecord } from './contracts'

export function Badge({ index }: { index: number }) {
  return (
    <span className="lyt-badge" data-letter={letters[index] ?? 'E'}>
      {letters[index] ?? '稿'}
    </span>
  )
}
export function BindingPicker({
  value,
  change,
  label,
  omit = [],
}: {
  value: string
  change: (id: string) => void
  label: string
  omit?: string[]
}) {
  const list = useData((s) => s.bindings)
  const active = useData((s) => s.activeBinding)
  const chosen = list.find((item) => item.id === (value || active))
  if (!list.length)
    return (
      <button className="text-btn" onClick={() => show({ activeDialog: 'route' })}>
        连接模型方案
      </button>
    )
  return (
    <label className="lyt-select" title={routeTitle(chosen)}>
      <select aria-label={label} value={chosen?.id ?? ''} onChange={(e) => change(e.target.value)}>
        {!chosen && (
          <option value="" disabled>
            {value ? '原方案已移除' : '选择模型方案'}
          </option>
        )}
        {list.map((item) => (
          <option value={item.id} key={item.id} disabled={item.id !== value && omit.includes(item.id)}>
            {routeTitle(item)}
          </option>
        ))}
      </select>
      <ChevronDown size={13} />
    </label>
  )
}

export function SkillPicker({
  value,
  change,
  label,
}: {
  value: string
  change: (id: string) => void
  label: string
}) {
  useData((s) => s.skills)
  const roles = allSkills()
  return (
    <label className="lyt-select">
      <select value={value} aria-label={label} onChange={(event) => change(event.target.value)}>
        <option value="">不指定技能</option>
        {value && !roles.some((item) => item.id === value) && (
          <option disabled value={value}>
            原技能已移除
          </option>
        )}
        {[...new Set(roles.map((item) => item.group))].map((group) => (
          <optgroup key={group} label={group}>
            {roles
              .filter((role) => role.group === group)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <ChevronDown size={13} />
    </label>
  )
}

export function AddSource({ desk, doc, close }: { desk: Desk; doc: TeamRecord; close: () => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [mode, select] = useState<'notes' | 'office'>('notes')
  const [search, word] = useState('')
  const [items, list] = useState<StudioSummary[]>()
  const [busy, work] = useState(false)
  const [error, warn] = useState('')
  const notes = useData((state) => state.notes)
  const include = (title: string) => title.toLowerCase().includes(search.trim().toLowerCase())
  const chosen = (key: string) => doc.attachments.some((item) => item.id === key)
  useEffect(() => {
    if (mode !== 'office' || items) return
    let active = true
    void import('../studio/library')
      .then((module) => module.listStudioItems(desk.owner))
      .then((rows) => {
        if (active) list(rows)
      })
      .catch(() => {
        if (active) warn('未能读取本机作品。')
      })
    return () => {
      active = false
    }
  }, [desk, mode, items])
  async function load(action: () => Promise<Attachment[]>) {
    work(true)
    warn('')
    try {
      const added = await action()
      desk.attach(doc.id, added)
      close()
    } catch (error) {
      warn(error instanceof Error ? error.message : '未能读取材料。')
    } finally {
      work(false)
    }
  }
  async function local(files: File[]) {
    if (!files.length) return
    await load(async () => {
      if (files.length + doc.attachments.length > 8) throw new Error('最多附上 8 份材料。')
      const output = []
      for (const item of files) output.push(await asMaterial(item))
      return output
    })
  }
  function attach(key: string, name: string, text: string, kind: 'note' | 'studio'): Attachment {
    if (!text.trim()) throw new Error('没有可提取的文字。')
    return { id: key, name, size: new Blob([text]).size, text, kind }
  }
  const available = mode === 'notes' ? notes : (items ?? [])
  return (
    <Modal
      title="共享材料"
      extra="lyt-modal"
      hint="只读取你选择的材料。提交后，每位参与本轮的成员都会收到副本。"
      close={() => {
        if (!busy) close()
      }}
    >
      <input
        ref={file}
        type="file"
        accept={attachmentTypes}
        multiple
        hidden
        onChange={(event) => {
          void local(Array.from(event.target.files ?? []))
          event.target.value = ''
        }}
      />
      <button className="lyt-upload" disabled={busy} onClick={() => file.current?.click()}>
        {busy ? <Spinner /> : <FilePlus2 size={21} />}
        <span>
          从本机选择文件<small>PDF、Office、图片或文本，最多 8 份</small>
        </span>
      </button>
      <div className="lyt-tabs">
        <button data-active={mode === 'notes'} onClick={() => select('notes')}>
          <BookOpen size={15} />
          我的资料
        </button>
        <button data-active={mode === 'office'} onClick={() => select('office')}>
          <FolderOpen size={15} />
          Office 作品
        </button>
      </div>
      <div className="search-box">
        <Search size={15} />
        <input value={search} placeholder="按标题查找" onChange={(e) => word(e.target.value)} />
      </div>
      <div className="lyt-options">
        {available
          .filter((item) => include(item.title))
          .map((item) => (
            <button
              key={item.id}
              disabled={busy || chosen(item.id)}
              onClick={() =>
                void load(async () => {
                  if ('content' in item) return [attach(item.id, item.title, item.content, 'note')]
                  const { readStudioText } = await import('../studio/library')
                  return [attach(item.id, item.title, await readStudioText(item.id, desk.owner), 'studio')]
                })
              }
            >
              <FileText size={16} />
              <span>{item.title}</span>
              {chosen(item.id) ? <Check size={15} /> : <small>添加</small>}
            </button>
          ))}
        {mode === 'office' && !items && !error ? (
          <Spinner />
        ) : (
          !available.some((item) => include(item.title)) && <p className="footnote">没有匹配的材料。</p>
        )}
      </div>
      {error && <p className="alert-panel">{error}</p>}
    </Modal>
  )
}

export function SourceView({ file, close }: { file: Attachment; close: () => void }) {
  const [query, search] = useState('')
  const text = file.text ?? ''
  const key = query.trim().toLowerCase()
  const parts = key ? text.split('\n').filter((line) => line.toLowerCase().includes(key)) : []
  return (
    <Modal
      title={file.name}
      hint={
        text
          ? '已提取 ' + text.length.toLocaleString() + ' 字，实际发送片段以提交预览为准。'
          : '仅选用本机图片。'
      }
      wide
      extra="lyt-modal"
      close={close}
    >
      {file.image && <img className="lyt-photo" src={file.image} alt={file.name} />}
      {text && (
        <>
          <div className="search-box">
            <Search size={14} />
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="查找材料中的原句"
            />
          </div>
          <pre className="lyt-source">{key ? parts.join('\n\n') || '未找到匹配行。' : text}</pre>
        </>
      )}
    </Modal>
  )
}
export function Materials({
  doc,
  edit,
  view,
}: {
  doc: TeamRecord
  edit?: Desk
  view: (file: Attachment) => void
}) {
  const items = references(doc)
  const [adding, add] = useState(false)
  return (
    <div className="lyt-materials">
      {edit && (
        <button className="lyt-add-source" onClick={() => add(true)} disabled={doc.attachments.length >= 8}>
          <Paperclip size={15} />
          添加材料
        </button>
      )}
      {doc.attachments.map((file) => (
        <div className="lyt-source-pill" key={file.id}>
          <button onClick={() => view(file)} title={file.name}>
            <small>{file.text ? 'D' + (items.indexOf(file) + 1) : '图片'}</small>
            <span>{file.name}</span>
          </button>
          {edit && (
            <IconButton
              label={'移除 ' + file.name}
              size={12}
              icon={X}
              onClick={() => edit.detach(file.id)}
            />
          )}
        </div>
      ))}
      {adding && edit && <AddSource doc={doc} desk={edit} close={() => add(false)} />}
    </div>
  )
}
