import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Image as ImageIcon, LockKeyhole, ShieldCheck } from 'lucide-react'
import { scope, useStoreStatus } from '../core/app'
import { Confirm, Modal } from '../ui/primitives'
import { useMedia } from '../ui/media'
import { ChooseMessages, Extract, draftOf, type Draft } from './Extract'
import { Settings } from './Settings'
import { Proof } from './Proof'
import { ExportCheck } from './ExportCheck'
import { usePicture } from './usePicture'
import {
  initialStyle,
  maxCharacters,
  maxEditable,
  maxItems,
  type Cover,
  type Item,
  type Style,
} from './model'
import './pictures.css'

type Props = { items: Item[]; initial: string; close: () => void }
type Tab = 'text' | 'style'
type Dialog = 'choose' | 'review' | 'leave' | 'text' | 'style'

export default function SharePictures(props: Props) {
  const [items] = useState(props.items)
  const first = items.find((item) => item.id === props.initial)
  if (!first)
    return (
      <Modal title="做成分享图" close={props.close}>
        当前没有可选正文。
      </Modal>
    )
  return <Editor items={items} first={first} close={props.close} />
}

function Editor({ items, first, close }: { items: Item[]; first: Item; close: () => void }) {
  const [owner] = useState(scope)
  const exit = useRef(close)
  exit.current = close
  const small = useMedia('(max-width:800px)')
  const [ids, setIds] = useState(() => new Set([first.id]))
  const [drafts, store] = useState(() => new Map([[first.id, draftOf(first)]]))
  const [active, select] = useState(first.id)
  const [style, updateStyle] = useState(initialStyle)
  const [tab, open] = useState<Tab>('text')
  const [show, see] = useState(false)
  const [page, turn] = useState(0)
  const [covers, paint] = useState<Cover[]>([])
  const [draw, brush] = useState(false)
  const [dialog, setDialog] = useState<Dialog>()
  const [issue, report] = useState('')
  const [saved, markSaved] = useState(false)
  const selected = useMemo(() => items.filter((item) => ids.has(item.id)), [items, ids])
  const rows = useMemo(
    () =>
      selected.map((item) => {
        const current = drafts.get(item.id)!
        return {
          role: item.role,
          text: current.text,
          partial: item.partial || current.clipped,
          edited: current.initial !== current.text,
        }
      }),
    [drafts, selected],
  )
  const visible = !small || show
  const locked = !!covers.length
  const proof = usePicture(rows, style, visible, page, covers)
  const questions = selected.filter((s) => s.role === 'user').length
  const length = rows.reduce((sum, r) => sum + r.text.length, 0)
  const previous = items[items.findIndex((s) => s.id === first.id) - 1]
  const question =
    previous?.role === 'user' && !ids.has(previous.id) && ids.has(first.id) ? previous : undefined
  const input = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const leave = () => exit.current()
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    const off = useStoreStatus.subscribe((s) => {
      if (s.scope !== owner || !s.ready) leave()
    })
    return () => {
      off()
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }, [owner])
  function reset() {
    markSaved(false)
    turn(0)
    report('')
    brush(false)
  }
  function dismiss() {
    setDialog(undefined)
  }
  function leave() {
    if (draw) {
      brush(false)
      return
    }
    if (!saved && (locked || style.title.trim() || style.words.trim() || rows.some((r) => r.edited)))
      setDialog('leave')
    else close()
  }
  function jump(next: Tab, unlock = false) {
    if (locked && !unlock) {
      setDialog(next)
      return
    }
    dismiss()
    if (unlock) {
      paint([])
      markSaved(false)
    }
    brush(false)
    open(next)
    see(false)
    input.current?.scrollTo({ top: 0 })
  }
  function choose(next: Set<string>) {
    if (locked || !next.size || next.size > maxItems) return
    dismiss()
    const entries = items.filter((item) => next.has(item.id))
    const total = entries.reduce(
      (n, item) => n + (drafts.get(item.id)?.text.length ?? Math.min(item.text.length, maxEditable)),
      0,
    )
    if (total > maxEditable) {
      report('所选消息太长，请减少条目，或先把长消息编辑成短摘录。')
      return
    }
    const map = new Map(drafts)
    for (const item of entries) if (!map.has(item.id)) map.set(item.id, draftOf(item))
    for (const [id, draft] of map) if (!next.has(id) && draft.text === draft.initial) map.delete(id)
    store(map)
    setIds(next)
    if (!next.has(active)) select(entries[0].id)
    reset()
  }
  function change(value: Draft) {
    if (locked) return
    store(new Map(drafts).set(active, value))
    reset()
  }
  function patch(value: Partial<Style>) {
    if (locked) return
    updateStyle({ ...style, ...value })
    reset()
  }
  function setCovers(next: Cover[]) {
    paint(next)
    markSaved(false)
  }
  const editing = !small || !show
  const status = proof.gallery?.stats
  const dirty = issue || (length > maxCharacters ? '摘录超过 6 万字符，请选取部分文字。' : '')
  const current = drafts.get(active)!
  return createPortal(
    <div className="lypic-shell">
      <Modal
        title="做成分享图"
        wide
        extra="lypic-modal lypic-main"
        close={leave}
        foot={
          <>
            <div className="lypic-summary-line" role="status">
              {dirty ? (
                <span className="lypic-warn">{dirty}</span>
              ) : visible && status ? (
                <>
                  <span>
                    {proof.gallery?.layout.pages.length} 张 · {status.masks} 处文字遮盖
                    {locked ? ' · ' + covers.length + ' 个画框' : ''}
                  </span>
                  <small>{status.images ? '图片已省略。' : ''}仅本机生成，原消息不变。</small>
                </>
              ) : (
                <>
                  <span>
                    已选 {rows.length} 条 · {length.toLocaleString('zh-CN')} 字符
                  </span>
                  <small>不附账号信息、思考和附件</small>
                </>
              )}
            </div>
            {visible ? (
              <button
                className="btn primary"
                disabled={!proof.image || draw}
                onClick={() => setDialog('review')}
              >
                <ShieldCheck size={16} />
                核对并导出
              </button>
            ) : (
              <button className="btn primary" onClick={() => see(true)}>
                <ImageIcon size={16} />
                查看成图
                <ArrowRight size={14} />
              </button>
            )}
          </>
        }
      >
        <div className="lypic-work" data-preview={small && show}>
          <nav className="lypic-tabs" aria-label="图片制作步骤">
            <button aria-pressed={tab === 'text' && editing} onClick={() => jump('text')}>
              摘录
            </button>
            <button aria-pressed={tab === 'style' && editing} onClick={() => jump('style')}>
              版式与隐私
            </button>
            {small && (
              <button aria-pressed={show} onClick={() => see(true)}>
                成图
              </button>
            )}
          </nav>
          {editing && (
            <div className="lypic-edit" ref={input}>
              {locked && (
                <div className="lypic-locked">
                  <LockKeyhole size={17} />
                  <p>已按现有版式画框。清除画框后才可调整文字和排版。</p>
                  <button className="text-btn" onClick={() => setDialog(tab)}>
                    清除画框并编辑
                  </button>
                </div>
              )}
              <fieldset disabled={locked}>
                {tab === 'text' ? (
                  <Extract
                    key={active}
                    items={selected}
                    active={active}
                    draft={current}
                    select={select}
                    style={style}
                    patch={patch}
                    update={change}
                    choose={() => setDialog('choose')}
                    addQuestion={
                      question && ids.size < maxItems
                        ? () => choose(new Set([...ids, question.id]))
                        : undefined
                    }
                    remove={() => choose(new Set([...ids].filter((id) => id !== active)))}
                  />
                ) : (
                  <Settings style={style} patch={patch} />
                )}
              </fieldset>
            </div>
          )}
          {visible && (
            <Proof
              proof={proof}
              change={turn}
              draw={draw}
              setDraw={brush}
              covers={covers}
              setCovers={setCovers}
              edit={() => jump('text')}
            />
          )}
        </div>
      </Modal>
      {dialog === 'choose' && (
        <ChooseMessages items={items} initial={first.id} selected={ids} apply={choose} close={dismiss} />
      )}
      {dialog === 'review' && proof.image && (
        <ExportCheck
          owner={owner}
          image={proof.image}
          links={style.links}
          questions={questions}
          close={dismiss}
          exported={() => markSaved(true)}
        />
      )}
      {(dialog === 'style' || dialog === 'text') && (
        <Confirm
          title="清除全部手动画框？"
          action="清除并编辑"
          close={dismiss}
          confirm={() => jump(dialog, true)}
        >
          修改摘录或纸张后，文字位置可能变化。将清除 {covers.length}{' '}
          个手动画框，请重新核对后再分享。文字遮盖保留。
        </Confirm>
      )}
      {dialog === 'leave' && (
        <Confirm title="关闭图片制作？" action="关闭" close={dismiss} confirm={close}>
          本次临时编辑和画框不会写回原对话。未保存的成图将被清除。
        </Confirm>
      )}
    </div>,
    document.body,
  )
}
