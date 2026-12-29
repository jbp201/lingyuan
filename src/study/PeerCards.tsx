import { useEffect, useRef, useState } from 'react'
import { ArrowRight, GraduationCap, RefreshCw, Send } from 'lucide-react'
import { go, id, scope, toast, warn, safeError } from '../core/app'
import { respond, receivedDeck, rememberDeck, requestWork, useHub } from '../sync/coordinator'
import { peerKey, redactShare, type HandOff, type DispatchRecord } from '../sync/wire'
import { terminal } from '../sync/dispatch'
import type { Thread, SharedResult } from '../core/types'
import { Modal, Field, IconButton, Spinner, errorCaption } from '../ui/primitives'
import { books, loadBook, writeBook } from './library'
import { newDeck, shortText } from './core'
import { onlyWords } from './handoff'
import type { CardFace, Deck } from './types'
import './peer.css'

type Content = { title: string; cards: CardFace[] }
type Selected = {
  rows: CardFace[]
  outbound: boolean
  selected: Set<number>
  disabled: boolean
  set: (choice: Set<number>) => void
}
function Choose({ rows, outbound, selected, disabled, set }: Selected) {
  const [limit, more] = useState(20)
  const all = selected.size === rows.length
  return (
    <section className="lys-picks">
      <header>
        <b>
          已选 {selected.size} / {rows.length} 张
        </b>
        <div className="row">
          {rows.length <= 800 && (
            <button
              className="text-btn"
              disabled={all || disabled}
              onClick={() => set(new Set(rows.map((_, i) => i)))}
            >
              全部选择
            </button>
          )}
          <button className="text-btn" disabled={!selected.size || disabled} onClick={() => set(new Set())}>
            清空
          </button>
        </div>
      </header>
      {rows.length > 800 && (
        <p className="footnote">每次最多发送 800 张。需要分批或按范围时，请到「学习卡片 → 导出」选择。</p>
      )}
      <div>
        {rows.slice(0, limit).map((row, i) => (
          <label key={i}>
            <input
              type="checkbox"
              aria-label={(outbound ? '发送' : '接收') + '第 ' + (i + 1) + ' 张'}
              checked={selected.has(i)}
              disabled={disabled || (!selected.has(i) && selected.size >= 800)}
              onChange={(e) => {
                const copy = new Set(selected)
                if (e.target.checked) copy.add(i)
                else copy.delete(i)
                set(copy)
              }}
            />
            <span>
              <b>
                {i + 1}. {row.front}
              </b>
              <span>{row.back}</span>
            </span>
          </label>
        ))}
        {limit < rows.length && (
          <button className="text-btn" onClick={() => more((n) => n + 40)}>
            显示更多卡片
          </button>
        )}
      </div>
    </section>
  )
}

