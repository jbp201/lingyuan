import { useEffect, useRef, useState } from 'react'
import { Download, Undo2 } from 'lucide-react'
import { scope, safeError, useStoreStatus } from '../../core/app'
import { localStamp } from '../../core/filename'
import { isDesktop, platform } from '../../platform'
import { saveNewDesktopFile } from '../../platform/desktop'
import { Modal, Spinner, errorCaption } from '../../ui/primitives'
import { asText, caution } from './report'
import { label, pageKey, type Rule, type Entry, type Job, type Marks, type ExportOptions } from './model'

export function Pair({
  job,
  entry,
  rules,
  apply,
  close,
}: {
  job: Job
  entry: Entry
  rules: Rule[]
  apply: (rules: Rule[], focus?: Rule) => void
  close: () => void
}) {
  const [a, old] = useState(entry.a?.n ?? job.old.pages[0].n)
  const [b, next] = useState(entry.b?.n ?? job.next.pages[0].n)
  const [action, act] = useState(entry.a ? (entry.b ? 'pair' : 'delete') : 'insert')
  const [error, fail] = useState('')
  const commit = (list: Rule[], focus?: Rule) => {
    try {
      apply(list, focus)
      close()
    } catch (e) {
      fail(safeError(e))
    }
  }
  function add() {
    const rule = { a: action === 'insert' ? undefined : a, b: action === 'delete' ? undefined : b }
    commit([...rules, rule], rule)
  }
  return (
    <Modal
      title="校正对应页"
      close={close}
      extra="lypc"
      hint="手动指定的页会固定，其他页按顺序重新匹配。不会改动原文件。"
      foot={
        <>
          <button className="btn" onClick={close}>
            返回
          </button>
          <button className="btn primary" onClick={add}>
            应用并重排
          </button>
        </>
      }
    >
      <div className="form-stack">
        <nav className="lypc-switch" aria-label="校正类型">
          {[
            ['pair', '指定配对'],
            ['delete', '旧版删页'],
            ['insert', '新版增页'],
          ].map(([id, name]) => (
            <button
              key={id}
              aria-pressed={action === id}
              onClick={() => {
                act(id)
                fail('')
              }}
            >
              {name}
            </button>
          ))}
        </nav>
        <div className="lypc-pair-choice">
          {action !== 'insert' && (
            <label>
              旧版实际页码
              <select
                className="input"
                aria-label="旧版实际页码"
                value={a}
                onChange={(e) => old(+e.target.value)}
              >
                {job.old.pages.map((p) => (
                  <option key={p.n} value={p.n}>
                    {p.n}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action !== 'delete' && (
            <label>
              新版实际页码
              <select
                className="input"
                aria-label="新版实际页码"
                value={b}
                onChange={(e) => next(+e.target.value)}
              >
                {job.next.pages.map((p) => (
                  <option key={p.n} value={p.n}>
                    {p.n}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <small>
          手动配对不能交叉。未改变的对应关系保留复核记录。配对改变后，该处需重新核对。恢复原配对时，原备注也会恢复。
        </small>
        {errorCaption(error)}
        {!!rules.length && (
          <div>
            <div className="lypc-line">
              <b>手动设置 · {rules.length}</b>
              <button className="text-btn" onClick={() => commit([])}>
                <Undo2 size={14} />
                恢复自动配对
              </button>
            </div>
            {rules.map((r, i) => (
              <div className="lypc-line lypc-rule" key={pageKey(r)}>
                <span>
                  旧 {label(r.a)} → 新 {label(r.b)}
                </span>
                <button className="text-btn" onClick={() => commit(rules.filter((_, idx) => idx !== i))}>
                  撤销此项
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}

export function Export({
  owner,
  job,
  entries,
  marks,
  close,
}: {
  owner: string
  job: Job
  entries: Entry[]
  marks: Marks
  close: () => void
}) {
  const [format, setFormat] = useState<'xlsx' | 'txt'>('xlsx')
  const [options, setOptions] = useState<ExportOptions>({ names: false, snippets: false, notes: false })
  const [progress, step] = useState('')
  const [message, tell] = useState('')
  const [error, fail] = useState('')
  const active = useRef<AbortController | null>(null)
  const live = useRef(true)
  const busy = !!progress
  const clear = () => {
    tell('')
    fail('')
  }
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      active.current?.abort()
    }
  }, [])
  async function save() {
    if (active.current) return
    clear()
    const stop = (active.current = new AbortController())
    const guard = () => {
      stop.signal.throwIfAborted()
      if (!live.current || owner !== scope() || !useStoreStatus.getState().ready)
        throw Error('当前工作区已切换。')
    }
    try {
      guard()
      step('整理核对记录…')
      const args = { job, entries, marks, options }
      const data =
        format === 'txt' ? asText(args) : await (await import('./excel')).asExcel(args, stop.signal)
      guard()
      const filename = 'PDF对照-' + localStamp() + '.' + format
      const mime =
        format === 'txt'
          ? 'text/plain'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      step('请选择保存位置…')
      const write = isDesktop ? saveNewDesktopFile : platform.saveFile
      await write(filename, mime, data)
      guard()
      tell('已保存 ' + filename + '。')
    } catch (e) {
      if (live.current && scope() === owner) {
        if (
          stop.signal.aborted ||
          (e instanceof Error &&
            (e.name === 'AbortError' ||
              /取消保存/.test(e.message) ||
              ('code' in e && e.code === 'CANCELLED')))
        )
          tell('已取消保存，核对记录仍保留。')
        else fail(safeError(e))
      }
    } finally {
      active.current = null
      if (live.current) step('')
    }
  }
  return (
    <Modal
      title="另存核对摘要"
      close={() => {
        if (!busy) close()
      }}
      extra="lypc"
      hint={
        '导出本次范围内全部 ' +
        entries.length +
        ' 项，含页码、变化类别、配对依据及复核状态。当前筛选不影响范围。'
      }
      foot={
        <>
          {!busy ? (
            <button className="btn" onClick={close}>
              返回对照
            </button>
          ) : (
            progress.startsWith('整理') && (
              <button className="btn" onClick={() => active.current?.abort()}>
                取消
              </button>
            )
          )}
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? <Spinner /> : <Download size={15} />}保存 {format === 'txt' ? 'TXT' : 'Excel'}
          </button>
        </>
      }
    >
      <div className="form-stack">
        <fieldset className="lypc-export" disabled={busy}>
          <nav className="lypc-switch" aria-label="摘要格式">
            <button
              aria-pressed={format === 'xlsx'}
              onClick={() => {
                clear()
                setFormat('xlsx')
              }}
            >
              Excel 清单
            </button>
            <button
              aria-pressed={format === 'txt'}
              onClick={() => {
                clear()
                setFormat('txt')
              }}
            >
              纯文本 TXT
            </button>
          </nav>
          {(
            [
              ['names', '附两份文件名'],
              ['notes', '附手填复核备注'],
              ['snippets', '附首处文字差异附近的短摘录'],
            ] as const
          ).map(([key, name]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={options[key]}
                onChange={(e) => {
                  clear()
                  setOptions({ ...options, [key]: e.target.checked })
                }}
              />
              {name}
            </label>
          ))}
        </fieldset>
        <p className="lypc-warn">
          摘要是未加密的新文件。请确认允许保存的内容。摘录可能包含正文或隐藏文字，增删页将取页首。
        </p>
        <small>{caution}</small>
        {errorCaption(error)}
        {(message || progress) && <p role="status">{progress || message}</p>}
      </div>
    </Modal>
  )
}
