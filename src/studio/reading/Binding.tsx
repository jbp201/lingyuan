import { useEffect, useState } from 'react'
import { BookOpenCheck, Check, Search, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { listStudioItems, loadAttachment } from '../library'
import type { StudioSummary } from '../contract'
import type { Source } from '../model'
import { Button, Dialog } from '../shared'
import { reference } from '../research/citations'
import { useRoom } from './context'
import { check, original, stampOf } from './documents'
import { usePage, useReader } from './usePage'
import { ImageView } from './PageView'
import { publicSource, recordsFrom, signature } from './verify'
import { useTask } from './useTask'

function PagePreview({ id, current }: { id: string; current: number }) {
  const { readers } = useRoom()
  const [number, go] = useState(1)
  const [zoom, change] = useState(1)
  const { reader, page, error } = usePage(readers, id, number)
  return (
    <div className="lyx-stack">
      <div className="lyx-line lyrd-wrap">
        <div className="lyx-inline">
          <Button
            label="核对上一页"
            icon={ChevronLeft}
            disabled={number === 1}
            onClick={() => go(number - 1)}
          />
          <small>第 {number} 页</small>
          <Button
            label="核对下一页"
            icon={ChevronRight}
            disabled={!reader || number >= reader.pdf.numPages}
            onClick={() => go(number + 1)}
          />
          {current !== 1 && (
            <Button onClick={() => go(number === current ? 1 : current)}>
              {number === current ? '首页' : '阅读位置'}
            </Button>
          )}
        </div>
        <div className="lyx-inline">
          <Button label="缩小原页" icon={Minus} disabled={zoom <= 1} onClick={() => change(zoom - 0.5)} />
          <Button label="放大原页" icon={Plus} disabled={zoom >= 3} onClick={() => change(zoom + 0.5)} />
        </div>
      </div>
      {error ? (
        <p className="lyrd-issue">{error}</p>
      ) : (
        reader &&
        page && (
          <div className="lyrd-proof">
            <ImageView reader={reader} page={page} zoom={zoom} />
          </div>
        )
      )}
    </div>
  )
}

export function Binding({ file: id }: { file: string }) {
  const { study, store, show, status, readers, openOriginal } = useRoom()
  const owner = store.owner
  const file = study.files.find((f) => f.id === id)!
  const initial = file.record ?? file.suggestion
  const [catalog, list] = useState<StudioSummary[]>()
  const [library, choose] = useState(initial?.library ?? '')
  const [entries, set] = useState<Source[]>()
  const [picked, select] = useState<Source>()
  const [approved, confirm] = useState(false)
  const [preview, see] = useState(false)
  const currentFile = useReader(readers, id)
  useEffect(() => {
    confirm(false)
  }, [currentFile?.reader?.stamp])
  const [query, search] = useState('')
  const [limit, more] = useState(30)
  const [removing, remove] = useState(false)
  const { run, busy, error, fail } = useTask()
  const close = () => {
    if (!busy) show()
  }

  useEffect(() => {
    let live = true
    void listStudioItems(owner)
      .then((items) => {
        if (!live) return
        const available = items
          .filter((s) => s.kind === 'research' || s.kind === 'document')
          .sort((a, b) => Number(a.kind !== 'research') - Number(b.kind !== 'research'))
        list(available)
        if (!initial || !available.some((s) => s.id === initial.library)) choose(available[0]?.id ?? '')
      })
      .catch(() => {
        if (live) fail('无法读取本机文献库。')
      })
    return () => {
      live = false
    }
  }, [owner])
  useEffect(() => {
    if (!library) return
    const c = new AbortController()
    confirm(false)
    select(undefined)
    set(undefined)
    search('')
    more(30)
    void recordsFrom(library, owner, c.signal)
      .then((records) => {
        if (c.signal.aborted) return
        const linked = (s: Source) => !!s.readings?.some((r) => r.documentId === id)
        const values = [...records].sort((a, b) => Number(linked(b)) - Number(linked(a)))
        set(values)
        const suggestions = values.filter(linked)
        select(
          initial?.library === library
            ? values.find((s) => s.key === initial.key)
            : suggestions.length === 1
              ? suggestions[0]
              : undefined,
        )
      })
      .catch(() => {
        if (!c.signal.aborted) fail('题录无法读取，请选择其他文献库。')
      })
    return () => c.abort()
  }, [library, owner, id])
  const matches = (entries ?? []).filter((s) =>
    [s.title, s.doi, s.year, ...s.authors].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )

  function save() {
    if (!picked || !picked.title.trim() || !approved || picked.flag === 'withdrawn' || !currentFile?.reader)
      return
    const visibleStamp = currentFile.reader.stamp
    void run('核对原件', async (signal) => {
      const file = await original(owner, id, signal)
      const stamp = await stampOf(await loadAttachment(id, owner))
      check(signal)
      if (stamp !== visibleStamp) throw new Error('PDF 内容已变化，请重新打开后再确认。')
      const current = (await recordsFrom(library, owner, signal)).find((r) => r.key === picked.key)
      if (!current || signature(current) !== signature(picked))
        throw new Error('题录已变化，请重新打开并核对。')
      check(signal)
      store.update((s) => ({
        ...s,
        files: s.files.map((f) =>
          f.id === id
            ? {
                ...f,
                title: file.title,
                record: {
                  library,
                  key: current.key,
                  source: publicSource(current),
                  stamp,
                  confirmed: Date.now(),
                },
              }
            : f,
        ),
      }))
      store.saveSoon()
      status('题录已关联到本工作集。生成引文前仍需核对每条原句。')
      show()
    })
  }
  return (
    <Dialog
      title="核对来源题录"
      onClose={close}
      wide
      footer={
        <>
          {error && (
            <p role="alert" className="lyrd-issue">
              {error}
            </p>
          )}
          {removing ? (
            <>
              <Button onClick={() => remove(false)}>取消</Button>
              <Button
                tone="danger"
                onClick={() => {
                  store.update((s) => ({
                    ...s,
                    files: s.files.map((f) =>
                      f.id === id ? { ...f, record: undefined, suggestion: undefined } : f,
                    ),
                  }))
                  show()
                }}
              >
                确认解除关联
              </Button>
            </>
          ) : (
            <>
              {file.record && (
                <Button tone="danger" disabled={busy} onClick={() => remove(true)}>
                  解除关联
                </Button>
              )}
              <Button onClick={close} disabled={busy}>
                取消
              </Button>
              <Button
                icon={Check}
                tone="primary"
                onClick={save}
                disabled={
                  busy ||
                  !currentFile?.reader ||
                  !approved ||
                  !picked?.title.trim() ||
                  picked.flag === 'withdrawn'
                }
              >
                {busy ? '核对中…' : '保存关联'}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="lyrd-form lyx-stack" inert={busy || removing}>
        <div className="lyrd-tip">
          <BookOpenCheck size={17} /> 当前 PDF · {file.title}
        </div>
        {currentFile?.error && <p className="lyrd-issue">{currentFile.error}</p>}
        <details onToggle={(e) => see(e.currentTarget.open)}>
          <summary>对照 PDF 原页</summary>
          {preview && <PagePreview id={id} current={file.last} />}
        </details>
        {file.record && (
          <details open={!file.record.confirmed}>
            <summary>已保存的题录快照</summary>
            <p>{reference(file.record.source, study.style)}</p>
            {!!file.record.library && (
              <Button
                onClick={() => {
                  if (file.record) openOriginal(file.record.library, { sourceKey: file.record.key })
                }}
              >
                打开题录所在作品
              </Button>
            )}
            {!file.record.confirmed && (
              <p className="lyrd-warning">这是随工作集带入的题录快照，请在本机核对后重新保存关联。</p>
            )}
          </details>
        )}
        <label className="lyx-field">
          从已有作品选取真实题录
          <select
            value={library}
            onChange={(e) => {
              confirm(false)
              select(undefined)
              fail('')
              choose(e.target.value)
            }}
          >
            {catalog?.map((s) => (
              <option value={s.id} key={s.id}>
                {s.kind === 'research' ? '文献库' : '文稿'} · {s.title}
              </option>
            ))}
          </select>
        </label>
        {catalog && (!catalog.length || (entries && !entries.length)) && (
          <p className="lyrd-warning">
            没有可选题录。可以先保存研读笔记，稍后在文献库导入或手动录入真实题录，再回来关联。
          </p>
        )}
        {!!entries?.length && (
          <>
            <label className="lyrd-search">
              <Search size={16} />
              <input
                type="search"
                aria-label="查找题录"
                placeholder="查找题名、作者、DOI 或年份"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  more(30)
                }}
              />
            </label>
            <div className="lyrd-list lyrd-compact-list">
              {matches.slice(0, limit).map((record) => (
                <label key={record.key} data-current={record === picked}>
                  <input
                    type="radio"
                    name="lyrd-record"
                    checked={record === picked}
                    onChange={() => {
                      confirm(false)
                      select(record)
                    }}
                  />
                  <span>
                    <strong>{record.title || record.doi || '题名缺失'}</strong>
                    <small>
                      {[...record.authors.slice(0, 3), record.year, record.publication, record.doi]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                    {record.readings?.some((r) => r.documentId === id) && (
                      <small>与当前 PDF 有过阅读关联</small>
                    )}
                  </span>
                </label>
              ))}
              {!matches.length && <p className="lyx-muted">没有匹配的题录。</p>}
              {matches.length > limit && <Button onClick={() => more(limit + 30)}>显示更多</Button>}
            </div>
          </>
        )}
        {picked && (
          <>
            <div className="lyrd-check-paper">
              <strong>准备关联</strong>
              <p>{reference(picked, study.style)}</p>
              <small>
                {picked.provenance === 'local' ? '本地录入' : picked.provenance} · 请核对原刊与具体版本
              </small>
            </div>
            {!picked.title.trim() || picked.flag === 'withdrawn' ? (
              <p className="lyrd-warning">题名缺失或题录含撤稿标记，不能用它生成正式引文。</p>
            ) : (
              <>
                {(!picked.authors.length || !picked.year || picked.flag === 'correction') && (
                  <p className="lyrd-warning">
                    题录不完整或有更正标记，请先核对作者、日期和更正版本。缺少的字段不会自动补全。
                  </p>
                )}
                <label className="lyx-check">
                  <input
                    type="checkbox"
                    checked={approved}
                    disabled={!currentFile?.reader}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  我已核对原件，确认这条题录对应本份 PDF
                </label>
              </>
            )}
          </>
        )}
        <p className="lyx-muted">
          只保留本次选取的书目信息。不会将文献库的私人笔记、摘要或其他阅读关联带入输出。
        </p>
      </div>
    </Dialog>
  )
}
