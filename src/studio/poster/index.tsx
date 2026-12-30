import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpenCheck,
  ChartColumn,
  Check,
  ChevronRight,
  CircleAlert,
  Download,
  FileSpreadsheet,
  FolderOpen,
  ImagePlus,
  LoaderCircle,
  PanelTop,
  Redo2,
  Route,
  Save,
  Settings2,
  Text,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { Button, Dialog, Tabs, useStudio } from '../shared'
import { defaultNames, errorText, uid, type Paper } from '../model'
import { isFigure } from '../media'
import { useTask } from '../reading/useTask'
import { paperParts } from '../slides/defense/paper'
import {
  appendBlocks,
  blank,
  block,
  example,
  labels,
  limits,
  numberOf,
  pageName,
  type Block,
  type Poster,
} from './model'
import { compose } from './layout'
import {
  checkCapacity,
  deletePoster,
  imagesOf,
  list,
  openPoster,
  readPhoto,
  readPoster,
  savePoster,
  type Entry,
} from './archive'
import { Sheet, Stage } from './Preview'
import { Welcome, Shelf, type Target } from './Shelf'
import { PaperSource } from './PaperSource'
import { BookSource } from './BookSource'
import { ExportDialog } from './ExportDialog'
import { Properties } from './Properties'
import '../slides/defense/defense.css'
import './poster.css'

export interface PosterProps {
  title: string
  paper: Paper
  paperId: string
  close: () => void
}
type Pane = 'list' | 'preview' | 'edit'
type Action = Target | { kind: 'import'; value: Poster }
type Popup =
  | { kind: 'paper' | 'book' | 'export' | 'shelf' }
  | { kind: 'copy'; alias: string }
  | { kind: 'drop'; entry: Entry }
  | { kind: 'remove'; item: Block }
  | { kind: 'confirm'; target: Action }

function limited(snapshot: Poster[]) {
  const unique = new Set<string>()
  let bytes = 0
  for (let i = snapshot.length - 1; i >= 0; i--) {
    for (const image of imagesOf(snapshot[i])) {
      if (!unique.has(image.data)) {
        unique.add(image.data)
        bytes += image.data.length
      }
    }
    if (bytes > 34 * 1024 * 1024 || snapshot.length - i > 28) return snapshot.slice(i + 1)
  }
  return snapshot
}

