import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ArrowLeftRight,
  BookMarked,
  ChevronDown,
  CircleHelp,
  Columns2,
  FilePenLine,
  FilePlus2,
  FolderOpen,
  Link2,
  LoaderCircle,
  NotebookTabs,
  Plus,
  X,
} from 'lucide-react'
import { Button, Tabs, useStudio } from '../shared'
import { changeEvent } from '../library'
import { useArchive, type Archive } from './archive'
import { Arrange } from './Arrange'
import { Binding } from './Binding'
import { CaptureDialog } from './CaptureDialog'
import { ReadingContext, type DialogName, type Room } from './context'
import type { ReadingRoomProps } from './contract'
import { Readers } from './documents'
import { Imports } from './Imports'
import { grouped, opposite, position, type Clip, type Side, type Study } from './model'
import { Notebook } from './Notebook'
import { Pane } from './Pane'
import { Sources } from './Sources'
import { Restore } from './Restore'
import { Guide, Topics, Worksets, Unsaved } from './Structure'
import type { Audit } from './verify'
import { WritingDialog } from './WritingDialog'
import './room.css'

export type { ReadingRoomProps, ReadingSeed } from './contract'

function Panel({ dialog }: { dialog: DialogName }) {
  switch (dialog.kind) {
    case 'sources':
      return <Sources {...dialog} />
    case 'worksets':
      return <Worksets />
    case 'topics':
      return <Topics topic={dialog.topic} />
    case 'capture':
      return <CaptureDialog key={dialog.from.existing?.id} from={dialog.from} />
    case 'arrange':
      return <Arrange items={dialog.items} />
    case 'imports':
      return <Imports file={dialog.file} page={dialog.page} />
    case 'bind':
      return <Binding file={dialog.file} />
    case 'restore':
      return <Restore clip={dialog.clip} />
    case 'output':
      return <WritingDialog items={dialog.items} />
    case 'guide':
      return <Guide />
    case 'unsaved':
      return <Unsaved />
  }
}

