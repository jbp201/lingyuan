import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, FileSearch, LoaderCircle } from 'lucide-react'
import { listStudioItems, flushStudioItem, loadWork } from '../../studio/library'
import type { StudioSummary } from '../../studio/contract'
import { errorText } from '../../studio/model'
import { Dialog, ErrorLine } from '../ui'
import { auditCitations, type CitationResult } from './audit'
import { verify } from './verify'
import type { Review, WorkspaceProps } from './model'

export function CheckCitations({
  api,
  review,
  edit,
  close,
}: {
  api: WorkspaceProps
  review: Review
  edit: (id: string) => void
  close: () => void
}) {
  const [works, list] = useState<StudioSummary[]>([])
  const [id, choose] = useState('')
  const [busy, wait] = useState('')
  const [error, fail] = useState('')
  const [results, show] = useState<CitationResult[]>()
  const [only, filter] = useState(false)
  const [limit, more] = useState(60)
  const job = useRef<AbortController | null>(null)
  useEffect(() => {
    let live = true
    void listStudioItems(api.scope)
      .then((items) => {
        if (live) list(items.filter((i) => i.kind === 'document'))
      })
      .catch((e) => live && fail(errorText(e)))
    return () => {
      live = false
      job.current?.abort()
    }
  }, [api.scope])
  const audit = async () => {
    if (!id || busy) return
    const controller = new AbortController()
    const { signal } = controller
    job.current = controller
    fail('')
    wait('读取文稿…')
    show(undefined)
    try {
      await flushStudioItem(id, api.scope)
      const work = await loadWork(id, api.scope)
      if (work.content.kind !== 'document') throw new Error('请选择一份文稿。')
      const state = await verify(
        { scope: api.scope, notes: api.notes, signal, progress: wait },
        review.rows,
      )
      if (!signal.aborted) show(auditCitations(work.content, review, state))
    } catch (error) {
      if (!signal.aborted) fail(errorText(error))
    } finally {
      wait('')
      job.current = null
    }
  }
  const visible = results?.filter((result) => !only || !result.matched) || []
  const matched = results?.filter((result) => result.matched).length || 0
  return (
    <Dialog
      title="引文回查"
      wide
      hint="只核对灵元文稿的 [@引用键] 标记、题录和位置。纯数字引文或外部动态域需手工核对。"
      close={close}
    >
      <div className="stack">
        <div className="row">
          <select
            className="input"
            aria-label="选择要检查的文稿"
            disabled={!!busy}
            value={id}
            onChange={(e) => {
              choose(e.target.value)
              show(undefined)
            }}
          >
            <option value="">选择要检查的文稿</option>
            {works.map((work) => (
              <option key={work.id} value={work.id}>
                {work.title}
              </option>
            ))}
          </select>
          <button className="btn primary" disabled={!id || !!busy} onClick={() => void audit()}>
            <FileSearch size={16} />
            开始回查
          </button>
        </div>
        {busy && (
          <p className="row lyr-caption">
            <LoaderCircle size={16} className="spin" />
            {busy}
          </p>
        )}
        <ErrorLine message={error} />
        {results?.length === 0 && (
          <p className="lyr-note">未发现可识别的灵元引文标记。请在文稿的「引文」面板关联题录后再试。</p>
        )}
        {!!results?.length && (
          <>
            <div className="row wrap spread">
              <strong>
                {matched} / {results.length} 处题录和位置匹配
              </strong>
              <label className="lyr-check">
                <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
                只看待核对
              </label>
            </div>
            <p className="lyr-caption">
              位置相符不代表引文支持上下文的推论。请对照原文检查是否存在断章取义。
            </p>
            <div className="lyr-audit-list">
              {visible.slice(0, limit).map((item) => (
                <article key={item.start}>
                  <div className="row spread wrap">
                    <strong>
                      第 {item.line} 行　{item.marker}
                    </strong>
                    <span className={item.matched ? 'success' : 'lyr-risk'}>{item.outcome}</span>
                  </div>
                  <p>{item.title}</p>
                  <div className="row wrap">
                    {item.row && (
                      <button className="text-btn" onClick={() => edit(item.row!.id)}>
                        检查矩阵记录
                      </button>
                    )}
                    <button
                      className="text-btn"
                      onClick={() =>
                        api.open('document', id, { offset: item.start, length: item.end - item.start })
                      }
                    >
                      打开文稿 <ArrowUpRight size={14} />
                    </button>
                  </div>
                </article>
              ))}
              {visible.length > limit && (
                <button className="text-btn" onClick={() => more((n) => n + 60)}>
                  显示更多
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
