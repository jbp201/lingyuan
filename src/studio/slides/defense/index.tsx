import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  Presentation,
  Save,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { Button, Dialog, Tabs, useStudio } from '../../shared'
import { errorText, type Paper, type SlideTheme } from '../../model'
import { useTask } from '../../reading/useTask'
import { paperParts } from './paper'
import { compose, InvalidCard } from './compose'
import {
  cardNumber,
  labels,
  moveCard,
  titleOf,
  type Project,
  type Card,
  type Plot,
  type SheetItem,
} from './model'
import { cardOf, ChangedRange, checkMaterials, paperStamp, quoteFor } from './sources'
import { previous, resumePlan, savePlan, discard, type Saved } from './draft'
import { PaperPicker, type Picked, type Purpose } from './PaperPicker'
import { BookPicker } from './BookPicker'
import { EditCard } from './EditCard'
import { Projection, Review, Settings } from './Projection'
import './defense.css'

interface Props {
  title: string
  paper: Paper
  id?: string
  theme: SlideTheme
  close: () => void
  back: () => void
}
type View = 'order' | 'editor' | 'preview'
type Exit = 'close' | 'back'
type Panel =
  | { kind: 'paper'; purpose: Purpose }
  | { kind: 'book'; replace: boolean }
  | { kind: 'remove' | 'settings' | 'review' | 'deleteDraft' }
  | { kind: 'exit'; target: Exit }
  | { kind: 'overwrite'; target?: Exit }

