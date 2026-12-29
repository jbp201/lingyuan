import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { BookOpen, Check, ClipboardPen, FileText, FolderUp, Library, Search, X } from 'lucide-react'
import { newest, safeError, scope, short, useData } from '../core/app'
import { asMaterial, attachmentTypes, studioMaterial } from '../core/material'
import type { Attachment } from '../core/types'
import type { StudioSummary } from '../studio/contract'
import { Field, IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import { selectionLimit, snapshotText, textLimit, type LocalText } from './text'
import './picker.css'

const Preview = lazy(() => import('../ui/MaterialPreview'))
const accepts = attachmentTypes
  .split(',')
  .filter((ext) => !['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext))
  .join(',')
const kinds = { note: '笔记', studio: '作品', file: '文件' }
const modes = [
  { id: 'local', title: '文件', Icon: FolderUp },
  { id: 'text', title: '粘贴文字', Icon: ClipboardPen },
  { id: 'note', title: '笔记', Icon: BookOpen },
  { id: 'studio', title: '作品', Icon: Library },
] as const

type Mode = (typeof modes)[number]['id']
type PickerProps = {
  add: (items: LocalText[]) => void
  close: () => void
  remaining?: number
  initial?: Mode
  items: LocalText[]
}

export function TextList({
  items,
  change,
  used = [],
}: {
  items: LocalText[]
  change?: (items: LocalText[]) => void
  used?: string[]
}) {
  const [view, inspect] = useState<LocalText>()
  const [discard, setDiscard] = useState<string>()
  if (!items.length) return null
  const remove = (file: LocalText) => {
    if (used.includes(file.id) && discard !== file.id) {
      setDiscard(file.id)
      return
    }
    setDiscard(undefined)
    change?.(items.filter((item) => item.id !== file.id))
  }
  return (
    <div className="ly-source-files">
      {items.map((file) => (
        <div key={file.id}>
          <div className="ly-source-item">
            <button className="ly-source-name" title={file.name} onClick={() => inspect(file)}>
              <FileText size={16} />
              <span>
                <b>{file.name}</b>
                <small>
                  {kinds[file.kind]} · {file.text.length.toLocaleString()} 字符
                  {file.excerpt ? ' · 已截取' : ''}
                </small>
              </span>
            </button>
            {change && (
              <IconButton
                icon={X}
                label={'移除资料「' + file.name + '」'}
                onClick={() => remove(file)}
                size={16}
              />
            )}
          </div>
          {discard === file.id && (
            <div className="ly-source-remove">
              <span>移除后，旧回答中的原文预览也会消失。已经生成的回答仍会保留。</span>
              <button className="text-btn" onClick={() => setDiscard(undefined)}>
                取消
              </button>
              <button className="text-btn" onClick={() => remove(file)}>
                确认移除
              </button>
            </div>
          )}
        </div>
      ))}
      {view && (
        <Suspense fallback={<Spinner />}>
          <Preview
            snapshot
            file={view}
            close={() => inspect(undefined)}
            change={
              change && !used.includes(view.id)
                ? (file) => {
                    const replacement = snapshotText(file)
                    change(
                      items.map((item) => (item.id === view.id ? { ...replacement, id: view.id } : item)),
                    )
                  }
                : undefined
            }
          />
        </Suspense>
      )}
    </div>
  )
}

export default function LocalPicker({
  items,
  add,
  close,
  initial = 'local',
  remaining = selectionLimit - items.length,
}: PickerProps) {
  const [mode, select] = useState<Mode>(initial)
  const [title, label] = useState('')
  const [body, write] = useState('')
  const [filter, search] = useState('')
  const [chosen, set] = useState<LocalText[]>([])
  const [busy, working] = useState('')
  const [error, fail] = useState('')
  const [series, showMore] = useState(40)
  const [books, library] = useState<StudioSummary[]>()
  const [retry, again] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const [owner] = useState(scope)
  const notes = useData((s) => s.notes)
  const room = remaining - chosen.length
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (mode !== 'studio' || books) return
    let current = true
    void import('../studio/library')
      .then((m) => m.listStudioItems(owner))
      .then((rows) => {
        if (current && owner === scope()) library(rows)
      })
      .catch((e) => {
        if (current) fail(safeError(e))
      })
    return () => {
      current = false
    }
  }, [mode, owner, books, retry])
  const load = async (name: string, read: () => Promise<Attachment[]>) => {
    if (busy || !active.current) return
    fail('')
    working(name)
    try {
      const list = (await read()).map(snapshotText)
      if (scope() !== owner || !active.current) return false
      if (list.length > room) throw Error('还可添加 ' + room + ' 份资料，请减少选择。')
      const seen = [...items, ...chosen]
      for (const file of list) {
        if (seen.some((s) => s.name === file.name && s.text === file.text))
          throw Error('已选择同一份「' + file.name + '」。')
        seen.push(file)
      }
      set([...chosen, ...list])
      return true
    } catch (e) {
      if (active.current) fail(safeError(e))
    } finally {
      if (active.current) working('')
    }
    return false
  }
  const loadFiles = (files: File[]) => {
    if (!files.length) return
    if (files.length > room) return fail('还可添加 ' + room + ' 份资料，请减少选择。')
    void load('正在提取文字', async () => {
      const result: Attachment[] = []
      for (const file of files) {
        if (!active.current || owner !== scope()) return []
        working('正在提取「' + short(file.name, 24) + '」')
        result.push(await asMaterial(file))
      }
      return result
    })
  }
  const appendText = async () => {
    const text = body.trim()
    if (!text) return
    if (
      await load('记录文字', async () => [
        {
          name: title.trim() || short(text, 28),
          text,
          size: text.length,
          kind: 'file',
          id: '',
        },
      ])
    ) {
      label('')
      write('')
    }
  }
  const rows =
    mode === 'note'
      ? newest(notes).map((n) => ({
          id: n.id,
          title: n.title || '未命名笔记',
          preview: short(n.content, 140),
          get: async (): Promise<Attachment> => ({
            name: n.title || '未命名笔记',
            kind: 'note',
            size: n.content.length,
            text: n.content,
            id: n.id,
          }),
        }))
      : (books || []).map((b) => ({
          id: b.id,
          title: b.title,
          preview: short(b.preview || '', 140),
          get: () => studioMaterial(b.id, b.title),
        }))
  const found = rows.filter((r) =>
    (r.title + ' ' + r.preview).toLocaleLowerCase().includes(filter.toLocaleLowerCase().trim()),
  )
  return (
    <Modal
      title="添加文字资料"
      hint="保留本次选取的文字副本，原文件后续变化不会自动更新。"
      close={close}
      extra="ly-local-picker"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!!busy || !chosen.length || !!body.trim()}
            onClick={() => {
              if (owner === scope()) {
                add(chosen)
                close()
              }
            }}
          >
            <Check size={15} />
            加入 {chosen.length} 份
          </button>
        </>
      }
    >
      <div className="ly-source-tabs" role="group" aria-label="资料来源">
        {modes.map(({ id, title, Icon }) => (
          <button
            key={id}
            aria-pressed={mode === id}
            disabled={!!busy}
            onClick={() => {
              select(id)
              search('')
              showMore(40)
              fail('')
            }}
          >
            <Icon size={16} />
            {title}
          </button>
        ))}
      </div>
      {mode === 'local' && (
        <>
          <input
            ref={input}
            hidden
            type="file"
            multiple
            accept={accepts}
            onChange={(e) => {
              loadFiles(Array.from(e.target.files || []))
              e.target.value = ''
            }}
          />
          <button
            className="ly-source-drop"
            disabled={!room || !!busy}
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              loadFiles(Array.from(e.dataTransfer.files))
            }}
          >
            <FolderUp size={26} />
            <strong>选择或拖入文件</strong>
            <span>Word、Excel、PPT、文字版 PDF、TXT、CSV、代码等</span>
            <small>单个文件不超过 50 MB，最多读取 12 万个字符</small>
          </button>
        </>
      )}
      {mode === 'text' && (
        <div className="form-stack">
          <Field label="资料名">
            <input
              placeholder="例如　12 月组会记录"
              maxLength={150}
              value={title}
              onChange={(e) => label(e.target.value)}
            />
          </Field>
          <Field label="资料原文">
            <textarea
              rows={6}
              maxLength={textLimit}
              value={body}
              onChange={(e) => write(e.target.value)}
              placeholder="粘贴需要核对的记录、数字或原文…"
            />
          </Field>
          <div className="row spread">
            <small>{body.length.toLocaleString()} 字符</small>
            <button
              className="btn sm"
              disabled={!!busy || !room || !body.trim()}
              onClick={() => void appendText()}
            >
              添加这段文字
            </button>
          </div>
        </div>
      )}
      {(mode === 'note' || mode === 'studio') && (
        <>
          <label className="ly-source-filter">
            <Search size={16} />
            <input
              type="search"
              aria-label="搜索资料"
              placeholder="搜索标题或开头文字"
              value={filter}
              onChange={(e) => {
                search(e.target.value)
                showMore(40)
              }}
            />
          </label>
          <div className="ly-source-rows">
            {mode === 'studio' && !books ? (
              error ? (
                <button
                  className="text-btn"
                  onClick={() => {
                    fail('')
                    again((n) => n + 1)
                  }}
                >
                  重新读取作品
                </button>
              ) : (
                <Spinner />
              )
            ) : found.length === 0 ? (
              <p className="footnote">
                {filter ? '没有匹配的资料' : '还没有可选的' + (mode === 'note' ? '笔记' : '作品')}
              </p>
            ) : (
              found.slice(0, series).map((row) => (
                <button
                  key={row.id}
                  disabled={!!busy || !room}
                  onClick={() =>
                    void load('正在读取「' + short(row.title, 24) + '」', async () => [await row.get()])
                  }
                >
                  <b>{row.title}</b>
                  <span>{row.preview}</span>
                </button>
              ))
            )}
            {found.length > series && (
              <button className="text-btn" onClick={() => showMore((n) => n + 40)}>
                加载更多
              </button>
            )}
          </div>
        </>
      )}
      {busy && (
        <p className="row footnote" role="status">
          <Spinner />
          {busy}
        </p>
      )}
      {errorCaption(error)}
      {body.trim() && <p className="footnote">粘贴的文字尚未加入。请在「粘贴文字」中添加或清空。</p>}
      <div className="row spread ly-source-count">
        <b>已选 {chosen.length} 份</b>
        <small>还可添加 {room} 份</small>
      </div>
      <TextList items={chosen} change={busy ? undefined : set} />
      {!!chosen.length && (
        <p className="footnote">
          点资料名可以预览、截取选段或隐藏联系方式。这里只保存副本，不会向模型发起请求。
        </p>
      )}
    </Modal>
  )
}