export default function PosterEditor({ title, paper, paperId, close }: PosterProps) {
  const { scope } = useStudio()
  const task = useTask()
  const [source] = useState(() => {
    const figures = Object.fromEntries(
      Object.entries(paper.figures ?? {}).filter(([, image]) => isFigure(image)),
    )
    return { paper, parts: paperParts(title, { ...paper, figures }) }
  })
  const { parts } = source
  const draftTitle = !paper.text.trim() && title === defaultNames.document ? '' : parts.title
  const [poster, set] = useState(() => blank(draftTitle))
  const [saved, mark] = useState<Poster | undefined>(poster)
  const [record, track] = useState<Entry>()
  const [entries, refresh] = useState<Entry[]>([])
  const [welcome, launch] = useState(true)
  const [focus, choose] = useState('style')
  const [pane, show] = useState<Pane>('preview')
  const [panel, popup] = useState<Popup>()
  const [message, notice] = useState('')
  const root = useRef<HTMLDialogElement>(null)
  const form = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const photoId = useRef('')
  const history = useRef({ past: [] as Poster[], future: [] as Poster[], group: '', time: 0 })
  const dirty = saved !== poster
  const plan = useMemo(() => compose(poster), [poster])
  const problems = plan.issues.filter((issue) => issue.stop)
  const back = useRef(() => {})
  const shortcut = useRef<(event: KeyboardEvent) => void>(() => {})
  const sequence = useRef(0)
  const busy = task.busy

  function dismiss() {
    if (busy) return
    popup(undefined)
    task.fail('')
  }
  function open(next: Popup) {
    task.fail('')
    notice('')
    popup(next)
  }
  function reload() {
    const id = ++sequence.current
    void list(scope)
      .then((value) => {
        if (sequence.current === id) refresh(value)
      })
      .catch((e) => {
        if (sequence.current === id) task.fail(errorText(e))
      })
  }
  function shelf() {
    open({ kind: 'shelf' })
    reload()
  }
  function select(id: string, tab: Pane = 'edit') {
    choose(id)
    show(tab)
  }
  function remember(next: Poster, key = '') {
    const h = history.current
    const time = Date.now()
    if (!key || key !== h.group || time - h.time > 1000 || poster === saved)
      h.past = limited([...h.past, poster])
    h.future = []
    h.group = key
    h.time = time
    set(next)
    notice('')
    task.fail('')
  }
  function restore(direction: 'past' | 'future') {
    const h = history.current
    const next = h[direction].pop()
    if (!next) return
    const opposite = direction === 'past' ? 'future' : 'past'
    h[opposite] = limited([...h[opposite], poster])
    h.group = ''
    if (!['style', 'header', 'footer'].includes(focus) && !next.blocks.some((b) => b.id === focus))
      choose('style')
    set(next)
    notice('')
    task.fail('')
  }
  function replace(value: Poster, entry?: Entry, imported = false) {
    history.current = { past: [], future: [], time: 0, group: '' }
    set(value)
    mark(imported ? undefined : value)
    track(entry)
    launch(false)
    select('style', value.blocks.length ? 'preview' : 'list')
    popup(undefined)
    task.fail('')
    notice(imported ? '源文件已打开为独立副本。请保存到本机。' : '')
  }
  async function persist(signal: AbortSignal, copy = false, alias?: string) {
    const result = await savePoster(scope, paperId, poster, copy ? undefined : record, alias)
    signal.throwIfAborted()
    sequence.current++
    refresh(result.entries)
    mark(poster)
    track(result.current)
    history.current.group = ''
    notice(copy ? '已另存为本机副本。' : '海报已保存在本机。')
  }
  function save(copy = false, alias?: string) {
    if (copy && !alias?.trim()) {
      open({ kind: 'copy', alias: (poster.title.trim() || '未命名海报').slice(0, 54) + ' · 副本' })
      return
    }
    void task.run('正在保存本机海报', async (signal) => {
      await persist(signal, copy, alias)
      popup(undefined)
    })
  }
  async function perform(target: Action, signal: AbortSignal) {
    if (target.kind === 'close') {
      close()
      return
    }
    if (target.kind === 'entry') {
      const value = await openPoster(scope, target.entry)
      signal.throwIfAborted()
      replace(value, target.entry)
    } else if (target.kind === 'import') replace(target.value, undefined, true)
    else if (target.kind === 'demo') replace(example())
    else replace(blank(draftTitle, target.kind === 'template' || welcome ? poster : undefined))
  }
  function proceed(target: Action, saveFirst = false) {
    void task.run(saveFirst ? '正在保存当前海报' : '正在打开', async (signal) => {
      if (saveFirst) await persist(signal)
      await perform(target, signal)
    })
  }
  function request(target: Action) {
    if (dirty) open({ kind: 'confirm', target })
    else proceed(target)
  }
  function read(input: File) {
    void task.run('正在检查源文件', async (signal) => {
      const value = await readPoster(input)
      signal.throwIfAborted()
      if (dirty) open({ kind: 'confirm', target: { kind: 'import', value } })
      else replace(value, undefined, true)
    })
  }
  function append(items: Block[]) {
    const next = { ...poster, blocks: appendBlocks(poster.blocks, items) }
    checkCapacity(next)
    remember(next)
    popup(undefined)
    launch(false)
    if (items.length) select(items[0].id, items.length > 1 ? 'preview' : 'edit')
  }
  function create(kind: 'text' | 'steps' | 'table') {
    try {
      append([block(kind)])
    } catch (e) {
      task.fail(errorText(e))
    }
  }
  function photo(id: string) {
    photoId.current = id
    file.current?.click()
  }
  function importPhoto(input: File) {
    const target = photoId.current
    void task.run('正在处理本机图片', async (signal) => {
      const image = await readPhoto(input)
      signal.throwIfAborted()
      if (!target) append([block('image', { image })])
      else {
        const next =
          target === 'header'
            ? { ...poster, badge: image }
            : {
                ...poster,
                blocks: poster.blocks.map((b) => (b.id === target ? { ...b, image, origin: '' } : b)),
              }
        checkCapacity(next)
        remember(next)
      }
      notice(`已加入 ${image.width} × ${image.height} px 的本机图片。请核对实际印刷尺寸。`)
    })
  }
  function move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= poster.blocks.length || to >= poster.blocks.length)
      return
    const blocks = poster.blocks.slice()
    blocks.splice(to, 0, ...blocks.splice(from, 1))
    remember({ ...poster, blocks })
  }
  function duplicate(item: Block) {
    const blocks = poster.blocks.slice()
    const copy = { ...item, id: uid() }
    blocks.splice(blocks.indexOf(item) + 1, 0, copy)
    const next = { ...poster, blocks }
    try {
      checkCapacity(next)
      remember(next)
      select(copy.id)
    } catch (e) {
      task.fail(errorText(e))
    }
  }
  function remove(item: Block) {
    const i = poster.blocks.indexOf(item)
    const blocks = poster.blocks.filter((b) => b !== item)
    remember({ ...poster, blocks })
    select((blocks[i] ?? blocks.at(-1))?.id ?? 'style', blocks.length ? 'edit' : 'list')
    popup(undefined)
  }
  function drop(entry: Entry) {
    void task.run('正在删除海报', async (signal) => {
      const entries = await deletePoster(scope, entry)
      signal.throwIfAborted()
      sequence.current++
      refresh(entries)
      open({ kind: 'shelf' })
    })
  }

  back.current = () => {
    if (!busy && !panel) request({ kind: 'close' })
  }
  // Undo and redo can disable the focused button. In that case the next shortcut
  // targets the window, so check ownership of the top dialog before handling it.
  shortcut.current = (e) => {
    if ((!e.ctrlKey && !e.metaKey) || e.isComposing || e.defaultPrevented || e.altKey) return
    const node = root.current
    const top = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
    if (!node?.open || !top || !node.contains(top)) return
    const key = e.key.toLowerCase()
    const editing = top === node && !busy && !panel && !welcome
    if (key === 's') {
      e.stopPropagation()
      e.preventDefault()
      if (editing && !e.repeat) save(e.shiftKey)
    }
    if (
      (key === 'z' || key === 'y') &&
      editing &&
      !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
    ) {
      e.preventDefault()
      e.stopPropagation()
      restore(key === 'y' || e.shiftKey ? 'future' : 'past')
    }
  }
  useEffect(() => {
    const node = root.current!
    node.showModal()
    reload()
    const handle = (event: Event) => {
      if (
        event.defaultPrevented ||
        !node.open ||
        node !== Array.from(document.querySelectorAll('dialog[open]')).at(-1)
      )
        return
      event.preventDefault()
      back.current()
    }
    window.addEventListener('lingyuan:back', handle)
    const keydown = (e: KeyboardEvent) => shortcut.current(e)
    window.addEventListener('keydown', keydown, true)
    return () => {
      sequence.current++
      window.removeEventListener('lingyuan:back', handle)
      window.removeEventListener('keydown', keydown, true)
      node.close()
    }
  }, [])
  useEffect(() => {
    form.current?.scrollTo(0, 0)
  }, [focus])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => notice(''), 5200)
    return () => clearTimeout(timer)
  }, [message])

  const undo = (
    <div className="lypo-undo">
      <Button
        label="撤销海报修改"
        icon={Undo2}
        disabled={!history.current.past.length}
        onClick={() => restore('past')}
      />
      <Button
        label="重做海报修改"
        icon={Redo2}
        disabled={!history.current.future.length}
        onClick={() => restore('future')}
      />
    </div>
  )
  const extra = task.busy ? (
    <small role="status">{task.progress}</small>
  ) : task.error ? (
    <p className="lyx-error" role="alert">
      {task.error}
    </p>
  ) : null
  const accepted = poster.blocks.length < limits.blocks
  return (
    <dialog
      ref={root}
      className="lypo-room"
      aria-label="学术海报"
      onCancel={(e) => {
        if (e.currentTarget === e.target) {
          e.preventDefault()
          back.current()
        }
      }}
    >
      <input
        type="file"
        hidden
        accept="image/png,image/jpeg"
        aria-label="选择本机海报图片"
        ref={file}
        onChange={(e) => {
          const input = e.target.files?.[0]
          e.target.value = ''
          if (input) importPhoto(input)
        }}
      />
      <div className="lypo-shell" inert={busy}>
        <header className="lypo-top">
          <Button icon={X} label="关闭学术海报" onClick={() => request({ kind: 'close' })} />
          <div className="lypo-name">
            <strong>{welcome ? '学术海报' : record?.alias || poster.title || '未命名海报'}</strong>
            <small>
              {welcome
                ? '本机排版 · 不修改文稿'
                : dirty
                  ? '有未保存的修改'
                  : record
                    ? '已存本机'
                    : poster.demo
                      ? '演练样张 · 模拟数据'
                      : '尚未保存'}
            </small>
          </div>
          {welcome ? (
            <Button label="本机海报" icon={FolderOpen} onClick={shelf}>
              本机海报
            </Button>
          ) : (
            <>
              {undo}
              <Button label="本机海报" icon={FolderOpen} onClick={shelf}>
                <span>本机海报</span>
              </Button>
              <Button label="保存海报" tone="outline" icon={Save} onClick={() => save()}>
                <span>保存</span>
              </Button>
              <Button
                label="校对导出"
                tone="primary"
                icon={Download}
                onClick={() => open({ kind: 'export' })}
              >
                校对导出
              </Button>
            </>
          )}
        </header>
        {!panel && !!(task.error || message) && (
          <div className="lypo-message" role={task.error ? 'alert' : 'status'}>
            {task.error ? <CircleAlert size={16} /> : <Check size={16} />}
            <span>{task.error || message}</span>
            <Button
              icon={X}
              label="收起消息"
              onClick={() => {
                task.fail('')
                notice('')
              }}
            />
          </div>
        )}
        {welcome ? (
          <Welcome
            entries={entries}
            paperId={paperId}
            open={request}
            read={read}
            layout={poster}
            configure={(stock) => {
              const selected = { ...poster, ...stock }
              set(selected)
              mark(selected)
            }}
            title={parts.title}
            materials={parts.items.filter((i) => !i.problem && i.kind !== 'speaker').length}
            source={() => open({ kind: 'paper' })}
          />
        ) : (
          <>
            <div className="lypo-layout" data-pane={pane}>
              <aside className="lypo-list">
                <div className="lypo-cap">
                  <strong>添加内容</strong>
                  {undo}
                </div>
                <div className="lypo-add">
                  <Button
                    tone="soft"
                    icon={BookOpenCheck}
                    disabled={!accepted}
                    onClick={() => open({ kind: 'paper' })}
                  >
                    从论文选材
                  </Button>
                  <Button
                    tone="outline"
                    icon={FileSpreadsheet}
                    disabled={!accepted}
                    onClick={() => open({ kind: 'book' })}
                  >
                    工作簿
                  </Button>
                  <Button icon={Text} disabled={!accepted} onClick={() => create('text')}>
                    文字
                  </Button>
                  <Button icon={ImagePlus} disabled={!accepted} onClick={() => photo('')}>
                    图片
                  </Button>
                  <Button icon={ChartColumn} disabled={!accepted} onClick={() => create('table')}>
                    图表
                  </Button>
                  <Button icon={Route} disabled={!accepted} onClick={() => create('steps')}>
                    流程
                  </Button>
                </div>
                <div className="lypo-cap">
                  <strong>版面顺序</strong>
                  <small>
                    {poster.blocks.length} / {limits.blocks}
                  </small>
                </div>
                <div className="lypo-blocks">
                  <button aria-current={focus === 'style'} onClick={() => select('style')}>
                    <Settings2 size={16} />
                    纸张与版式
                  </button>
                  <button aria-current={focus === 'header'} onClick={() => select('header')}>
                    <PanelTop size={16} />
                    标题与作者
                  </button>
                  {poster.blocks.map((b, i) => {
                    const issue = problems.find((e) => e.id === b.id)
                    const col = plan.groups.find((g) => g.id === b.id)?.column
                    return (
                      <button
                        key={b.id}
                        aria-current={focus === b.id}
                        onClick={() => select(b.id)}
                        draggable
                        onDragStart={(e) =>
                          e.dataTransfer.setData('application/x-lingyuan-poster-block', b.id)
                        }
                        onDragOver={(e) => {
                          if (e.dataTransfer.types.includes('application/x-lingyuan-poster-block'))
                            e.preventDefault()
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          const id = e.dataTransfer.getData('application/x-lingyuan-poster-block')
                          move(
                            poster.blocks.findIndex((r) => r.id === id),
                            i,
                          )
                        }}
                      >
                        <b>{numberOf(i)}</b>
                        <span>
                          <strong>{b.heading || b.caption || b.body || labels[b.kind]}</strong>
                          <small>
                            {labels[b.kind]} · {col ? '第 ' + col + ' 栏' : '通栏'}
                          </small>
                        </span>
                        {issue ? (
                          <CircleAlert size={15} className="lyx-error" />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                      </button>
                    )
                  })}
                  <button aria-current={focus === 'footer'} onClick={() => select('footer')}>
                    <PanelTop size={16} style={{ transform: 'rotate(180deg)' }} />
                    页脚与二维码
                  </button>
                </div>
              </aside>
              <section className="lypo-view">
                <div className="lypo-cap">
                  <button onClick={() => select('style')}>{pageName(poster)}</button>
                  <button data-stop={!!problems.length} onClick={() => open({ kind: 'export' })}>
                    {problems.length ? `${problems.length} 处需修正` : `正文占用 ${plan.usage}%`}
                  </button>
                </div>
                <Stage plan={plan} focus={focus}>
                  <Sheet plan={plan} active={focus} choose={select} />
                </Stage>
              </section>
              <section className="lypo-side" ref={form}>
                <Properties
                  key={focus}
                  poster={poster}
                  plan={plan}
                  focus={focus}
                  select={select}
                  photo={photo}
                  change={(patch, key) => remember({ ...poster, ...patch }, key)}
                  alter={(b, updates, key) =>
                    remember(
                      {
                        ...poster,
                        blocks: poster.blocks.map((row) =>
                          row.id === b.id ? { ...row, ...updates } : row,
                        ),
                      },
                      key ? b.id + '-' + key : '',
                    )
                  }
                  move={move}
                  remove={(item) => open({ kind: 'remove', item })}
                  duplicate={duplicate}
                />
              </section>
            </div>
            <div className="lypo-mobile">
              <Tabs<Pane>
                label="海报视图"
                value={pane}
                onChange={show}
                options={[
                  ['list', '内容'],
                  ['preview', '预览' + (problems.length ? ' · ' + problems.length : '')],
                  ['edit', '编辑'],
                ]}
              />
              <Button icon={Settings2} label="纸张与版式" onClick={() => select('style')} />
            </div>
          </>
        )}
      </div>
      {busy && !panel && (
        <div className="lypo-busy" role="status">
          <LoaderCircle size={20} className="lyx-spin" />
          {task.progress}
        </div>
      )}
      {panel?.kind === 'paper' && (
        <PaperSource
          paper={source.paper}
          parts={parts}
          room={limits.blocks - poster.blocks.length}
          close={dismiss}
          take={append}
        />
      )}
      {panel?.kind === 'book' && <BookSource close={dismiss} take={append} />}
      {panel?.kind === 'shelf' && (
        <Shelf
          entries={entries}
          paperId={paperId}
          open={request}
          read={read}
          active={record?.id}
          close={dismiss}
          copy={() => save(true)}
          remove={(entry) => open({ kind: 'drop', entry })}
          busy={task.progress}
          error={task.error}
          editing={!welcome}
        />
      )}
      {panel?.kind === 'copy' && (
        <Dialog
          title="另存本机副本"
          onClose={dismiss}
          footer={
            <>
              <Button disabled={busy} onClick={dismiss}>
                取消
              </Button>
              <Button
                tone="primary"
                disabled={busy || !panel.alias.trim()}
                onClick={() => save(true, panel.alias)}
              >
                保存副本
              </Button>
            </>
          }
        >
          <div className="lydf-stack">
            <label className="lyx-field">
              本机副本名称
              <input
                aria-label="本机副本名称"
                value={panel.alias}
                maxLength={72}
                disabled={busy}
                onChange={(e) => popup({ kind: 'copy', alias: e.target.value })}
              />
            </label>
            <small>名称仅用于本机区分版本，不加到版面或导出文件中。保存后将在副本上继续编辑。</small>
            {extra}
          </div>
        </Dialog>
      )}
      {panel?.kind === 'export' && (
        <ExportDialog
          poster={poster}
          plan={plan}
          fit={(size) => {
            dismiss()
            remember({ ...poster, size })
            select('style', 'preview')
            notice('已采用试排字号。请核对远距离阅读效果。')
          }}
          close={dismiss}
          jump={(id) => {
            dismiss()
            select(id)
          }}
          done={(text) => {
            dismiss()
            notice(text)
          }}
        />
      )}
      {panel?.kind === 'remove' && (
        <Dialog
          title="移除区块"
          onClose={dismiss}
          footer={
            <>
              <Button onClick={dismiss}>取消</Button>
              <Button tone="danger" icon={Trash2} onClick={() => remove(panel.item)}>
                移除区块
              </Button>
            </>
          }
        >
          <p>从海报移除「{panel.item.heading || labels[panel.item.kind]}」？原文稿和本机图片不会删除。</p>
        </Dialog>
      )}
      {panel?.kind === 'drop' && (
        <Dialog
          title="删除本机海报"
          onClose={dismiss}
          footer={
            <>
              <Button disabled={busy} onClick={() => open({ kind: 'shelf' })}>
                取消
              </Button>
              <Button disabled={busy} tone="danger" icon={Trash2} onClick={() => drop(panel.entry)}>
                确认删除
              </Button>
            </>
          }
        >
          <p>
            删除「{panel.entry.alias || panel.entry.title}
            」的本机记录？此操作无法撤销。文稿和已导出的文件会保留。
          </p>
          {extra}
        </Dialog>
      )}
      {panel?.kind === 'confirm' && (
        <Dialog
          title="保留当前海报的修改吗？"
          onClose={dismiss}
          footer={
            <>
              <Button disabled={busy} onClick={dismiss}>
                取消
              </Button>
              <Button disabled={busy} tone="danger" onClick={() => proceed(panel.target)}>
                放弃修改
              </Button>
              <Button disabled={busy} tone="primary" onClick={() => proceed(panel.target, true)}>
                保存后继续
              </Button>
            </>
          }
        >
          <p>「{poster.title || '未命名海报'}」尚有修改未保存到本机。</p>
          {extra}
        </Dialog>
      )}
    </dialog>
  )
}