function Workspace({ study, store, seed, close }: ReadingRoomProps & { study: Study; store: Archive }) {
  const { open } = useStudio()
  const [tab, switchTab] = useState<Room['mode']>('reading')
  const [dual, split] = useState(() => !matchMedia('(max-width: 690px)').matches)
  const [linked, link] = useState(false)
  const [dialog, show] = useState<DialogName>()
  const [message, status] = useState('')
  const [selected, select] = useState(new Set<string>())
  const [proof, report] = useState<Audit>()
  const [pins, pin] = useState<Partial<Record<Side, string>>>({})
  const [epoch, change] = useState(0)
  const [drag, highlight] = useState(false)
  const readers = useMemo(() => new Readers(store.owner), [store, epoch])
  const root = useRef<HTMLDialogElement>(null)
  const opened = useRef('')
  const { head, saving, error, conflict } = store.read()
  const { a, b } = study.positions
  const pair = !!a.file && !!b.file
  const closing = useRef(false)
  const leave = useCallback(() => {
    if (closing.current) return
    if (!store.read().saving && !store.read().error) return close()
    closing.current = true
    void store
      .flush()
      .then(() => {
        if (store.active && !store.read().saving) close()
      })
      .catch(() => {
        if (store.active) show({ kind: 'unsaved' })
      })
      .finally(() => {
        closing.current = false
      })
  }, [close, store])
  const latest = useRef(leave)
  latest.current = leave
  useLayoutEffect(() => {
    const host = root.current!
    host.showModal()
    const back = (e: Event) => {
      if (e.defaultPrevented || Array.from(document.querySelectorAll('dialog[open]')).at(-1) !== host)
        return
      e.preventDefault()
      latest.current()
    }
    window.addEventListener('lingyuan:back', back)
    return () => {
      window.removeEventListener('lingyuan:back', back)
      host.close()
    }
  }, [])
  useEffect(() => {
    if (!seed) return
    const key = seed.kind + ':' + seed.id
    if (opened.current === key) return
    opened.current = key
    if (seed.kind === 'workset') return
    if (seed.kind === 'pdf' && study.files.some((f) => f.id === seed.id)) {
      const side: Side = a.file === seed.id ? 'a' : b.file === seed.id ? 'b' : study.active
      store.update((s) => position(s, side, { file: seed.id, page: seed.page, view: 'image' }))
      if (seed.text)
        show({
          kind: 'capture',
          from: {
            file: seed.id,
            page: seed.page,
            span: { text: seed.text, at: seed.offset ?? -1 },
            layer: seed.ocr ? 'ocr' : 'pdf',
          },
        })
    } else show({ kind: 'sources', seed })
  }, [seed])
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => status(''), 5000)
    return () => window.clearTimeout(timer)
  }, [message])
  useEffect(() => {
    link(false)
  }, [a.file, b.file])
  useLayoutEffect(() => {
    pin({})
    report(undefined)
    select(new Set())
    link(false)
    switchTab('reading')
  }, [study.id])
  const files = study.files.map((f) => [f.id, f.record?.confirmed]).join('|')
  useEffect(() => {
    report(undefined)
    const changed = (e: Event) => {
      const { scope, id } = (e as CustomEvent<{ scope: string; id: string }>).detail
      if (scope !== store.owner) return
      const source = study.files.some((f) => f.id === id)
      if (!source && !study.files.some((f) => f.record?.library === id)) return
      report(undefined)
      if (source) change((v) => v + 1)
    }
    window.addEventListener(changeEvent, changed)
    return () => window.removeEventListener(changeEvent, changed)
  }, [files, store])
  useEffect(() => {
    report(undefined)
    select((old) => new Set([...old].filter((id) => study.clips.some((clip) => clip.id === id))))
  }, [study.clips])
  function openOriginal(id: string, locator: Parameters<Room['openOriginal']>[1]) {
    void store
      .flush()
      .then(() => {
        if (!store.active) return
        leave()
        open(id, locator)
      })
      .catch(() => show(undefined))
  }
  function revisit(items: Clip[]) {
    if (items.some((c) => !study.files.some((f) => f.id === c.file && !f.missing))) {
      status('请先找回或重新加入原件。')
      return
    }
    let next = study
    const markers: Partial<Record<Side, string>> = {}
    for (const [index, item] of items.entries()) {
      const side: Side =
        items.length === 2
          ? index === 0
            ? 'a'
            : 'b'
          : a.file === item.file
            ? 'a'
            : b.file === item.file
              ? 'b'
              : study.active
      markers[side] = item.id
      next = position(next, side, {
        file: item.file,
        page: item.page,
        view: item.quote?.layer === 'ocr' ? 'text' : 'image',
      })
    }
    store.update(() => next)
    pin(markers)
    link(false)
    split(items.length === 2)
    switchTab('reading')
  }
  function setLayout(value: Side | 'pair') {
    split(value === 'pair')
    if (value !== 'pair') {
      link(false)
      store.update((s) => position(s, value, s.positions[value]))
    }
  }
  function fileDrag(e: DragEvent<HTMLDialogElement>) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    if (dialog) {
      e.dataTransfer.dropEffect = 'none'
      return
    }
    e.dataTransfer.dropEffect = 'copy'
    if (e.type === 'drop') {
      highlight(false)
      const files = Array.from(e.dataTransfer.files)
      if (files.length) show({ kind: 'sources', files })
    } else highlight(true)
  }
  const focus = {
    a: study.clips.find((c) => c.id === pins.a),
    b: study.clips.find((c) => c.id === pins.b),
  }
  const room: Room = {
    study,
    store,
    sets: head?.sets ?? [],
    readers,
    mode: tab,
    show,
    status,
    openOriginal,
    leave,
    leaveInMemory: close,
    revisit,
    switchTab,
    focus,
    selected,
    select,
    proof,
    report,
    refresh: () => change((n) => n + 1),
  }
  function output() {
    const items = grouped(study, selected).flatMap((group) => group.clips)
    show({ kind: 'output', items })
  }
  return (
    <ReadingContext.Provider value={room}>
      <dialog
        ref={root}
        className="lyrd-room"
        aria-label="多篇研读"
        onCancel={(e) => {
          if (e.target !== e.currentTarget || e.defaultPrevented) return
          e.preventDefault()
          leave()
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault()
            store.saveSoon()
          }
        }}
        onDragOver={fileDrag}
        onDrop={fileDrag}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) highlight(false)
        }}
      >
        <header className="lyrd-header">
          <button
            className="lyrd-set"
            title="切换或新建研读工作集"
            aria-label="研读工作集"
            onClick={() => show({ kind: 'worksets' })}
          >
            <BookMarked size={20} />
            <span>
              <strong>{study.title}</strong>
              <small>
                {error ? '保存未完成' : saving ? '保存中…' : '本机研读'} · {study.files.length} 份 PDF
              </small>
            </span>
            <ChevronDown size={15} />
          </button>
          <div className="lyrd-switch">
            <button aria-pressed={tab === 'reading'} onClick={() => switchTab('reading')}>
              <Columns2 size={16} />
              对照阅读
            </button>
            <button aria-pressed={tab === 'notebook'} onClick={() => switchTab('notebook')}>
              <NotebookTabs size={16} />
              研读笔记 {study.clips.length}
            </button>
          </div>
          <Button icon={FolderOpen} label="研读资料" onClick={() => show({ kind: 'sources' })}>
            资料
          </Button>
          <Button
            icon={FilePenLine}
            tone="primary"
            label="写作与导出"
            disabled={!study.clips.length && !study.topics.some((t) => t.thought.trim())}
            onClick={output}
          >
            写作{selected.size ? ` ${selected.size}` : ''}
          </Button>
          <Button
            icon={CircleHelp}
            label="研读说明"
            className="lyrd-help"
            onClick={() => show({ kind: 'guide' })}
          />
          <Button icon={X} label="关闭多篇研读" onClick={leave} />
        </header>
        {error && (
          <div className="lyrd-banner" role="alert">
            <span>{error}</span>
            {conflict ? (
              <Button onClick={() => show({ kind: 'unsaved' })}>处理变更</Button>
            ) : (
              <Button onClick={store.saveSoon}>重试保存</Button>
            )}
          </div>
        )}
        {message && (
          <div className="lyrd-banner" role="status">
            <span>{message}</span>
            <Button icon={X} label="关闭消息" onClick={() => status('')} />
          </div>
        )}
        {tab === 'notebook' ? (
          <Notebook key={study.id} />
        ) : !study.files.length ? (
          <div className="lyrd-empty lyrd-intro">
            <div className="lyrd-books" aria-hidden>
              <span>
                A<i />
                <i />
                <i />
              </span>
              <span>
                B<i />
                <i />
                <i />
              </span>
            </div>
            <h2>添加研读资料</h2>
            <p>可对照阅读多份 PDF，按主题整理原文摘录和个人观点。</p>
            <div className="lyx-wrap">
              <Button tone="primary" icon={Plus} onClick={() => show({ kind: 'sources' })}>
                从科研办公添加
              </Button>
              <Button tone="outline" icon={FilePlus2} onClick={() => show({ kind: 'sources', files: [] })}>
                选择本机 PDF
              </Button>
            </div>
            <Button className="lyrd-intro-guide" onClick={() => show({ kind: 'guide' })}>
              研读说明
            </Button>
          </div>
        ) : (
          <>
            <div className="lyrd-window-bar">
              <Tabs<Side | 'pair'>
                options={[
                  ['a', 'A'],
                  ['b', 'B'],
                  ['pair', '对照'],
                ]}
                value={dual ? 'pair' : study.active}
                label="显示阅读窗"
                onChange={setLayout}
              />
              {dual && (
                <>
                  <Button
                    label="互换阅读窗"
                    icon={ArrowLeftRight}
                    disabled={!pair}
                    onClick={() => {
                      pin({ a: pins.b, b: pins.a })
                      store.update((s) => ({ ...s, active: opposite(s.active), positions: { a: b, b: a } }))
                    }}
                  />
                  <Button icon={Link2} aria-pressed={linked} disabled={!pair} onClick={() => link(!linked)}>
                    {linked ? '取消联动' : '联动翻页'}
                  </Button>
                </>
              )}
              <span className="lyx-flex" />
              <Button
                className="lyrd-add"
                icon={Plus}
                onClick={() =>
                  show({ kind: 'sources', side: !a.file ? 'a' : !b.file ? 'b' : study.active })
                }
              >
                添加 PDF
              </Button>
              <Button
                className="lyrd-mobile-help"
                icon={CircleHelp}
                label="阅读帮助"
                onClick={() => show({ kind: 'guide' })}
              />
            </div>
            <div className="lyrd-windows" data-dual={dual}>
              {dialog?.kind !== 'output' &&
                (['a', 'b'] as const).map(
                  (side) =>
                    (dual || side === study.active) && (
                      <Pane
                        key={side + '-' + study.positions[side].file}
                        side={side}
                        linked={linked}
                        unlink={() => link(false)}
                      />
                    ),
                )}
            </div>
          </>
        )}
        {drag && (
          <div className="lyrd-drop">
            <FilePlus2 size={22} />
            松开后核对加入的 PDF
          </div>
        )}
        {dialog && <Panel dialog={dialog} />}
      </dialog>
    </ReadingContext.Provider>
  )
}

