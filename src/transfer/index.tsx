import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive as ArchiveIcon,
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FolderInput,
  LoaderCircle,
  PackageOpen,
  X,
} from 'lucide-react'
import { openArchive } from './archive'
import type { Archive, Job, LocalItem, Receipt, Review, Reviewed, TransferProps } from './contracts'
import { deliver } from './delivery'
import { changeSet, FilePicker, modeNames, Picker, type Flow } from './Picker'
import { Completion } from './Receipt'
import { restoreSelected } from './restore'
import { inventory, reviewSelection } from './review'
import { IncomingReview, OutgoingReview } from './ReviewPanel'
import { dateStamp, errText, itemLimit, sizeText } from './shared'
import { Summary } from './Summary'
import './transfer.css'

export type { TransferProps } from './contracts'
type Progress = Parameters<NonNullable<Job['progress']>>[0]
type Task = { controller: AbortController; result: Promise<void>; final: boolean }
const modes = { delivery: PackageOpen, migration: ArchiveIcon, restore: FolderInput }
const defaultName = (flow: Flow) => (flow === 'migration' ? '设备迁移' : '成果交付') + '-' + dateStamp()

// Preserve only the selected IDs and review preferences while a user checks an original.
let returning:
  { scope: string; keys: string[]; mask: boolean; filename: string; anonymous: boolean } | undefined
if (typeof window !== 'undefined')
  window.addEventListener('lingyuan:scope-leave', () => {
    returning = undefined
  })

export default function Transfer(api: TransferProps) {
  return <TransferPage api={api} key={api.scope} />
}

