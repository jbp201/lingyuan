import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, FileUp, LoaderCircle, X } from 'lucide-react'
import type { Note } from '../core/types'
import type { StudioSummary } from '../studio/contract'
import { fileAccept, kindFromName, readLocalFile } from '../studio/ingest'
import { createStudioItem } from '../studio/library'
import { errorText } from '../studio/model'
import type { KnowledgeProps } from './contract'
import type { CurrentIndex } from './freshness'
import { check } from './freshness'
import { indexNote, indexWork, noteId, studioId } from './indexer'
import { includeSource, type Topic } from './storage'
import { Dialog, ErrorLine, names, QueryInput, SourceIcon, updateSet } from './ui'
import type { Library } from './use-library'

export type SourceTab = 'works' | 'notes' | 'files'
export type SourcePicker = { tab: SourceTab; rebuild?: CurrentIndex[] }
type Target =
  | { key: string; kind: 'note'; item: Note }
  | { key: string; kind: 'work'; item: StudioSummary }
  | { key: string; kind: 'file'; item: File }
const caption = (t: Target) => (t.kind === 'file' ? t.item.name : t.item.title)
const fileKey = (file: File) => [file.name, file.lastModified, file.size].join(':')

interface Props {
  api: KnowledgeProps
  library: Library
  picker: SourcePicker
  topic?: Topic
  close: () => void
  refresh: () => Promise<void>
}