export function OfferCards({ request, close }: { request: HandOff; close: () => void }) {
  const [owner] = useState(scope)
  const [source, store] = useState<Deck>()
  const [chosen, pick] = useState(new Set<number>())
  const [name, title] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const live = useHub((s) =>
    s.requests.some(
      (q) =>
        q.id === request.id && q.work?.id === request.work?.id && peerKey(q.peer) === peerKey(request.peer),
    ),
  )
  const permitted = useHub(
    (s) => !!s.peers.find((q) => peerKey(q) === peerKey(request.peer))?.permission.share,
  )
  useEffect(() => {
    let active = true
    void loadBook(owner, request.work!.id)
      .then((value) => {
        if (!active) return
        store(value)
        title(redactShare(value.title))
      })
      .catch(() => {
        if (active) fail('原卡组无法读取，可能已移除。可以拒绝这次申请。')
      })
    return () => {
      active = false
    }
  }, [owner, request])
  const submit = async (allow: boolean) => {
    if (busy || !live || scope() !== owner) return
    wait(true)
    fail('')
    try {
      const choice =
        allow && source
          ? {
              request: request.id,
              title: name,
              version: source.updated,
              ids: source.cards.filter((_, i) => chosen.has(i)).map((c) => c.id),
            }
          : undefined
      await respond(request, allow, choice)
      close()
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="选择要发送的学习卡"
      extra="lys-peer"
      wide
      close={() => {
        if (!busy) close()
      }}
      hint={request.peer.name + ' 申请取回任务生成的卡片。请检查当前卡片，可能包含后来加入的内容。'}
      foot={
        <>
          <button className="btn" disabled={!live || busy} onClick={() => void submit(false)}>
            拒绝
          </button>
          <button
            className="btn primary"
            disabled={!chosen.size || !source || !permitted || !live || busy || !name.trim()}
            onClick={() => void submit(true)}
          >
            {busy ? <Spinner /> : <Send size={15} />}发送 {chosen.size} 张
          </button>
        </>
      }
    >
      <div className="form-stack">
        {!live ? (
          <p className="alert-panel">申请已结束，无法再发送。</p>
        ) : !permitted ? (
          <p className="alert-panel">此连接的任务共享已关闭。</p>
        ) : null}
        {source ? (
          <>
            <Field label="发给对方的标题">
              <input
                aria-label="发给对方的标题"
                value={name}
                maxLength={80}
                disabled={busy}
                onChange={(e) => title(e.target.value)}
              />
            </Field>
            <p className="footnote">
              仅发送标题和勾选的正反面。不会附上标签、原句、来源、提示和个人学习进度。请先核对问答本身是否包含隐私。
            </p>
            <Choose
              rows={source.cards.map(onlyWords)}
              outbound
              selected={chosen}
              disabled={busy}
              set={pick}
            />
          </>
        ) : (
          !error && <Spinner />
        )}
        {errorCaption(error)}
      </div>
    </Modal>
  )
}

export function StudyTile({ work, thread, entry }: { work: SharedResult; thread: Thread; entry: string }) {
  const [owner] = useState(scope)
  const [busy, wait] = useState(false)
  const [content, load] = useState<Content>()
  const [selected, pick] = useState(new Set<number>())
  const [issue, fail] = useState('')
  const source = useRef<DispatchRecord | undefined>(undefined)
  const current = useHub((s) => s.reports.find((r) => r.thread === thread.id && r.work === work.id))
  const local = current?.importedDeck
  const waiting = !!current && !terminal(current.stage)
  const hasFile = !!current?.file && current.stage === 'confirmed'
  const unavailable = !!thread.sourceUnavailable
  const label = local
    ? '打开本机卡组'
    : hasFile
      ? '核对后导入'
      : waiting
        ? '等待原设备选择卡片'
        : unavailable
          ? '原设备已停止共享'
          : current?.stage === 'declined'
            ? '已拒绝，可重新申请'
            : '申请卡组副本'
  const open = (key: string) => go('study', { studyRequest: { id: id(), deck: key } })
  const view = async (force = false) => {
    if (busy || waiting || scope() !== owner) return
    wait(true)
    try {
      if (!force && local && (await books(owner)).some((d) => d.id === local)) return open(local)
      if (!force && current && hasFile) {
        const value = await receivedDeck(current)
        if (scope() !== owner) return
        source.current = current
        pick(new Set(value.cards.map((_, i) => i)))
        fail('')
        load(value)
      } else await requestWork(thread, entry, work.id)
    } catch (e) {
      warn(e)
    } finally {
      wait(false)
    }
  }
  const ready = async () => {
    if (!content || busy || !source.current || !selected.size || scope() !== owner) return
    wait(true)
    fail('')
    try {
      const rows = content.cards.filter((_, i) => selected.has(i))
      const result = await writeBook(owner, undefined, newDeck(content.title, rows))
      if (scope() !== owner) return
      const key = result.value.id
      await rememberDeck(source.current, key).catch(() => toast('已建立本机卡组，回执没有更新。', 'alert'))
      if (scope() === owner) open(key)
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="ly-transfer-work">
      <button
        className="artifact-link"
        onClick={() => void view()}
        disabled={busy || waiting || (!local && !hasFile && unavailable)}
      >
        <GraduationCap size={21} />
        <span className="row-data">
          <strong>{shortText(work.title, 90)}</strong>
          <small>学习卡片 · {label}</small>
        </span>
        {busy ? <Spinner /> : <ArrowRight size={15} />}
      </button>
      {hasFile && !unavailable && (
        <IconButton
          icon={RefreshCw}
          label="申请新版卡片"
          disabled={busy}
          onClick={() => void view(true)}
          size={15}
        />
      )}
      {content && (
        <Modal
          title="核对收到的学习卡"
          extra="lys-peer"
          wide
          hint={source.current?.peer.name + ' · 仅添加独立副本，不会覆盖已有卡组。'}
          close={() => {
            if (!busy) load(undefined)
          }}
          foot={
            <>
              <button className="btn" disabled={busy} onClick={() => load(undefined)}>
                取消
              </button>
              <button
                className="btn primary"
                disabled={busy || !selected.size || !content.title.trim()}
                onClick={() => void ready()}
              >
                {busy ? <Spinner /> : <GraduationCap size={15} />}导入 {selected.size} 张
              </button>
            </>
          }
        >
          <div className="form-stack">
            <Field label="本机卡组名">
              <input
                maxLength={80}
                aria-label="本机卡组名"
                value={content.title}
                disabled={busy}
                onChange={(e) => load({ ...content, title: e.target.value })}
              />
            </Field>
            <Choose rows={content.cards} outbound={false} selected={selected} set={pick} disabled={busy} />
            {errorCaption(issue)}
          </div>
        </Modal>
      )}
    </div>
  )
}