function TransferPage({ api }: { api: TransferProps }) {
  const { scope, notes } = api
  const [from, preset] = useState<TransferProps['preset']>()
  const [resume] = useState(() => (!api.preset && returning?.scope === scope ? returning : undefined))
  useEffect(() => {
    returning = undefined
  }, [])
  const [items, set] = useState<LocalItem[]>([])
  const [flow, choose] = useState<Flow>('delivery')
  const [checked, pick] = useState(new Set<string>(resume?.keys))
  const [readingNotes, setReadingNotes] = useState(new Set<string>())
  const [imports, mark] = useState(new Set<string>())
  const [archive, load] = useState<Archive>()
  const [review, setReview] = useState<Review>()
  const [name, rename] = useState(() => resume?.filename || defaultName('delivery'))
  const [anonymous, audit] = useState(resume?.anonymous ?? false)
  const [mask, protect] = useState(resume?.mask ?? true)
  const [project, assign] = useState<string>()
  const [reviewing, inspect] = useState(false)
  const [error, fail] = useState('')
  const [progress, report] = useState<Progress>()
  const [receipt, finish] = useState<Receipt>()
  const [pending, wait] = useState(true)
  const root = useRef<HTMLDivElement>(null)
  const task = useRef<Task | null>(null)
  const alive = useRef(true)
  const generation = useRef(0)
  const restoring = flow === 'restore'
  const active = restoring ? imports : checked
  const outgoing = useMemo(() => items.filter((i) => checked.has(i.key)), [items, checked])
  const incoming = useMemo(
    () => archive?.entries.filter((i) => imports.has(i.key)) || [],
    [archive, imports],
  )
  const selected = restoring ? incoming : outgoing
  const available = useMemo(
    () => new Set(items.filter((r) => r.kind === 'pdf').map((r) => r.originId)),
    [items],
  )
  const sources = useMemo(
    () => items.filter((i) => i.kind === 'research' || i.kind === 'document' || i.kind === 'pdf'),
    [items],
  )
  const reduce = flow === 'delivery' && anonymous && mask
  useEffect(() => {
    if (reduce || !reviewing) setReadingNotes((old) => (old.size ? new Set<string>() : old))
  }, [reduce, reviewing])
  const stage = receipt ? 3 : reviewing ? 2 : 1
  const disabled =
    !selected.length ||
    selected.length > itemLimit ||
    !!progress ||
    (!restoring && pending) ||
    (reviewing && !restoring && (!review?.items.length || review.items.some((r) => r.problem)))
  const caption = restoring
    ? sizeText(incoming.reduce((n, i) => n + i.bytes, 0))
    : reviewing && review
      ? '约 ' + sizeText(review.estimated)
      : ''
  const refresh = async () => {
    const current = ++generation.current
    wait(true)
    try {
      const list = await inventory({ scope, notes }, (message) => {
        if (current === generation.current && alive.current) fail(message)
      })
      if (current !== generation.current || !alive.current) return
      set(list)
      const keys = new Set(list.map((i) => i.key))
      pick((old) => new Set([...old].filter((key) => keys.has(key))))
    } catch (e) {
      if (alive.current) fail(errText(e))
    } finally {
      if (current === generation.current && alive.current) wait(false)
    }
  }
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      generation.current++
      task.current?.controller.abort()
    }
  }, [scope])
  useEffect(() => {
    void refresh()
  }, [scope, notes])
  useEffect(() => {
    if (root.current) root.current.scrollTop = 0
  }, [flow, stage, archive])
  function run(label: string, action: (job: Job) => Promise<void>) {
    if (task.current) return
    const controller = new AbortController()
    const entry: Task = { controller, result: Promise.resolve(), final: false }
    task.current = entry
    fail('')
    report({ at: 0, count: 1, message: label })
    const job: Job = {
      signal: controller.signal,
      progress: (next) => {
        entry.final = !!next.final
        if (alive.current) report(next)
      },
    }
    entry.result = Promise.resolve()
      .then(() => action(job))
      .catch((error) => {
        if (alive.current) fail(controller.signal.aborted ? '操作已停止。' : errText(error))
      })
      .finally(() => {
        task.current = null
        if (alive.current) report(undefined)
      })
  }
  const resetFile = () => {
    load(undefined)
    mark(new Set())
    assign(undefined)
    fail('')
  }
  const readFile = (file: File) =>
    run('检查文件清单', async (job) => {
      const loaded = await openArchive(file)
      if (job.signal?.aborted) return
      load(loaded)
      mark(new Set())
      assign(undefined)
    })
  useEffect(() => {
    if (!api.archive) return
    switchMode('restore')
    readFile(api.archive)
    api.onConsumed?.()
  }, [api.archive])
  useEffect(() => {
    if (!api.preset || api.archive) return
    preset(api.preset)
    pick(new Set(api.preset.keys))
    choose('delivery')
    rename(api.preset.title)
    inspect(false)
    setReview(undefined)
    finish(undefined)
    api.onConsumed?.()
  }, [api.preset])
  function switchMode(next: Flow) {
    if (next === flow || task.current) return
    inspect(false)
    setReview(undefined)
    fail('')
    choose(next)
    rename(defaultName(next))
    audit(false)
    protect(true)
  }
  const prepare = (ids = checked) => {
    if (flow === 'restore') {
      inspect(true)
      return
    }
    const selected = items.filter((i) => ids.has(i.key))
    run('正在核对作品', async (job) => {
      const next = await reviewSelection(api, selected, flow, job)
      if (job.signal?.aborted) return
      setReview(next)
      pick(ids)
      inspect(true)
    })
  }
  const execute = () => {
    if (disabled) return
    if (!reviewing) {
      prepare()
      return
    }
    if (restoring && archive)
      run('准备恢复', async (job) => {
        const result = await restoreSelected(api, archive, [...imports], project, job)
        if (alive.current) {
          finish(result)
          load(undefined)
        }
      })
    else if (review)
      run('准备打包', async (job) => {
        const result = await deliver(
          api,
          review,
          { title: name, reduce, readingNotes: [...readingNotes] },
          job,
        )
        if (alive.current) finish(result)
      })
  }
  const original = (row: Reviewed) => {
    returning = { scope, keys: [...checked], mask, filename: name, anonymous }
    const { kind, originId: itemId } = row
    if (kind === 'board') api.openBoard?.({ itemId })
    else if (kind === 'note') api.openNote?.(itemId)
    else if (kind === 'reading') api.openReading?.(itemId)
    else api.openStudio?.({ kind, itemId, locator: row.flags.find((f) => f.locator)?.locator })
  }
  const include = (ids: string[], catalogues = false) => {
    const rows = items
      .filter(
        (i) =>
          (catalogues ? i.kind === 'document' || i.kind === 'research' : i.kind === 'pdf') &&
          ids.includes(i.originId),
      )
      .map((i) => i.key)
    prepare(changeSet(checked, rows, true))
  }
  const remove = (key: string) => {
    pick(changeSet(checked, [key], false))
    setReadingNotes((old) => changeSet(old, [key], false))
    if (!review) return
    const rows = review.items.filter((i) => i.key !== key)
    if (!rows.length) {
      setReview(undefined)
      inspect(false)
      return
    }
    setReview({ ...review, items: rows, estimated: rows.reduce((sum, i) => sum + i.estimate, 0) })
  }
  const previous = () => {
    inspect(false)
    fail('')
    setReview(undefined)
  }
  const again = () => {
    finish(undefined)
    previous()
    resetFile()
    pick(new Set())
    audit(false)
    protect(true)
    rename(defaultName(flow))
    void refresh()
  }

  useEffect(() => {
    const back = (event: Event) => {
      if (event.defaultPrevented || document.querySelector('dialog[open],.drawer-dim')) return
      if (task.current) {
        if (!task.current.final) task.current.controller.abort()
      } else if (receipt) again()
      else if (reviewing) previous()
      else if (restoring && archive) resetFile()
      else return
      event.preventDefault()
    }
    const closing = (event: Event) => {
      const current = task.current
      if (!current) return
      if (!current.final) current.controller.abort()
      const { waitUntil } = (event as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail
      waitUntil(current.result)
    }
    window.addEventListener('lingyuan:back', back)
    window.addEventListener('lingyuan:flush', closing)
    return () => {
      window.removeEventListener('lingyuan:back', back)
      window.removeEventListener('lingyuan:flush', closing)
    }
  })

  const selectedItems = reviewing && review ? review.items : selected
  return (
    <section className="lypack-root">
      <div className="lypack-scroll" ref={root} inert={!!progress}>
        <div className="lypack-page">
          <header className="lypack-header">
            <h1>作品交付与备份</h1>
            <ol aria-label="操作步骤">
              {['选择作品', '核对内容', '收据'].map((name, i) => (
                <li
                  key={i}
                  aria-current={stage === i + 1 ? 'step' : undefined}
                  data-complete={stage > i + 1}
                >
                  <span>{stage > i + 1 ? <Check size={13} /> : i + 1}</span>
                  {name}
                </li>
              ))}
            </ol>
          </header>
          {receipt ? (
            <Completion api={api} receipt={receipt} again={again} />
          ) : (
            <>
              <nav className="lypack-tabs">
                {(Object.keys(modes) as Flow[]).map((key) => {
                  const Icon = modes[key]
                  return (
                    <button key={key} aria-pressed={flow === key} onClick={() => switchMode(key)}>
                      <Icon size={17} />
                      {modeNames[key]}
                    </button>
                  )
                })}
              </nav>
              {from && !restoring && !pending && !reviewing && (
                <div className="lypack-preset">
                  <PackageOpen size={18} />
                  <span>
                    <b>
                      {from.from} · {from.title}
                    </b>
                    <small>
                      已找到 {items.filter((i) => from.keys.includes(i.key)).length} / {from.keys.length}{' '}
                      项本机成果，核对后可增减选择。未找到的作品可能已移除。
                    </small>
                  </span>
                  <button onClick={() => preset(undefined)} aria-label="关闭来源说明">
                    <X size={16} />
                  </button>
                </div>
              )}
              <div className="lypack-grid">
                <Summary
                  flow={flow}
                  items={selectedItems}
                  reviewing={reviewing}
                  name={name}
                  rename={rename}
                />
                <section className="lypack-main">
                  {!reviewing && restoring && (
                    <FilePicker archive={archive} read={readFile} clear={resetFile} />
                  )}
                  {!reviewing &&
                    (!restoring || archive) &&
                    (!restoring && pending ? (
                      <div className="loading">
                        <LoaderCircle className="spin" size={21} />
                        读取本机作品
                      </div>
                    ) : (
                      <Picker
                        key={flow + (archive?.name || '')}
                        flow={flow}
                        items={restoring ? archive?.entries || [] : items}
                        chosen={active}
                        set={restoring ? mark : pick}
                        projects={api.projects}
                        reload={restoring ? undefined : () => void refresh()}
                      />
                    ))}
                  {reviewing && restoring && archive && (
                    <IncomingReview
                      archive={archive}
                      items={incoming}
                      projects={api.projects}
                      project={project}
                      assign={assign}
                    />
                  )}
                  {reviewing && !restoring && review && (
                    <OutgoingReview
                      review={review}
                      anonymous={anonymous}
                      audit={audit}
                      reduce={reduce}
                      protect={protect}
                      remove={remove}
                      available={available}
                      include={include}
                      sources={sources}
                      openReading={api.openReading ? original : undefined}
                      readingNotes={readingNotes}
                      includeReading={(key, include) =>
                        setReadingNotes((old) => changeSet(old, [key], include))
                      }
                      open={api.openStudio && api.openNote && api.openBoard ? original : undefined}
                    />
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      </div>
      {error && (
        <div role="alert" className="alert-panel">
          <span className="flex-1">{error}</span>
          <button className="icon-btn" aria-label="关闭提示" onClick={() => fail('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {!receipt && (!restoring || archive) && (
        <footer className="lypack-actions" inert={!!progress}>
          <div>
            <div className="lypack-selection">
              <strong>已选 {selectedItems.length} 项</strong>
              {caption && <span>{caption}</span>}
              {!reviewing && !!active.size && (
                <button
                  className="text-btn"
                  onClick={() => (restoring ? mark(new Set()) : pick(new Set()))}
                >
                  清空
                </button>
              )}
              {selectedItems.length > itemLimit && <span className="danger">每次最多 {itemLimit} 项</span>}
            </div>
            {reviewing && (
              <button className="btn" onClick={previous}>
                <ArrowLeft size={15} />
                上一步
              </button>
            )}
            <button className="btn primary" onClick={execute} disabled={disabled}>
              {reviewing && !restoring && <Download size={16} />}
              {reviewing ? (restoring ? '恢复到本机' : '保存 ZIP') : '核对内容'}
              {!reviewing && <ArrowRight size={16} />}
            </button>
          </div>
        </footer>
      )}
      {progress && (
        <div className="lypack-working" role="status">
          <div>
            <LoaderCircle size={24} className="spin" />
            <strong>{progress.message}</strong>
            <progress max={progress.count} value={progress.at} />
            <span>
              {Math.min(progress.count, progress.at + 1)} / {progress.count}
            </span>
            {!progress.final && (
              <button className="btn sm" onClick={() => task.current?.controller.abort()}>
                停止
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
