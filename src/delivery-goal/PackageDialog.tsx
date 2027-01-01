import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Archive, RotateCw } from 'lucide-react'
import { safeError, toast, useData, useStoreStatus } from '../core/app'
import { platform } from '../platform'
import { changeEvent } from '../studio/library'
import { Modal, Spinner } from '../ui/primitives'
import { build, capture, review, StaleReview, type PackageItem, type Request, type Source } from './pack'

type Review = { source: Source; items: PackageItem[] }

export default function PackageDialog({ request, close }: { request: Request; close: () => void }) {
  const [batch, setBatch] = useState<Review>()
  const [selected, select] = useState(new Set<string>())
  const [error, fail] = useState('')
  const [message, report] = useState('')
  const [refresh, reload] = useState(0)
  const [saving, setSaving] = useState(false)
  const active = useRef<AbortController | undefined>(undefined)
  const live = useRef(false)
  const exit = useRef(close)
  exit.current = close

  useEffect(() => {
    if (!request.session.ready || useStoreStatus.getState() !== request.session) {
      exit.current()
      return
    }
    live.current = true
    const reading = new AbortController()
    let source: Source
    const lost = () => {
      active.current?.abort()
      exit.current()
    }
    const stale = () => {
      if (reading.signal.aborted) return
      reading.abort()
      active.current?.abort()
      setBatch(undefined)
      report('')
      fail('原件或交付记录已变化，请重新核对后再保存。')
    }
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ scope: string; id: string }>).detail
      if (detail?.scope === source.owner && source.items.some((r) => r.work.id === detail.id)) stale()
    }
    fail('')
    report('正在核对本轮作品')
    try {
      source = capture(request)
    } catch (e) {
      report('')
      fail(safeError(e))
      return
    }
    const unbind = useStoreStatus.subscribe((s) => {
      if (s !== request.session) lost()
    })
    const unsub = useData.subscribe((s, old) => {
      if (s.threads !== old.threads && !source.current()) stale()
    })
    window.addEventListener('lingyuan:scope-leave', lost)
    window.addEventListener(changeEvent, changed)
    void review(source, reading.signal)
      .then((items) => {
        if (reading.signal.aborted) return
        setBatch({ source, items })
        select(new Set(items.filter((i) => !i.changed && !i.problem).map((i) => i.id)))
        report('')
      })
      .catch((e) => {
        if (reading.signal.aborted) return
        fail(safeError(e))
        report('')
      })
    return () => {
      live.current = false
      reading.abort()
      active.current?.abort()
      unbind()
      unsub()
      window.removeEventListener(changeEvent, changed)
      window.removeEventListener('lingyuan:scope-leave', lost)
    }
  }, [request, refresh])

  const busy = !!message || saving
  function reset() {
    if (saving) return
    if (active.current && !active.current.signal.aborted) active.current.abort()
    else close()
  }
  async function save() {
    if (!batch || busy || active.current || !selected.size) return
    const job = new AbortController()
    active.current = job
    fail('')
    report('正在准备文件')
    const current = () => live.current && !job.signal.aborted && batch.source.current()
    try {
      const bytes = await build(batch.source, batch.items, selected, job.signal, report)
      if (!current()) return
      setSaving(true)
      report('请在系统窗口确认')
      await platform.saveFile('本轮交付.zip', 'application/zip', bytes)
      if (current()) {
        toast(platform.kind === 'browser' ? '已发起 ZIP 下载。' : '已另存本轮交付文件。')
        close()
      }
    } catch (e) {
      if (
        current() &&
        (e as { code?: string })?.code !== 'CANCELLED' &&
        !(e instanceof Error && e.name === 'AbortError')
      ) {
        if (e instanceof StaleReview) setBatch(undefined)
        fail(safeError(e))
      }
    } finally {
      active.current = undefined
      if (live.current) {
        setSaving(false)
        report('')
      }
    }
  }

  const items = batch?.items ?? []
  const includes = (kind: string) => items.some((i) => selected.has(i.id) && i.saved?.kind === kind)
  const notices = [
    includes('document') && 'Word 不含批注',
    includes('sheet') && 'Excel 含全部工作表',
    includes('slides') && 'PPT 不含讲者备注',
    includes('pdf') && 'PDF 使用原文件，不含阅读批注',
  ].filter(Boolean)
  return createPortal(
    <Modal
      title="打包本轮文件"
      close={reset}
      extra="ly-goal-package"
      hint="只另存勾选的本机版本。ZIP 未加密。"
      foot={
        <>
          <button className="btn" disabled={saving} type="button" onClick={reset}>
            {batch && busy && !saving ? '停止打包' : '取消'}
          </button>
          {!batch && error ? (
            <button type="button" className="btn primary" onClick={() => reload((n) => n + 1)}>
              <RotateCw size={15} />
              重新核对
            </button>
          ) : (
            <button
              className="btn primary"
              type="button"
              disabled={busy || !batch || !selected.size}
              onClick={() => void save()}
            >
              {busy ? <Spinner /> : <Archive size={16} />}另存 ZIP
              {batch ? ' · ' + selected.size + ' 份' : ''}
            </button>
          )}
        </>
      }
    >
      {batch && (
        <>
          <div className="ly-goal-members" role="group" aria-label="本轮文件">
            {items.map((item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked={selected.has(item.id)}
                  disabled={busy || !!item.problem}
                  onChange={() => {
                    const next = new Set(selected)
                    if (next.has(item.id)) next.delete(item.id)
                    else next.add(item.id)
                    select(next)
                    fail('')
                  }}
                />
                <span>
                  <bdi dir="ltr">{item.name}</bdi>
                  {item.problem ? (
                    <small>{item.problem}</small>
                  ) : item.changed ? (
                    <small>
                      {item.original && <>原名《{item.original}》。 </>}初稿已修改，勾选后使用当前保存版本
                    </small>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
          {notices.length > 0 && <p className="footnote">{notices.join('。')}。</p>}
        </>
      )}
      {message && (
        <p role="status" className="footnote">
          {message}
        </p>
      )}
      {error && (
        <p className="footnote" role="alert">
          {error}
        </p>
      )}
    </Modal>,
    document.body,
  )
}