export function AddSources({ api, library, picker, topic, close, refresh }: Props) {
  const rebuilding = !!picker.rebuild
  const [tab, switchTab] = useState(picker.tab)
  const [filter, setFilter] = useState('')
  const [project, setProject] = useState(topic?.project || api.project || '')
  const [quantity, more] = useState(100)
  const selectedKeys = picker.rebuild?.map((item) => item.source.id)
  const [checked, choose] = useState(() => new Set(selectedKeys))
  const [files, setFiles] = useState<File[]>([])
  const [recognize, setRecognize] = useState(false)
  const [progress, setProgress] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [complete, finish] = useState(0)
  const [dropped, drag] = useState(false)
  const [report, setReport] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const job = useRef<AbortController | null>(null)
  const current = useMemo(() => new Map(library.indexes.map((i) => [i.source.id, i])), [library.indexes])
  const associated = useMemo(() => new Set(topic?.sourceIds), [topic])
  const targets: Target[] = useMemo(
    () => [
      ...library.works.map((item) => ({ key: studioId(item.id), kind: 'work' as const, item })),
      ...api.notes.map((item) => ({ key: noteId(item.id), kind: 'note' as const, item })),
    ],
    [library.works, api.notes],
  )
  const eligible = (id: string) =>
    rebuilding || current.get(id)?.status !== 'ready' || (topic && !associated.has(id))
  const list = targets.filter((t) => {
    if (rebuilding) return checked.has(t.key)
    if (t.kind === 'note' && (tab !== 'notes' || (project && t.item.project !== project))) return false
    if (t.kind === 'work' && tab !== 'works') return false
    return caption(t).toLowerCase().includes(filter.toLowerCase().trim())
  })
  const allowed = list.filter((t) => eligible(t.key))
  const all = !!allowed.length && allowed.every((t) => checked.has(t.key))
  const chosen: Target[] = [
    ...targets.filter((t) => checked.has(t.key)),
    ...files.map((item) => ({ key: fileKey(item), kind: 'file' as const, item })),
  ]
  const pdf = chosen.some((t) =>
    t.kind === 'file' ? /\.pdf$/i.test(t.item.name) : t.kind === 'work' && t.item.kind === 'pdf',
  )
  const changeTab = (value: SourceTab) => {
    switchTab(value)
    setFilter('')
    more(100)
  }
  const addFiles = (entries: FileList | null) => {
    if (!entries || job.current) return
    const merged = new Map(files.map((file) => [fileKey(file), file]))
    for (const file of entries) merged.set(fileKey(file), file)
    setFiles([...merged.values()])
  }
  useEffect(
    () => () => {
      job.current?.abort()
    },
    [],
  )
  const dismiss = () => {
    if (job.current) {
      job.current.abort()
      return
    }
    close()
  }
  const run = async () => {
    if (job.current || !chosen.length) return
    const controller = new AbortController()
    const { signal } = controller
    job.current = controller
    const issues: string[] = [],
      skipped: string[] = []
    let done = 0
    for (const [i, t] of chosen.entries()) {
      if (signal.aborted) break
      const prefix = `${i + 1}/${chosen.length} · ${caption(t)}`
      const show = (message: string) => setProgress(prefix + '\n' + message)
      const opts = {
        scope: api.scope,
        signal,
        progress: show,
        topicId: topic?.id,
        recognizeText: recognize ? api.recognizeText : undefined,
      }
      show('读取来源')
      let created = false
      try {
        if (!rebuilding && topic && current.get(t.key)?.status === 'ready') {
          await includeSource(api.scope, topic.id, t.key)
        } else if (t.kind === 'note') {
          await indexNote(t.item, opts)
        } else {
          let id: string
          if (t.kind === 'file') {
            const file = await readLocalFile(t.item)
            check(signal)
            const kind = /\.lywork$/i.test(file.name) ? 'document' : kindFromName(file.name)
            const entry = await createStudioItem({ id: crypto.randomUUID(), kind, file }, api.scope)
            created = true
            id = entry.id
          } else id = t.item.id
          const indexed = await indexWork(id, opts)
          if (indexed.unreadablePages) {
            const hint = api.recognizeText && !recognize ? '也可在更新索引时勾选本机 OCR。' : ''
            skipped.push(
              caption(t) + ' 有 ' + indexed.unreadablePages + ' 页未提取到正文。请对照原页核实。' + hint,
            )
          }
        }
        done++
      } catch (error) {
        const message = signal.aborted ? '已停止。' : errorText(error)
        issues.push(
          caption(t) + '　' + message + (created ? ' 文件已保存在办公作品中，可从那里重新添加。' : ''),
        )
      }
    }
    if (signal.aborted) issues.push('已停止处理。已成功的索引会保留。')
    await refresh()
    job.current = null
    setProgress('')
    if (!issues.length && !skipped.length) {
      close()
      return
    }
    setErrors(issues)
    setWarnings(skipped)
    finish(done)
    setReport(true)
  }
  return (
    <Dialog
      title={rebuilding ? '更新来源' : '添加来源'}
      close={dismiss}
      hint={topic ? '专题 · ' + topic.title : '建立本机索引，只有选中的片段可以用于提问。'}
      footer={
        progress ? (
          <button className="btn negative" onClick={dismiss}>
            停止处理
          </button>
        ) : report ? (
          <button className="btn primary" onClick={dismiss}>
            完成
          </button>
        ) : (
          <>
            <span className="flex-1 muted">已选 {chosen.length} 项</span>
            <button className="btn" onClick={dismiss}>
              取消
            </button>
            <button className="btn primary" disabled={!chosen.length} onClick={() => void run()}>
              {rebuilding ? '重新索引' : '添加到知识库'}
            </button>
          </>
        )
      }
    >
      {progress ? (
        <div className="lyk-progress" role="status">
          <LoaderCircle className="spin" size={28} />
          <p>{progress}</p>
        </div>
      ) : report ? (
        <div className="stack">
          <p className="row">
            {!!complete && <CheckCircle2 size={18} className="success" />}
            已完成 {complete} 项
          </p>
          {warnings.map((message, i) => (
            <p key={i} className="lyk-stale">
              {message}
            </p>
          ))}
          {errors.map((message, i) => (
            <ErrorLine key={i} message={message} />
          ))}
        </div>
      ) : (
        <div className="stack">
          {!rebuilding && (
            <div className="switch-tabs">
              {(['works', 'notes', 'files'] as const).map((t) => (
                <button key={t} data-active={tab === t} onClick={() => changeTab(t)}>
                  {{ works: '办公作品', notes: '笔记', files: '本机文件' }[t]}
                </button>
              ))}
            </div>
          )}
          {!rebuilding && tab === 'files' ? (
            <>
              <input
                type="file"
                ref={input}
                hidden
                multiple
                accept={fileAccept}
                onChange={(e) => {
                  addFiles(e.target.files)
                  e.target.value = ''
                }}
              />
              <button
                className="lyk-drop"
                data-hover={dropped}
                onClick={() => input.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault()
                  drag(true)
                }}
                onDragLeave={() => drag(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  drag(false)
                  addFiles(e.dataTransfer.files)
                }}
              >
                <FileUp size={28} />
                <strong>选择本机文件</strong>
                <span>PDF、文档、工作簿、演示、题录等 · 每份最多 50 MB</span>
              </button>
              <p className="lyk-caption">
                导入的文件会在办公区保存一份作品，便于打开原文或继续编辑。移除知识库来源会保留这份作品。
              </p>
              <div className="lyk-select-list">
                {files.map((f) => (
                  <div className="lyk-choice" key={fileKey(f)}>
                    <div className="row-data">
                      <strong>{f.name}</strong>
                      <small>{Math.ceil(f.size / 1024).toLocaleString()} KB</small>
                    </div>
                    <button
                      className="icon-btn"
                      aria-label={'移除 ' + f.name}
                      onClick={() => setFiles(files.filter((v) => v !== f))}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              {!rebuilding && (
                <>
                  <div className="row">
                    <QueryInput
                      value={filter}
                      onChange={setFilter}
                      placeholder={tab === 'notes' ? '查找笔记' : '查找办公作品'}
                    />
                    {tab === 'notes' && !!api.projects?.length && (
                      <select
                        className="input lyk-project"
                        aria-label="筛选项目"
                        value={project}
                        onChange={(e) => setProject(e.target.value)}
                      >
                        <option value="">全部项目</option>
                        {api.projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="row spread lyk-caption">
                    <span>
                      {list.length} 项 · {allowed.length} 项可添加
                    </span>
                    <button
                      className="text-btn"
                      disabled={!allowed.length}
                      onClick={() =>
                        choose((old) => {
                          const next = new Set(old)
                          for (const t of allowed)
                            if (all) next.delete(t.key)
                            else next.add(t.key)
                          return next
                        })
                      }
                    >
                      {all ? '取消全选' : '全选当前列表'}
                    </button>
                  </div>
                </>
              )}
              <div className="lyk-select-list">
                {list.slice(0, quantity).map((t) => {
                  if (t.kind === 'file') return null
                  const index = current.get(t.key)
                  const kind = t.kind === 'work' ? t.item.kind : 'note'
                  const state =
                    index?.status === 'ready'
                      ? eligible(t.key)
                        ? '已建索引'
                        : '已添加'
                      : index
                        ? '待更新'
                        : names[kind]
                  return (
                    <label className="lyk-choice" key={t.key} data-disabled={!eligible(t.key)}>
                      {!rebuilding && (
                        <input
                          type="checkbox"
                          checked={checked.has(t.key)}
                          disabled={!eligible(t.key)}
                          onChange={() => choose((old) => updateSet(old, t.key))}
                        />
                      )}
                      <SourceIcon kind={kind} />
                      <div className="row-data">
                        <strong>{caption(t)}</strong>
                        <small>
                          {state} ·{' '}
                          {t.kind === 'work'
                            ? t.item.preview || '空白作品'
                            : t.item.content.slice(0, 80) || '空白笔记'}
                        </small>
                      </div>
                    </label>
                  )
                })}
                {!list.length && (
                  <p className="lyk-placeholder">
                    没有可选的{tab === 'notes' ? '笔记' : '作品'}，也可以从本机文件导入。
                  </p>
                )}
                {quantity < list.length && (
                  <button className="text-btn" onClick={() => more((n) => n + 100)}>
                    显示更多
                  </button>
                )}
              </div>
            </>
          )}
          {pdf && api.recognizeText && (
            <label className="lyk-check">
              <input type="checkbox" checked={recognize} onChange={(e) => setRecognize(e.target.checked)} />
              <span>
                用本机 OCR 识别无文字层的 PDF 页面<small>逐页处理可能较慢，识别结果需核对原文。</small>
              </span>
            </label>
          )}
        </div>
      )}
    </Dialog>
  )
}