export default function ReadingRoom(props: ReadingRoomProps) {
  const { scope } = useStudio()
  return <OwnedRoom key={scope} {...props} scope={scope} />
}

function OwnedRoom({ scope, ...props }: ReadingRoomProps & { scope: string }) {
  const { store, study, error } = useArchive(scope)
  const target = props.seed?.kind === 'workset' ? props.seed.id : ''
  const [request, finish] = useState<{ id: string; error?: string }>()
  const [retry, again] = useState(0)
  const ready = !!study
  useEffect(() => {
    if (!target || !ready) return
    let live = true
    void store
      .choose(target)
      .then(() => {
        if (!live) return
        if (store.read().study?.id !== target) throw new Error('工作集有更新，请重试。')
        finish({ id: target })
      })
      .catch((e) => {
        if (live) finish({ id: target, error: e instanceof Error ? e.message : '找不到指定研读工作集。' })
      })
    return () => {
      live = false
    }
  }, [store, ready, target, retry])
  // A direct link must not briefly open a different paper from the previous session.
  const issue = !study ? error : request?.id === target ? request.error : undefined
  if (!study || (target && (request?.id !== target || issue)))
    return (
      <div className="lyx-busy">
        <span role="status">
          {issue ? (
            <>
              {issue}
              <Button
                onClick={() => {
                  if (!study) void store.open()
                  else {
                    finish(undefined)
                    again((n) => n + 1)
                  }
                }}
              >
                重试
              </Button>
              <Button onClick={props.close}>返回</Button>
            </>
          ) : (
            <>
              <LoaderCircle size={17} className="lyx-spin" />
              正在打开多篇研读
            </>
          )}
        </span>
      </div>
    )
  return <Workspace {...props} study={study} store={store} />
}
