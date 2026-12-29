import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { scope, show, useUI, toast, safeError, ui } from '../core/app'
import { Modal, Confirm, Field, Loading, Spinner, errorCaption } from '../ui/primitives'
import Library from './Shelf'
import DeckView from './DeckView'
import Editor, { emptyDraft } from './Editor'
import { books, loadBook, writeBook } from './library'
import { cardFace, newDeck, preferences, queue, shortText, updateCards } from './core'
import { demo, demoTitle } from './examples'
import Session, { Prepare } from './Session'
import type {
  Card,
  ActiveRound,
  CardDraft,
  CardFace,
  Deck,
  Drill,
  Index,
  StudyClip,
  StudyImportProps,
  StudyExportProps,
} from './types'
import './study.css'
import './practice.css'
const Maker = lazy(() => import('./Maker'))
const features = import.meta.glob('./io/{Import,Export}.tsx')
const inbound = features['./io/Import.tsx']
const outbound = features['./io/Export.tsx']
const Inbound = inbound
  ? lazy(inbound as () => Promise<{ default: ComponentType<StudyImportProps> }>)
  : undefined
const Outbound = outbound
  ? lazy(outbound as () => Promise<{ default: ComponentType<StudyExportProps> }>)
  : undefined
type Dialog = 'new' | 'rename' | 'drop' | 'edit' | 'maker' | 'target' | 'prepare' | 'in' | 'out'
export default function StudyRoom() {
  const [owner] = useState(scope)
  const request = useUI((s) => s.studyRequest)
  const [items, load] = useState<Index[]>()
  const [deck, select] = useState<Deck>()
  const current = useRef<Deck | undefined>(undefined)
  const [now, refresh] = useState(Date.now)
  const [dialog, open] = useState<Dialog>()
  const [editing, edit] = useState<Card>()
  const [material, clips] = useState<StudyClip[]>()
  const [file, source] = useState<File>()
  const [options, config] = useState(preferences)
  const [round, start] = useState<ActiveRound & { key: number }>()
  const [sending, exporting] = useState<CardFace[]>([])
  const [title, name] = useState('')
  const [target, choose] = useState('')
  const [issue, fail] = useState('')
  const [busy, wait] = useState(false)
  const pending = useRef(false)
  const consumed = useRef('')
  const serial = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)
  const screen = (next?: Deck) => {
    select(next)
    current.current = next
    refresh(Date.now())
  }
  const close = () => {
    open(undefined)
    edit(undefined)
    source(undefined)
    clips(undefined)
  }
  const reset = () => {
    close()
    start(undefined)
    screen()
    fail('')
    config(preferences)
  }
  useEffect(() => {
    let live = true
    void books(owner)
      .then((rows) => {
        if (live) load(rows)
      })
      .catch((e) => {
        if (live) fail(safeError(e))
      })
    const timer = window.setInterval(() => refresh(Date.now()), 30000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [owner])
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [deck?.id, !!round])
  const guard = async (fn: () => Promise<void>) => {
    if (pending.current) throw Error('有一项保存还没完成。')
    pending.current = true
    wait(true)
    fail('')
    try {
      await fn()
    } finally {
      pending.current = false
      wait(false)
    }
  }
  const get = async (id: string) => {
    const next = await loadBook(owner, id)
    screen(next)
    config(preferences)
  }
  const visit = (id: string) => void guard(() => get(id)).catch((e) => fail(safeError(e)))
  const save = async (next: Deck, creating = false, drop = false) =>
    guard(async () => {
      const result = await writeBook(owner, creating ? undefined : current.current, next, drop)
      if (scope() !== owner) return
      load(result.list)
      screen(drop ? undefined : result.value)
      if (creating || drop) config(preferences)
    })
  const addDemo = () => {
    const found = items?.find((v) => v.title === demoTitle)
    if (found) return visit(found.id)
    void save(newDeck(demoTitle, demo()), true).catch((e) => fail(safeError(e)))
  }
  const addCards = async (cards: CardDraft[]) => {
    const base = current.current
    if (base) await save(updateCards(base, cards))
    else await save(newDeck(title, cards), true)
  }
  const editCard = (c?: Card) => {
    edit(c)
    open('edit')
  }
  const submit = async (card: CardDraft) => {
    if (editing && current.current) await save(updateCards(current.current, [card], editing.id))
    else await addCards([card])
  }
  const create = async () => {
    if (dialog === 'target') {
      if (target) await guard(() => get(target))
      else screen()
      open('maker')
    } else if (dialog === 'rename' && deck) {
      await save({ ...deck, title })
      close()
    } else {
      await save(newDeck(title), true)
      close()
    }
  }
  const begin = (drill: Drill, tag: string, setup = false) => {
    if (!deck) return
    const next = { ...options, drill, tag }
    config(next)
    const ids = queue(deck.cards, next, Date.now()).map((c) => c.id)
    if (!ids.length || setup) return open('prepare')
    start({ ids, config: next, key: ++serial.current })
  }
  const take = (incoming?: File) => {
    source(incoming)
    open('in')
  }
  const from = (input?: StudyClip[]) => {
    clips(input)
    choose(current.current?.id || '')
    name(
      input?.length
        ? shortText(input[0].source?.replace(/ · (?:段 \d+|[\d:]+)$/, '') || '新的复习材料', 80)
        : '新学习卡组',
    )
    open('target')
  }
  useEffect(() => {
    if (!request || !items || busy || consumed.current === request.id) return
    consumed.current = request.id
    show({ studyRequest: undefined })
    close()
    start(undefined)
    if (request.deck) visit(request.deck)
    else if (request.clips) from(request.clips)
    else if (request.file && Inbound) take(request.file)
  }, [request, !!items, busy])
  useEffect(() => {
    if (dialog || round || !deck) return
    const back = (e: Event) => {
      if (ui().search || ui().activeDialog || ui().sidebar || document.querySelector('dialog[open]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!pending.current) reset()
    }
    window.addEventListener('lingyuan:back', back, { capture: true })
    return () => window.removeEventListener('lingyuan:back', back, { capture: true })
  })
  const give = (values: Card[]) => {
    exporting(values.map(cardFace))
    open('out')
  }
  return (
    <div className="ly-study" data-ly-page="study">
      {!items ? (
        issue ? (
          <p className="alert-panel">{issue}</p>
        ) : (
          <Loading />
        )
      ) : round && deck ? (
        <Session
          key={round.key}
          deck={deck}
          round={round}
          save={save}
          close={() => {
            start(undefined)
            refresh(Date.now())
          }}
          practice={(ids) => start({ config: round.config, ids, key: ++serial.current })}
        />
      ) : (
        <div className="lys-scroll" ref={scroller}>
          {!dialog && errorCaption(issue)}
          {deck ? (
            <DeckView
              key={deck.id}
              deck={deck}
              now={now}
              save={save}
              back={reset}
              add={editCard}
              begin={begin}
              resume={() => {
                if (deck.resume) {
                  config(deck.resume.config)
                  start({ ...deck.resume, key: ++serial.current })
                }
              }}
              take={Inbound ? () => take() : undefined}
              give={Outbound ? give : undefined}
              rename={() => {
                name(deck.title)
                open('rename')
              }}
              drop={() => open('drop')}
              make={() => {
                clips(undefined)
                open('maker')
              }}
            />
          ) : (
            <Library
              books={items}
              now={now}
              select={visit}
              add={() => {
                name('')
                open('new')
              }}
              demo={addDemo}
              take={Inbound ? () => take() : undefined}
              from={() => from()}
            />
          )}
        </div>
      )}
      {busy && !round && (
        <div className="lys-working" role="status">
          <Spinner />
          正在处理
        </div>
      )}
      {(dialog === 'new' || dialog === 'rename' || dialog === 'target') && (
        <Modal
          small
          extra="ly-learn-modal"
          title={dialog === 'target' ? '选择卡组' : dialog === 'new' ? '新建卡组' : '重命名卡组'}
          close={() => {
            if (!busy) close()
          }}
          hint={
            dialog === 'target' ? '从材料选取原句。核对后才会保存卡片。' : '卡组和复习进度加密保存在本机。'
          }
          foot={
            <>
              <button className="btn" onClick={close} disabled={busy}>
                取消
              </button>
              <button
                className="btn primary"
                disabled={busy || (!(dialog === 'target' && target) && !title.trim())}
                onClick={() => void create().catch((e) => fail(safeError(e)))}
              >
                {dialog === 'target' ? (
                  <>
                    下一步
                    <ArrowRight size={15} />
                  </>
                ) : (
                  <>
                    <Check size={15} />
                    {dialog === 'new' ? '创建卡组' : '确认标题'}
                  </>
                )}
              </button>
            </>
          }
        >
          <div className="form-stack">
            {dialog === 'target' && !!items?.length && (
              <Field label="加入卡组">
                <select aria-label="选择目标卡组" value={target} onChange={(e) => choose(e.target.value)}>
                  <option value="">新建卡组</option>
                  {items.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} · {b.ids.length} 张
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!(dialog === 'target' && target) && (
              <Field label="卡组名称">
                <input
                  autoFocus
                  value={title}
                  aria-label="卡组名称"
                  onChange={(e) => name(e.target.value)}
                  maxLength={80}
                  placeholder="例如，开题答辩 · 统计方法"
                />
              </Field>
            )}
            {errorCaption(issue)}
          </div>
        </Modal>
      )}
      {dialog === 'edit' && (
        <Editor initial={editing || emptyDraft()} creating={!editing} close={close} save={submit} />
      )}
      {dialog === 'maker' && (
        <Suspense fallback={<Loading />}>
          <Maker existing={deck?.cards || []} clips={material} accept={addCards} close={close} />
        </Suspense>
      )}
      {dialog === 'prepare' && deck && (
        <Prepare
          deck={deck}
          initial={options}
          close={close}
          start={(next) => {
            close()
            config(next.config)
            start({ ...next, key: ++serial.current })
          }}
        />
      )}
      {dialog === 'drop' && deck && (
        <Confirm
          danger
          title="删除整个卡组？"
          action="删除卡组"
          close={close}
          confirm={() => save(deck, false, true)}
        >
          将移除「{deck.title}」中的 {deck.cards.length}{' '}
          张卡片、关联原句以及本组练习记录。本机原始笔记和已导出的文件会保留。
        </Confirm>
      )}
      {dialog === 'in' && Inbound && (
        <Suspense fallback={<Loading />}>
          <Inbound
            file={file}
            existing={deck?.cards.map(cardFace) || []}
            close={close}
            choose={async (t, rows) => {
              await save(newDeck(t, rows), true)
              toast('已导入 ' + rows.length + ' 张学习卡片。')
            }}
          />
        </Suspense>
      )}
      {dialog === 'out' && deck && Outbound && (
        <Suspense fallback={<Loading />}>
          <Outbound title={deck.title} rows={sending} close={close} />
        </Suspense>
      )}
    </div>
  )
}
