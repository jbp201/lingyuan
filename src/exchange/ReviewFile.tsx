import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  FilePlus2,
  GitCompareArrows,
  PenLine,
  Undo2,
} from 'lucide-react'
import { safeError, scope, toast, when } from '../core/app'
import { copyText } from '../core/clipboard'
import { Confirm, Modal, Spinner, errorCaption } from '../ui/primitives'
import type { Paper, Work } from '../studio/model'
import { openEditor } from '../studio/library'
import { notices } from '../writing/changes'
import { preserveLines } from '../writing/positions'
import type { Packet, Reply } from './packet'
import { associated, type Origin } from './records'
import { editCopy, manuscript, saveReply, showPaper, writeBack } from './work'
import { review, type ReviewRow } from './compare'

type Props = { owner: string; packet: Packet; close: () => void }
type Comparing = { work: Work<Paper>; link: Origin; check: ReturnType<typeof review> }
type Result = { compare?: Comparing; existing?: string; message?: string }

export default function ReviewFile({ owner, packet, close }: Props) {
  const [result, set] = useState<Result>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true
    const inspect = async (): Promise<Result> => {
      const link = await associated(owner, packet)
      if (!link) {
        if (packet.kind === 'request') return {}
        return {
          message:
            '当前设备或账号中没有找到与这张回稿对应的返修单。请在发起返修的设备和原资料空间中打开，或将回稿单独保存。',
        }
      }
      const work = await manuscript(owner, link.work)
      if (link.side === 'away') return { existing: work.id }
      if (packet.kind !== 'reply') throw Error('返修记录类型与文件不符。')
      return { compare: { work, link, check: review(link, work, packet) } }
    }
    void inspect()
      .then((info) => {
        if (live) set(info)
      })
      .catch((e) => {
        if (live) set({ message: safeError(e) })
      })
    return () => {
      live = false
    }
  }, [packet, owner])
  const open = async (independent = false) => {
    if (busy) return
    wait(true)
    fail('')
    try {
      const key =
        independent || packet.kind !== 'request'
          ? await saveReply(owner, packet)
          : await editCopy(owner, packet)
      if (scope() !== owner) return
      showPaper(key, close)
      if (!independent && packet.kind === 'request')
        toast('完成编辑后，在「灵元工具 → 跨设备返修」发回原设备。')
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  if (!result)
    return (
      <Modal title="正在核对返修单" close={close} small>
        <Spinner />
      </Modal>
    )
  if (result.compare && packet.kind === 'reply')
    return <Compare {...result.compare} packet={packet} owner={owner} close={close} />
  const independent = !!result.message || packet.kind === 'reply'
  return (
    <Modal
      title={packet.kind === 'request' ? '收到返修单' : '收到回稿'}
      hint={packet.title + ' · ' + packet.ticket.slice(0, 6) + ' · ' + when(packet.issued)}
      extra="ly-proof"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void open(independent)}>
            {busy ? <Spinner /> : <ArrowRight size={16} />}
            {independent ? '单独另存文稿' : result.existing ? '继续编辑返修稿' : '建立返修稿'}
          </button>
        </>
      }
    >
      <div className="ly-proof-stack">
        {result.message && <p className="ly-proof-warn">{result.message}</p>}
        {packet.note && (
          <div className="ly-proof-brief">
            <b>原要求</b>
            <p>{packet.note}</p>
          </div>
        )}
        {packet.kind === 'reply' && packet.comment && (
          <div className="ly-proof-brief">
            <b>回稿说明</b>
            <p>{packet.comment}</p>
          </div>
        )}
        {packet.kind === 'reply' && (
          <details className="ly-proof-fold" open>
            <summary>
              回稿文字
              <ChevronDown size={15} />
            </summary>
            <pre>{packet.revised}</pre>
          </details>
        )}
        <details className="ly-proof-fold" open={packet.kind === 'request'}>
          <summary>
            原选段 · {packet.base.length.toLocaleString()} 字符
            <ChevronDown size={15} />
          </summary>
          <pre>{packet.base}</pre>
        </details>
        <small>
          {independent
            ? '另存后只保留收到的正文，无法直接写回原稿。'
            : result.existing
              ? '之前已打开过这张返修单。本机的修改会保留。'
              : '在本机创建普通文稿，编辑后在「灵元工具 → 跨设备返修」发回。回稿仅含原选段、修后正文和你写给原设备的说明。'}
        </small>
        <small>
          外来文稿可能包含链接或特殊指令。本机阅读和编辑不调用模型。请核对内容并确认你有权处理这份资料。
        </small>
        {errorCaption(error)}
      </div>
    </Modal>
  )
}