export default function Defense({ title, paper, id, theme, close, back }: Props) {
  const { scope, start } = useStudio()
  const task = useTask()
  const [input] = useState(() => ({ paper, title, id }))
  const parts = useMemo(() => paperParts(input.title, input.paper), [input])
  const [project, edit] = useState<Project>(() => ({
    title: parts.title.trim(),
    theme,
    coverAuthor: false,
    includeSources: true,
    includeNames: true,
    minutes: 8,
    cards: [],
  }))
  const [saved, keep] = useState<Saved>()
  const [loaded, adopt] = useState(false)
  const [origin, check] = useState('')
  const [loadedError, unavailable] = useState('')
  const [baseline, mark] = useState(project)
  const dirty = project !== baseline
  const [chosen, choose] = useState('')
  const [view, tab] = useState<View>('order')
  const [panel, display] = useState<Panel>()
  const [stale, markStale] = useState<number>()
  const [message, notice] = useState('')
  const [manual, go] = useState<number>()
  const [limit, more] = useState(48)
  const root = useRef<HTMLDialogElement>(null)
  const editArea = useRef<HTMLDivElement>(null)
  const { cards } = project
  const index = Math.max(
    0,
    cards.findIndex((card) => card.id === chosen),
  )
  const current = cards[index]
  const delayed = useDeferredValue(project)
  const pending = project !== delayed
  const preview = useMemo(() => {
    try {
      return { output: compose(input.paper, parts, delayed) }
    } catch (error) {
      return { error: errorText(error), index: error instanceof InvalidCard ? error.card : undefined }
    }
  }, [input, parts, delayed])
  const output = preview.output
  const page = manual ?? output?.groups[index]?.start ?? 0
  const generated = !!output && manual !== undefined && (manual === 0 || manual >= output.main)
  function navigate(next: number) {
    const section = output?.groups.find((group) => group.start <= next && next <= group.end)
    if (section && cards[section.card]) {
      choose(cards[section.card].id)
      more((n) => Math.max(n, section.card + 1))
    }
    go(next)
  }
  useLayoutEffect(() => {
    const item = root.current?.querySelector<HTMLElement>('.lydf-cards [aria-current="true"]')
    if (item?.offsetWidth) item.scrollIntoView({ block: 'nearest' })
  }, [chosen, index, view, limit])
  const open = (next?: Panel) => {
    task.fail('')
    markStale(undefined)
    display(next)
  }
  const dismiss = () => open()
  function focus(next: number, mode: View = 'editor') {
    const item = cards[next]
    if (!item) return
    choose(item.id)
    more((n) => Math.max(n, next + 1))
    go(undefined)
    tab(mode)
  }
  function update(next: Project) {
    edit(next)
    go(undefined)
    notice('')
    task.fail('')
  }
  function patch(change: Partial<Card>) {
    if (!current) return
    update({ ...project, cards: cards.map((card, i) => (i === index ? { ...card, ...change } : card)) })
  }
  function append(entries: Card[]) {
    if (!entries.length) return
    if (cards.length + entries.length > 300) {
      dismiss()
      task.fail('演示最多 300 页，请减少所选材料。已有编排保持不变。')
      return
    }
    update({ ...project, cards: [...cards, ...entries] })
    choose(entries[0].id)
    more((n) => Math.max(n, cards.length + 1))
    tab('editor')
    dismiss()
  }
  function replace(next: Card) {
    patch({ material: next.material, span: next.span, plot: next.plot })
    dismiss()
    notice('已更换本页材料。请核对原有标题、单位与讲稿。')
  }
  function accept(purpose: Purpose, items: Picked[]) {
    const first = items[0]
    if (!first) return
    const create = ({ item, span }: Picked): Card => ({
      ...cardOf(item),
      span: span && { start: span.start, end: span.end },
    })
    if (purpose === 'add') return append(items.map(create))
    if (purpose === 'replace') return replace(create(first))
    if (!current) return
    const quotes = items.map(({ item, span }) => quoteFor(item, span))
    if (purpose === 'crop') patch({ span: first.span && { start: first.span.start, end: first.span.end } })
    if (purpose === 'title' || purpose === 'aside')
      patch({ statement: { ...quotes[0], placement: purpose } })
    if (purpose === 'notes') patch({ remarks: [...current.remarks, ...quotes] })
    dismiss()
  }
  function addBook(material: SheetItem, plot: Plot, swap: boolean) {
    const entry = { ...cardOf(material), plot }
    if (swap) replace(entry)
    else append([entry])
  }
  function copy() {
    if (!current || cards.length >= 300) return
    const duplicate = { ...current, id: crypto.randomUUID() }
    const next = [...cards]
    next.splice(index + 1, 0, duplicate)
    update({ ...project, cards: next })
    choose(duplicate.id)
    more((n) => Math.max(n, index + 2))
  }
  function remove() {
    const next = cards.filter((_, i) => i !== index)
    update({ ...project, cards: next })
    choose(next[Math.min(index, next.length - 1)]?.id ?? '')
    if (!next.length) tab('order')
    dismiss()
  }

  useEffect(() => {
    let live = true
    void paperStamp(input.paper)
      .then((value) => {
        if (live) check(value)
      })
      .catch(() => {
        if (live) task.fail('未能比对本机原稿，请重新打开。')
      })
    if (input.id)
      void previous(scope, input.id)
        .then((value) => {
          if (live) keep(value)
        })
        .catch(() => {
          if (live) unavailable('本机旧草稿暂不可读，已暂停草稿写入，仍可生成演示。')
        })
    return () => {
      live = false
    }
  }, [scope, input])
  const done = useCallback((target: Exit) => (target === 'close' ? close() : back()), [close, back])
  function leave(target: Exit) {
    if (task.busy) return task.stop()
    if (dirty) return open({ kind: 'exit', target })
    done(target)
  }
  function save(target?: Exit, confirmed = false) {
    if (!input.id || !origin || loadedError) return
    if (saved && !loaded && !confirmed) return open({ kind: 'overwrite', target })
    const doc = input.id
    void task.run('保存本机编排', async (signal) => {
      const next = await savePlan(scope, doc, project, origin, saved?.token, signal)
      if (signal.aborted) return
      keep(next)
      adopt(true)
      mark(project)
      dismiss()
      if (target) done(target)
      else notice('已保存当前文稿的本机编排草稿。')
    })
  }
  function resume() {
    if (!saved || !origin || dirty) return
    void task.run('读取编排草稿', async (signal, step) => {
      const result = await resumePlan(scope, saved, parts, origin, signal, step)
      if (signal.aborted) return
      update(result.project)
      mark(result.project)
      adopt(true)
      choose(result.project.cards[0]?.id ?? '')
      more(48)
      tab('order')
      notice(
        result.stale
          ? `已恢复编排和个人讲稿。${result.stale} 张的材料需重选。`
          : result.changed
            ? '原稿有变化。已重新定位一致的材料，请核对题录和章节。'
            : '已恢复本机编排。',
      )
    })
  }
  function erase() {
    if (!saved || !input.id) return
    const doc = input.id
    void task.run('删除编排草稿', async (signal) => {
      await discard(scope, doc, saved.token, signal)
      if (signal.aborted) return
      keep(undefined)
      adopt(false)
      dismiss()
      notice('已删除本机编排草稿，文稿和已生成的演示保留。')
    })
  }
  async function verify(signal: AbortSignal, step: (s: string) => void) {
    markStale(undefined)
    try {
      await checkMaterials(scope, input.id, input.title, origin, project, signal, step)
    } catch (e) {
      if (!signal.aborted && e instanceof ChangedRange && e.card >= 0) markStale(e.card)
      throw e
    }
  }
  function generate() {
    if (!output || pending || !origin || !cards.length || output.issues.some((i) => i.blocking)) return
    void task.run('核对原稿', async (signal, step) => {
      await verify(signal, step)
      signal.throwIfAborted()
      close()
      start(project.title.trim() + ' · 答辩演示', output.deck)
    })
  }

  const backNow = useRef(() => leave('close'))
  const leaveRoom = useRef(close)
  leaveRoom.current = close
  backNow.current = () => leave('close')
  useLayoutEffect(() => {
    const dialog = root.current!
    dialog.showModal()
    const exit = (e: Event) => {
      if (e.defaultPrevented || Array.from(document.querySelectorAll('dialog[open]')).at(-1) !== dialog)
        return
      e.preventDefault()
      backNow.current()
    }
    window.addEventListener('lingyuan:back', exit)
    const leaveScope = () => leaveRoom.current()
    window.addEventListener('lingyuan:scope-leave', leaveScope)
    window.addEventListener('lingyuan:sign-out', leaveScope)
    return () => {
      window.removeEventListener('lingyuan:back', exit)
      window.removeEventListener('lingyuan:scope-leave', leaveScope)
      window.removeEventListener('lingyuan:sign-out', leaveScope)
      dialog.close()
    }
  }, [])
  useLayoutEffect(() => {
    editArea.current?.scrollTo(0, 0)
  }, [chosen, generated])
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => notice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [message])
  const isSaving = !!input.id && !!origin && !loadedError
  const canReview = !!output && !!origin && !!cards.length && !pending
  const paperPicker = (purpose: Purpose) => open({ kind: 'paper', purpose })
  const bookPicker = (replace = false) => open({ kind: 'book', replace })
  const moving = (by: -1 | 1) => {
    more((n) => Math.max(n, index + by + 1))
    update({ ...project, cards: moveCard(cards, index, index + by) })
  }
  const tools = current && (
    <div className="lydf-tools">
      <Button label="上移本页" icon={ArrowUp} disabled={index === 0} onClick={() => moving(-1)} />
      <Button
        label="下移本页"
        icon={ArrowDown}
        disabled={index === cards.length - 1}
        onClick={() => moving(1)}
      />
      <Button label="复制本页" icon={Copy} disabled={cards.length >= 300} onClick={copy} />
      <Button label="移除本页" icon={Trash2} onClick={() => open({ kind: 'remove' })} />
    </div>
  )
  const working = task.busy && (
    <div className="lydf-busy" role="status">
      <LoaderCircle size={16} className="lyx-spin" />
      <span>{task.progress}</span>
      <Button onClick={task.stop}>停止</Button>
    </div>
  )
  const actions = (
    <div className="lydf-add">
      <Button tone="soft" icon={FileText} onClick={() => paperPicker('add')}>
        论文材料
      </Button>
      <Button tone="outline" icon={FileSpreadsheet} onClick={() => bookPicker()}>
        工作簿数据
      </Button>
    </div>
  )

  return (
    <dialog
      ref={root}
      className="lydf-room"
      aria-label="答辩证据页"
      onCancel={(e) => {
        if (e.target !== e.currentTarget || e.defaultPrevented) return
        e.preventDefault()
        leave('close')
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          if (!task.busy && !panel && isSaving && dirty) save()
        }
      }}
    >
      {!panel && working}
      <div className="lydf-shell" inert={task.busy}>
        <header className="lydf-top">
          <Button label="返回快速生成" icon={ArrowLeft} onClick={() => leave('back')} />
          <div className="lydf-name">
            <strong>答辩证据页</strong>
            <small>
              {dirty ? '未保存' : loaded ? '草稿已保存' : '本机编排'} · {cards.length} 条材料
            </small>
          </div>
          <Button label="保存编排草稿" icon={Save} onClick={() => save()} disabled={!isSaving || !dirty} />
          <Button label="封面与交付设置" icon={Settings2} onClick={() => open({ kind: 'settings' })} />
          <Button
            label="核对与生成"
            icon={Presentation}
            tone="primary"
            disabled={!canReview}
            onClick={() => open({ kind: 'review' })}
          >
            核对{output && !!cards.length ? ' ' + output.deck.slides.length + ' 页' : ''}
          </Button>
          <Button icon={X} label="关闭答辩编排" onClick={() => leave('close')} />
        </header>
        {(task.error || loadedError || message) && !panel && (
          <div className="lydf-message" role={task.error || loadedError ? 'alert' : 'status'}>
            <span>{task.error || loadedError || message}</span>
            {!loadedError && (
              <Button
                icon={X}
                label="关闭提示"
                onClick={() => {
                  notice('')
                  task.fail('')
                }}
              />
            )}
          </div>
        )}
        {saved && !loaded && !dirty && (
          <div className="lydf-message">
            <span>
              本机草稿 · {saved.plan.cards.length} 条 · {new Date(saved.updated).toLocaleDateString()}
            </span>
            <Button disabled={!origin} tone="soft" onClick={resume}>
              继续编排
            </Button>
            <Button icon={Trash2} label="删除本机草稿" onClick={() => open({ kind: 'deleteDraft' })} />
          </div>
        )}
        {!current ? (
          <div className="lydf-intro">
            <div className="lydf-illustration" aria-hidden>
              <div>
                <FileText size={22} />
                <i />
                <i />
                <i />
              </div>
              <div>
                <b />
                <b />
                <b />
                <b />
              </div>
            </div>
            <h2>一张答辩页，一处可核对的材料</h2>
            <p>从论文选择段落、插图、公式或表格。也可以把工作簿中的数据和论文原句放在同一页。</p>
            {actions}
            <small>与快速生成分开选材。先加入材料，再选原文作标题或填写自己的判断。</small>
            {!!input.id && (
              <small>可主动将编排位置、设置和讲稿加密保存为本机草稿。不会自动调用模型。</small>
            )}
          </div>
        ) : (
          <>
            <nav className="lydf-view">
              <Tabs<View>
                value={view}
                onChange={tab}
                label="查看方式"
                options={[
                  ['order', '编排'],
                  ['editor', '编辑本页'],
                  ['preview', '预览'],
                ]}
              />
            </nav>
            <div className="lydf-layout" data-view={view}>
              <aside className="lydf-rail">
                {actions}
                <div className="lydf-bar">
                  <strong>顺序 · {cards.length}</strong>
                  {tools}
                </div>
                <div className="lydf-cards">
                  {cards.slice(0, limit).map((entry, i) => (
                    <button
                      type="button"
                      key={entry.id}
                      aria-label={`编辑 ${cardNumber(i)}`}
                      aria-current={entry === current ? 'true' : undefined}
                      onClick={() => focus(i)}
                    >
                      <b>{cardNumber(i)}</b>
                      <span>
                        <small>
                          {labels[entry.material.kind]}
                          {entry.plot && entry.plot.layout !== 'table' ? ' · 图表' : ''}
                          {entry.material.problem ||
                          entry.statement?.item.problem ||
                          entry.remarks.some((r) => r.item.problem)
                            ? ' · 待重选'
                            : ''}
                        </small>
                        <strong>
                          {entry.material.source === 'workbook' &&
                          !project.includeNames &&
                          !entry.title.trim() &&
                          entry.statement?.placement !== 'title'
                            ? '数据对照'
                            : titleOf(entry) || '待选择原句'}
                        </strong>
                      </span>
                    </button>
                  ))}
                  {cards.length > limit && <Button onClick={() => more(limit + 48)}>显示更多</Button>}
                </div>
              </aside>
              <div className="lydf-center" aria-busy={pending}>
                {output ? (
                  <>
                    <Projection output={output} page={page} go={navigate} />
                    <div className="lydf-preview-tail">
                      <small>
                        目标 {project.minutes} 分钟 · 正文含封面 {output.main} 页 · 备查{' '}
                        {output.deck.slides.length - output.main} 页
                      </small>
                      {output.issues.length > 0 && (
                        <Button onClick={() => open({ kind: 'review' })}>
                          查看 {output.issues.length} 项提示
                        </Button>
                      )}
                    </div>
                    {generated && (
                      <Button tone="soft" onClick={() => go(undefined)}>
                        回到当前材料
                      </Button>
                    )}
                  </>
                ) : (
                  <div className="lydf-failed" role="alert">
                    <p>{preview.error}</p>
                    {preview.index !== undefined && (
                      <Button tone="outline" onClick={() => focus(preview.index!)}>
                        核对这条材料
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <div className="lydf-side" ref={editArea}>
                {generated ? (
                  <div className="lydf-stack">
                    <strong>{manual === 0 ? '封面' : '答辩备查'}</strong>
                    <p>
                      {manual === 0
                        ? '封面取自当前设置，可单独修改题名与署名。'
                        : '本页随材料自动生成。调整相应材料后，索引与参考页会重新编排。'}
                    </p>
                    <Button tone="soft" onClick={() => open({ kind: 'settings' })}>
                      调整交付设置
                    </Button>
                    <Button onClick={() => go(undefined)}>编辑当前材料</Button>
                  </div>
                ) : (
                  <>
                    <div className="lydf-bar lydf-edit-top">
                      <b>
                        {cardNumber(index)} / {cards.length}
                      </b>
                      {tools}
                    </div>
                    <EditCard
                      key={current.id}
                      card={current}
                      names={project.includeNames}
                      patch={patch}
                      pick={paperPicker}
                      book={() => bookPicker(true)}
                    />
                  </>
                )}
              </div>
            </div>
            {!output && (
              <button
                className="lydf-mobile-error"
                type="button"
                onClick={() => preview.index !== undefined && focus(preview.index)}
              >
                {preview.error}
              </button>
            )}
          </>
        )}
      </div>
      {panel?.kind === 'paper' && (
        <PaperPicker
          room={Math.max(0, 299 - cards.length)}
          parts={parts}
          purpose={panel.purpose}
          close={dismiss}
          initial={
            panel.purpose === 'crop' && current?.material.source === 'paper'
              ? quoteFor(current.material, current.span)
              : undefined
          }
          take={(items) => accept(panel.purpose, items)}
        />
      )}
      {panel?.kind === 'book' && (
        <BookPicker
          replace={panel.replace}
          prior={panel.replace ? current?.plot : undefined}
          initial={panel.replace && current?.material.source === 'workbook' ? current.material : undefined}
          close={dismiss}
          take={(value, plot) => addBook(value, plot, panel.replace)}
        />
      )}
      {panel?.kind === 'settings' && (
        <Settings
          project={project}
          paper={input.paper}
          close={dismiss}
          change={(value) => {
            update(value)
            dismiss()
          }}
        />
      )}
      {panel?.kind === 'review' && output && (
        <Review
          project={project}
          output={output}
          task={task}
          close={dismiss}
          generate={generate}
          verify={verify}
          repair={
            stale === undefined
              ? undefined
              : {
                  label: '重选 ' + cardNumber(stale),
                  run: () => {
                    focus(stale)
                    bookPicker(true)
                  },
                }
          }
          fix={(at) => {
            dismiss()
            focus(at)
          }}
        />
      )}
      {panel &&
        (panel.kind === 'remove' ||
          panel.kind === 'deleteDraft' ||
          panel.kind === 'exit' ||
          panel.kind === 'overwrite') && (
          <Dialog
            title={
              panel.kind === 'remove'
                ? '移除当前材料'
                : panel.kind === 'deleteDraft'
                  ? '删除本机草稿'
                  : panel.kind === 'overwrite'
                    ? '已有一份本机草稿'
                    : '编排尚未保存'
            }
            onClose={() => (task.busy ? task.stop() : dismiss())}
            footer={
              task.busy ? (
                working
              ) : (
                <>
                  <Button onClick={dismiss}>取消</Button>
                  {panel.kind === 'remove' && (
                    <Button tone="danger" onClick={remove}>
                      确认移除
                    </Button>
                  )}
                  {panel.kind === 'deleteDraft' && (
                    <Button tone="danger" onClick={erase}>
                      确认删除
                    </Button>
                  )}
                  {panel.kind === 'exit' && (
                    <>
                      <Button tone="danger" onClick={() => done(panel.target)}>
                        放弃本次修改
                      </Button>
                      {isSaving && (
                        <Button tone="primary" onClick={() => save(panel.target)}>
                          保存并返回
                        </Button>
                      )}
                    </>
                  )}
                  {panel.kind === 'overwrite' && (
                    <Button tone="danger" onClick={() => save(panel.target, true)}>
                      确认覆盖草稿
                    </Button>
                  )}
                </>
              )
            }
          >
            <p>
              {panel.kind === 'remove'
                ? '本页标题、材料关联和讲稿会一起移除。原稿和工作簿保留。'
                : panel.kind === 'deleteDraft'
                  ? '本机草稿将被删除，原稿和已生成的演示保留。'
                  : panel.kind === 'overwrite'
                    ? '覆盖后无法再恢复上次编排。原稿和已生成的演示不受影响。'
                    : '离开将丢失尚未保存的编排。每份文稿可保存一份本机草稿，保留所选位置、标题、设置和讲稿。'}
            </p>
            {task.error && (
              <p className="lyx-error" role="alert">
                {task.error}
              </p>
            )}
          </Dialog>
        )}
    </dialog>
  )
}
