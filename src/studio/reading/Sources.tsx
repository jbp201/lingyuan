import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  FilePlus2,
  FileText,
  LoaderCircle,
  Search,
  Trash2,
} from 'lucide-react'
import { Button, Dialog, Tabs } from '../shared'
import { listStudioItems } from '../library'
import type { StudioSummary } from '../contract'
import type { Source } from '../model'
import type { ReadingSeed } from './contract'
import { useRoom } from './context'
import {
  addMaterials,
  maxFiles,
  newStudy,
  originOf,
  position,
  removeMaterial,
  type Material,
  type Side,
} from './model'
import { asMaterial, check, localPdf, readDocument } from './documents'
import { recordsFrom } from './verify'
import { useTask } from './useTask'

type Tab = 'set' | 'office' | 'local'
type Suggested = { page: number; entry: Source }
export function Sources({ side, seed, files }: { side?: Side; seed?: ReadingSeed; files?: File[] }) {
  const { store, study, show, status, switchTab } = useRoom()
  const [tab, choose] = useState<Tab>(
    files ? 'local' : seed || side || !study.files.length ? 'office' : 'set',
  )
  const [local, stage] = useState<File[]>(files ?? [])
  const [catalog, set] = useState<StudioSummary[]>()
  const [search, find] = useState('')
  const [limit, more] = useState(40)
  const [chosen, pick] = useState(new Set<string>())
  const [records, suggest] = useState<Source[]>([])
  const [fresh, create] = useState(false)
  const [removing, ask] = useState<string>()
  const [messages, messagesFor] = useState<string[]>([])
  const { run, busy, progress, error, fail, stop } = useTask()
  const input = useRef<HTMLInputElement>(null)
  const activeId = study.id
  const owner = store.owner
  const links = useMemo(() => {
    const map = new Map<string, Suggested[]>()
    for (const entry of records)
      for (const where of entry.readings ?? []) {
        const values = map.get(where.documentId) ?? []
        if (!values.some((item) => item.entry.key === entry.key)) values.push({ entry, page: where.page })
        map.set(where.documentId, values)
      }
    return map
  }, [records])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void (async () => {
      const all = (await listStudioItems(owner)).filter((item) => item.kind === 'pdf')
      check(signal)
      if (seed?.kind === 'pdf') {
        if (all.some((s) => s.id === seed.id)) pick(new Set([seed.id]))
        else fail('原 PDF 已不在作品库。')
      } else if (seed?.kind === 'research') {
        const list = await recordsFrom(seed.id, owner, signal).catch(() => {
          check(signal)
          fail('原题录暂时无法读取，仍可手动选择 PDF。')
          return [] as Source[]
        })
        const keys = new Set(seed.keys)
        const candidates = keys.size ? list.filter((s) => keys.has(s.key)) : list
        suggest(candidates)
        const pdfs = new Set(candidates.flatMap((s) => s.readings?.map((r) => r.documentId) ?? []))
        const available = new Set(all.map((entry) => entry.id))
        if (keys.size) pick(new Set([...pdfs].filter((id) => available.has(id))))
      }
      set(all)
    })().catch(() => {
      if (!signal.aborted) {
        set((last) => last ?? [])
        fail('未能完整读取 PDF 或题录列表，请重新打开。')
      }
    })
    return () => controller.abort()
  }, [seed, owner])

  const options = useMemo(
    () =>
      (catalog ?? [])
        .filter((item) => item.title.toLowerCase().includes(search.trim().toLowerCase()))
        .sort((a, b) => Number(links.has(b.id)) - Number(links.has(a.id))),
    [catalog, search, links],
  )
  const slots = fresh ? 0 : study.files.length
  const room = maxFiles - slots
  const count = tab === 'local' ? local.length : chosen.size
  function close() {
    if (busy) stop()
    else show()
  }
  function select(id: string) {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    pick(next)
  }
  function append(files: File[]) {
    if (!files.length) return
    stage((items) => [...items, ...files])
    messagesFor([])
    fail('')
    choose('local')
  }
  function shift(index: number, by: -1 | 1) {
    const tasks = [...local]
    tasks.splice(index + by, 0, ...tasks.splice(index, 1))
    stage(tasks)
  }
  function assign(material: Material, slot: Side) {
    store.update((s) => position(s, slot, { file: material.id, page: material.last, view: 'image' }))
    show()
    switchTab('reading')
  }
  function add() {
    if (!count) return
    const tasks = tab === 'local' ? local : [...chosen]
    const existing = new Set(fresh ? [] : study.files.map((file) => file.id))
    if (tasks.filter((item) => typeof item !== 'string' || !existing.has(item)).length > room) {
      fail(`当前工作集还可加入 ${room} 份 PDF，请减少勾选或另建工作集。`)
      return
    }
    messagesFor([])
    void run('准备加入资料', async (signal, step) => {
      const added: Material[] = []
      const failed: string[] = []
      const pending: (string | File)[] = []
      for (const [index, item] of tasks.entries()) {
        if (signal.aborted) {
          pending.push(...tasks.slice(index))
          break
        }
        const title =
          typeof item === 'string' ? (catalog?.find((r) => r.id === item)?.title ?? 'PDF') : item.name
        step(`正在打开 ${index + 1} / ${tasks.length} · ${title}`)
        try {
          let source: Material
          if (typeof item === 'string') {
            const reader = await readDocument(owner, item, signal)
            try {
              const first =
                seed?.kind === 'pdf' && seed.id === item ? seed.page : links.get(item)?.[0]?.page
              source = asMaterial(reader, first)
            } finally {
              await reader.close()
            }
          } else source = await localPdf(owner, item, signal)
          const related = links.get(source.id) ?? []
          const suggested =
            related.length === 1
              ? related[0].entry
              : records.length === 1 && tasks.length === 1
                ? records[0]
                : undefined
          if (seed?.kind === 'research' && suggested)
            source.suggestion = { library: seed.id, key: suggested.key }
          added.push(source)
        } catch (e) {
          pending.push(item)
          if (!signal.aborted) failed.push(title + ' · ' + (e instanceof Error ? e.message : '无法读取。'))
        }
      }
      if (!store.active || store.read().study?.id !== activeId) return
      if (added.length) {
        store.update((s) => {
          const target = fresh ? newStudy(added[0].title.slice(0, 64) + ' · 研读') : s
          const next = addMaterials(target, added, side)
          return seed?.kind === 'research' && seed.style && !target.files.length && !target.clips.length
            ? { ...next, style: seed.style }
            : next
        })
        store.saveSoon()
        switchTab('reading')
      }
      if (signal.aborted || failed.length || !added.length) {
        messagesFor([
          `已加入 ${added.length} 份。${signal.aborted ? '其余添加已停止。' : ''}`,
          ...(pending.length
            ? [
                `剩余 ${pending.length} 份保留在「${tab === 'local' ? '本机文件' : '科研办公'}」，关闭面板前可重试。`,
              ]
            : []),
          ...failed,
        ])
        if (tab === 'local') stage(pending.filter((item): item is File => typeof item !== 'string'))
        else pick(new Set(pending.filter((item): item is string => typeof item === 'string')))
        if (added.length) {
          choose('set')
          create(false)
        }
        return
      }
      const initial = seed?.kind === 'pdf' && added.find((m) => m.id === seed.id)
      if (initial && seed.kind === 'pdf' && seed.text) {
        show({
          kind: 'capture',
          from: {
            file: initial.id,
            page: initial.last,
            layer: seed.ocr ? 'ocr' : 'pdf',
            span: { text: seed.text, at: seed.offset ?? -1 },
          },
        })
      } else {
        show()
        status(`已加入 ${added.length} 份 PDF。可在阅读窗中核对题录。`)
      }
    })
  }

  return (
    <Dialog
      title="研读资料"
      wide
      onClose={close}
      footer={
        <>
          {error && (
            <p className="lyrd-issue" role="alert">
              {error}
            </p>
          )}
          {busy ? (
            <>
              <span className="lyrd-progress" role="status">
                <LoaderCircle size={16} className="lyx-spin" />
                {progress}
              </span>
              <Button onClick={stop}>停止添加</Button>
            </>
          ) : (
            <>
              <Button onClick={close}>{tab === 'set' ? '完成' : '取消'}</Button>
              {tab !== 'set' && (
                <Button tone="primary" disabled={!count} onClick={add}>
                  {count ? `加入 ${count} 份 PDF` : '加入工作集'}
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <div
        className="lyrd-form lyx-stack"
        inert={busy}
        onDragOver={(e) => {
          if (busy || !e.dataTransfer.types.includes('Files')) return
          e.stopPropagation()
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }}
        onDrop={(e) => {
          if (busy || !e.dataTransfer.types.includes('Files')) return
          e.stopPropagation()
          e.preventDefault()
          append(Array.from(e.dataTransfer.files))
        }}
      >
        <Tabs<Tab>
          value={tab}
          options={[
            ['set', `工作集 ${study.files.length}`],
            ['office', '科研办公'],
            ['local', '本机文件'],
          ]}
          label="资料来源"
          onChange={(next) => {
            choose(next)
            messagesFor([])
            fail('')
          }}
        />
        {!!messages.length && (
          <div className="lyrd-warning" role="status">
            {messages.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </div>
        )}
        {tab === 'set' ? (
          <>
            {!study.files.length && <p>还没有 PDF。可从科研办公选取，或添加本机文件。</p>}
            <div className="lyrd-list">
              {study.files.map((file) => (
                <article key={file.id}>
                  <div>
                    <strong>{file.title}</strong>
                    <p className="lyx-muted">
                      上次第 {file.last} 页 / {file.pages} 页 ·{' '}
                      {study.clips.filter((c) => c.file === file.id).length} 条笔记
                    </p>
                    <p className="lyx-muted">
                      {file.missing && '缺少原件 · '}
                      {file.record
                        ? (file.record.confirmed ? '绑定题录 · ' : '待核对题录快照 · ') +
                          file.record.source.title
                        : file.suggestion
                          ? '待核对建议题录'
                          : '未关联题录'}
                    </p>
                  </div>
                  {file.id === removing ? (
                    <>
                      <p className="lyrd-warning">
                        仅移出工作集并解除题录关联。办公原件与研读笔记会保留，重新加入后可再回查。
                      </p>
                      <div className="lyx-end lyx-inline">
                        <Button onClick={() => ask(undefined)}>取消</Button>
                        <Button
                          tone="danger"
                          onClick={() => {
                            store.update((s) => removeMaterial(s, file.id))
                            ask(undefined)
                          }}
                        >
                          确认移出
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="lyx-wrap">
                      <Button tone="outline" onClick={() => assign(file, 'a')}>
                        放入 A
                      </Button>
                      <Button tone="outline" onClick={() => assign(file, 'b')}>
                        放入 B
                      </Button>
                      {file.missing ? (
                        originOf(study, file) && (
                          <Button
                            tone="soft"
                            onClick={() => show({ kind: 'restore', clip: originOf(study, file)! })}
                          >
                            找回原件
                          </Button>
                        )
                      ) : (
                        <Button icon={BookOpenCheck} onClick={() => show({ kind: 'bind', file: file.id })}>
                          题录
                        </Button>
                      )}
                      <Button label={`移出 ${file.title}`} icon={Trash2} onClick={() => ask(file.id)} />
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        ) : (
          <>
            {!!study.files.length && (
              <label className="lyx-check">
                <input type="checkbox" checked={fresh} onChange={(e) => create(e.target.checked)} />
                另建工作集，保留「{study.title}」
              </label>
            )}
            <p className="lyx-muted">
              {fresh ? '加入新工作集' : `加入「${study.title}」`} · 尚可添加 {room}{' '}
              份。按选择顺序放入阅读窗。
            </p>
            {seed?.kind === 'research' && (
              <p className="lyrd-tip">
                {links.size ? '已关联的 PDF 排在前面。' : '题录未带入关联文件，可选取对应 PDF。'}
                请在阅读窗核实题录，不会根据文件名直接生成引用。
              </p>
            )}
            {tab === 'office' ? (
              <>
                <label className="lyrd-search">
                  <Search size={16} />
                  <input
                    type="search"
                    aria-label="搜索 PDF"
                    value={search}
                    placeholder="在办公作品中找 PDF"
                    onChange={(e) => {
                      find(e.target.value)
                      more(40)
                    }}
                  />
                </label>
                {!catalog ? (
                  <p>读取中…</p>
                ) : (
                  !options.length && (
                    <p className="lyx-muted">
                      {catalog.length ? '没有匹配的 PDF。' : '未找到已保存的 PDF。可从本机文件添加。'}
                    </p>
                  )
                )}
                <div className="lyrd-list">
                  {options.slice(0, limit).map((item) => (
                    <label key={item.id}>
                      <input
                        type="checkbox"
                        checked={chosen.has(item.id)}
                        aria-label={`选择 ${item.title}`}
                        onChange={() => select(item.id)}
                      />
                      <span>
                        <strong>{item.title}</strong>
                        <small>
                          {item.preview} {study.files.some((f) => f.id === item.id) ? ' · 已在本组' : ''}
                        </small>
                        {links.has(item.id) && (
                          <small>
                            原有题录链接 ·{' '}
                            {links
                              .get(item.id)
                              ?.map((x) => x.entry.title)
                              .join(' / ')}
                          </small>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
                {options.length > limit && <Button onClick={() => more(limit + 40)}>显示更多</Button>}
              </>
            ) : (
              <>
                <p className="lyrd-tip">
                  每份 PDF 会作为新作品保存在科研办公，单份上限 50
                  MB。原文件不会修改。移出工作集不会删除办公作品。
                </p>
                <input
                  ref={input}
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  hidden
                  data-reading-files=""
                  onChange={(e) => {
                    append(Array.from(e.target.files ?? []))
                    e.target.value = ''
                  }}
                />
                <div className="lyx-wrap">
                  <Button icon={FilePlus2} tone="outline" onClick={() => input.current?.click()}>
                    {local.length ? '继续添加 PDF' : '选择本机 PDF'}
                  </Button>
                  {!!local.length && <small>再次选择会接在列表末尾</small>}
                </div>
                <div className="lyrd-list">
                  {local.map((file, i) => (
                    <article key={i} className="lyx-line">
                      {local.length === 1 ? <FileText size={16} /> : <small>{i + 1}</small>}
                      <div className="lyx-flex">{file.name}</div>
                      {local.length > 1 && (
                        <div className="lyx-inline">
                          <Button
                            icon={ArrowUp}
                            label={`上移第 ${i + 1} 份 PDF`}
                            disabled={!i}
                            onClick={() => shift(i, -1)}
                          />
                          <Button
                            icon={ArrowDown}
                            label={`下移第 ${i + 1} 份 PDF`}
                            disabled={i === local.length - 1}
                            onClick={() => shift(i, 1)}
                          />
                        </div>
                      )}
                      <Button
                        icon={Trash2}
                        label={`不添加 ${file.name}`}
                        onClick={() => stage(local.filter((_, n) => n !== i))}
                      />
                    </article>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