const names = { clean: '可以采用', both: '两端都修改了', same: '本机已有', blocked: '手动核对' }
type Filter = 'all' | 'clean' | 'review' | 'same'
function Compare({
  work,
  link,
  check,
  packet,
  owner,
  close,
}: Comparing & { owner: string; packet: Reply; close: () => void }) {
  const { rows } = check
  const [filter, change] = useState<Filter>('all')
  const [choices, choose] = useState(new Set<number>())
  const [edits, write] = useState(new Map<number, string>())
  const [editing, edit] = useState<number>()
  const [saving, save] = useState(false)
  const [issue, fail] = useState('')
  const [confirm, ask] = useState(false)
  const [more, expand] = useState(24)
  const toggle = (i: number) => {
    choose((old) => {
      const next = new Set(old)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }
  const clean = rows.filter((r) => r.status === 'clean').length
  const same = rows.filter((r) => r.status === 'same').length
  const conflicts = rows.length - clean - same
  const options: [Filter, string, number][] = [
    ['all', '全部', rows.length],
    ['clean', '可采用', clean],
    ['review', '有分歧', conflicts],
    ['same', '本机已有', same],
  ]
  const value = (i: number) => edits.get(i) ?? rows[i].remote.after
  const visible = rows
    .map((row, i) => ({ row, i }))
    .filter(
      ({ row }) =>
        filter === 'all' ||
        (filter === 'review' ? ['both', 'blocked'].includes(row.status) : filter === row.status),
    )
  const chosen = useMemo(() => {
    const selected = new Map<number, string>()
    for (const i of choices) {
      const output = edits.get(i) ?? rows[i].remote.after
      if (output !== rows[i].current && rows[i].target) selected.set(i, output)
    }
    return selected
  }, [choices, edits, rows])
  const warnings = useMemo(() => {
    if (!confirm) return []
    const reviewNotes = new Set<string>()
    for (const [index, next] of chosen) {
      const row = rows[index]
      if (row.status === 'both') reviewNotes.add('已选择两端都修改过的内容。请确认要取代本机当前文字。')
      if (!next.trim() && row.current.trim()) reviewNotes.add('勾选范围包含删除文字的改动。')
      for (const m of notices(work.content, row.target!.start, row.current, next)) reviewNotes.add(m)
    }
    return [...reviewNotes]
  }, [confirm, chosen, rows, work])
  const keepAsNew = async () => {
    save(true)
    fail('')
    try {
      const key = await saveReply(owner, packet)
      if (scope() === owner) showPaper(key, close)
    } catch (e) {
      fail(safeError(e))
    } finally {
      save(false)
    }
  }
  const commit = async () => {
    save(true)
    fail('')
    try {
      const result = await writeBack(owner, work, link, packet, rows, chosen)
      if (scope() !== owner) return
      if (openEditor(work.id, owner)) close()
      else showPaper(work.id, close)
      toast(
        '已合入 ' +
          result.count +
          ' 项。' +
          (result.recorded ? '审阅里保留了修改前的正文。' : '正文已保存，返修记录暂未更新。'),
        result.recorded ? 'ok' : 'alert',
      )
    } catch (e) {
      fail(safeError(e))
    } finally {
      save(false)
    }
  }
  const copy = async (row: ReviewRow) => {
    try {
      await copyText(row.remote.after)
      toast('已复制回稿文字。')
    } catch (e) {
      fail(safeError(e))
    }
  }
  return (
    <Modal
      title="比对回稿"
      hint={work.title + ' · 从第 ' + check.at + ' 行开始 · ' + packet.ticket.slice(0, 6)}
      extra="ly-proof ly-proof-compare"
      wide
      close={() => {
        if (!saving) close()
      }}
      foot={
        <>
          <button
            className="btn"
            disabled={saving}
            onClick={() => void keepAsNew()}
            title="只保存收到的完整回稿，不写入原件"
          >
            <FilePlus2 size={15} />
            另存回稿
          </button>
          <button className="btn primary" disabled={saving || !chosen.size} onClick={() => ask(true)}>
            {saving ? <Spinner /> : <Check size={15} />}合入 {chosen.size} 项
          </button>
        </>
      }
    >
      <div className="ly-proof-stack">
        <div className="ly-proof-head">
          <GitCompareArrows size={20} />
          <span>
            <b>{packet.title}</b>
            <small>
              收到的回稿 · {when(packet.returned)} · {packet.revised.length.toLocaleString()} 字符
            </small>
          </span>
        </div>
        {packet.comment && (
          <div className="ly-proof-brief">
            <b>对方说明</b>
            <p>{packet.comment}</p>
          </div>
        )}
        {check.locallyEdited && (
          <p className="ly-proof-info">
            发出后本机也有编辑。下面把原选段、本机现稿和回稿分别列出。分歧项默认保留本机版本。
          </p>
        )}
        {rows.length === 0 ? (
          <p className="ly-proof-info">收到的文字与发出时相同，本机后续的修改不会被覆盖。</p>
        ) : (
          <>
            {same === rows.length && <p className="ly-proof-info">所有改动已在本机，无需重复合入。</p>}
            <div className="ly-proof-tags" role="group" aria-label="筛选改动">
              {options.map(([key, title, n]) => (
                <button
                  key={key}
                  disabled={!n}
                  aria-pressed={filter === key}
                  onClick={() => {
                    change(key)
                    expand(24)
                  }}
                >
                  {title} {n}
                </button>
              ))}
            </div>
            <div className="row spread wrap">
              <button
                className="text-btn"
                disabled={!clean}
                onClick={() =>
                  choose(new Set(rows.flatMap((row, i) => (row.status === 'clean' ? [i] : []))))
                }
              >
                仅选全部可采用项
              </button>
              <button className="text-btn" disabled={!choices.size} onClick={() => choose(new Set())}>
                清除选择
              </button>
            </div>
            {visible.slice(0, more).map(({ row, i }) => {
              const both = row.status === 'both'
              return (
                <article key={i} className="ly-proof-change" data-status={row.status}>
                  <header>
                    <label>
                      {row.target && (
                        <input
                          type="checkbox"
                          aria-label={'合入改动 ' + (i + 1)}
                          checked={choices.has(i)}
                          onChange={() => toggle(i)}
                        />
                      )}
                      <b>
                        第 {i + 1} 项 · {names[row.status]}
                      </b>
                    </label>
                    <small>
                      {row.target
                        ? '当前第 ' + row.target.line + ' 行'
                        : '选段原第 ' + row.remote.line + ' 行'}
                    </small>
                  </header>
                  <div className="ly-proof-columns" data-three={both || row.status === 'blocked'}>
                    <div>
                      <small>{row.status === 'clean' ? '原选段与本机相同' : '发出时'}</small>
                      <pre>{row.remote.before || '（此处为插入点）'}</pre>
                    </div>
                    {(both || row.status === 'blocked') && (
                      <div>
                        <small>本机改动</small>
                        <pre data-was="true">{row.current || '（已删除或无法定位）'}</pre>
                      </div>
                    )}
                    <div>
                      <small>收到的回稿</small>
                      <pre data-now="true">{row.remote.after || '（建议删除）'}</pre>
                    </div>
                  </div>
                  {row.note && <p className="ly-proof-warn">{row.note}</p>}
                  {row.target && (
                    <div className="row wrap">
                      <button className="text-btn" onClick={() => edit(editing === i ? undefined : i)}>
                        <PenLine size={14} />
                        {editing === i ? '收起编辑' : '手动调整'}
                      </button>
                      {edits.has(i) && (
                        <button
                          className="text-btn"
                          onClick={() =>
                            write((old) => {
                              const next = new Map(old)
                              next.delete(i)
                              return next
                            })
                          }
                        >
                          <Undo2 size={14} />
                          还原回稿文字
                        </button>
                      )}
                      {edits.has(i) && !choices.has(i) && <small>手动修改尚未选用</small>}
                    </div>
                  )}
                  {editing === i && row.target ? (
                    <textarea
                      aria-label={'调整第 ' + (i + 1) + ' 项'}
                      rows={4}
                      maxLength={limitForEdit(row)}
                      className="input"
                      value={value(i)}
                      onChange={(e) => {
                        const raw = preserveLines(value(i), e.target.value)
                        write((old) => new Map(old).set(i, raw))
                        choose((old) => new Set([...old, i]))
                      }}
                    />
                  ) : (
                    edits.has(i) && <pre data-now="true">调整后　{value(i) || '（删除）'}</pre>
                  )}
                  {row.status === 'blocked' && row.remote.after && (
                    <button className="text-btn" onClick={() => void copy(row)}>
                      <Copy size={14} />
                      复制回稿文字
                    </button>
                  )}
                </article>
              )
            })}
            {visible.length > more && (
              <button className="btn" onClick={() => expand((n) => n + 24)}>
                继续显示 · 剩余 {visible.length - more} 项
              </button>
            )}
          </>
        )}
        <details className="ly-proof-fold">
          <summary>
            发出时的要求与原选段
            <ChevronDown size={14} />
          </summary>
          <pre>{packet.note}</pre>
          <pre>{packet.base}</pre>
        </details>
        <details className="ly-proof-fold">
          <summary>
            对方交回的完整文字
            <ChevronDown size={14} />
          </summary>
          <pre>{packet.revised}</pre>
        </details>
        <small>
          未选择的地方保留本机文字。「另存回稿」只保存收到的完整选段，不包括这里手动调整的内容。修改后请核对引文、公式、排版和批注位置。
        </small>
        {errorCaption(issue)}
      </div>
      {confirm && (
        <Confirm title="合入选中的修改？" action="确认合入" close={() => ask(false)} confirm={commit}>
          将在「{work.title}」中修改 {chosen.size} 处，保留修改前的正文版本。所选内容有{' '}
          {Array.from(chosen.keys()).filter((i) => rows[i].status === 'both').length} 处涉及双方改动。
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </Confirm>
      )}
    </Modal>
  )
}

function limitForEdit(row: ReviewRow) {
  return Math.max(12000, row.remote.after.length + 1000)
}
