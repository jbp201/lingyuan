import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link2,
  LoaderCircle,
  Plus,
  Trash2,
} from 'lucide-react'
import { reference, sourceUrl } from '../../studio/research/citations'
import { errorText } from '../../studio/model'
import { Dialog, ErrorLine } from '../ui'
import {
  candidate,
  decisions,
  fieldOrder,
  fields,
  haveClaim,
  statuses,
  studyRef,
  type Field,
  type Review,
  type Study,
  type Support,
  type WorkspaceProps,
} from './model'
import { Capture } from './Capture'
import { location } from './audit'
import { verify, type Verification } from './verify'
import { sourceLocator } from '../../studio/pdf/proof/target'

interface Props {
  api: WorkspaceProps
  review: Review
  row: Study
  change: (delta: Partial<Study>) => void
  remove: () => void
  back: () => void
  go: (id: string) => void
}
export function StudyPane({ api, review, row, change, remove, back, go }: Props) {
  const [capture, record] = useState<{ field: Field; item?: Support }>()
  const [deleting, confirm] = useState<string>()
  const [check, setCheck] = useState<Verification>()
  const [error, fail] = useState('')
  const [pending, wait] = useState('')
  const job = useRef<AbortController | null>(null)
  const index = review.rows.indexOf(row)
  const { source, origin } = row
  const recordState = check?.records.get(row.id)
  const active = recordState?.latest
  const link = source && sourceUrl(source)
  const verifyRow = async () => {
    if (job.current) return
    const controller = new AbortController()
    const { signal } = controller
    job.current = controller
    fail('')
    try {
      const result = await verify({ scope: api.scope, signal, notes: api.notes, progress: wait }, [row])
      if (!signal.aborted) setCheck(result)
    } catch (error) {
      if (!signal.aborted) fail(errorText(error))
    } finally {
      if (job.current === controller) {
        wait('')
        job.current = null
      }
    }
  }
  useEffect(() => {
    setCheck(undefined)
    return () => {
      job.current?.abort()
      job.current = null
      wait('')
    }
  }, [row])
  const attach = (item: Support) => {
    const next = row.evidence.some((e) => e.id === item.id)
      ? row.evidence.map((e) => (e.id === item.id ? item : e))
      : [...row.evidence, item]
    change({ evidence: next })
  }
  const original = (item: Support) => {
    if (item.pdf)
      api.open('pdf', item.pdf, {
        page: item.page,
        pdfTarget: {
          layer: item.type === 'ocr' ? 'ocr' : 'pdf',
          quote: item.quote,
          fileStamp: item.documentStamp,
        },
      })
    else if (item.hit) {
      const { source } = item.hit
      if (source.kind === 'note') api.openNote?.(source.originId)
      else api.open(source.kind, source.originId, sourceLocator(item.hit, item.quote))
    } else if (origin) api.open(origin.kind, origin.workId, { sourceKey: origin.key })
  }
  const canOpen = (item: Support) =>
    item.hit?.source.kind === 'note' ? !!api.openNote : !!(item.pdf || item.hit || origin)
  return (
    <div className="lyr-pane">
      <div className="lyr-page-nav">
        <button className="text-btn" onClick={back}>
          <ArrowLeft size={15} />
          返回矩阵
        </button>
        <div className="row">
          <button
            className="icon-btn"
            aria-label="上一条"
            disabled={!index}
            onClick={() => go(review.rows[index - 1].id)}
          >
            <ChevronLeft size={17} />
          </button>
          <span className="lyr-caption">
            {index + 1} / {review.rows.length}
          </span>
          <button
            className="icon-btn"
            aria-label="下一条"
            disabled={index + 1 >= review.rows.length}
            onClick={() => go(review.rows[index + 1].id)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="lyr-detail">
        <section className="lyr-fields">
          <div className="stack">
            <div>
              <h2>{row.label}</h2>
              <p className="lyr-caption">{studyRef(row)}</p>
            </div>
            <div className="row wrap">
              {origin && (
                <button
                  className="text-btn"
                  onClick={() => api.open(origin.kind, origin.workId, { sourceKey: origin.key })}
                >
                  原题录 <ArrowUpRight size={14} />
                </button>
              )}
              {link && api.openUrl && (
                <button className="text-btn" onClick={() => api.openUrl?.(link)}>
                  访问来源 <ExternalLink size={14} />
                </button>
              )}
              <button className="text-btn" onClick={() => confirm('row')}>
                <Trash2 size={14} />
                移除记录
              </button>
            </div>
            {source?.flag && (
              <p className="lyr-note">
                {source.flag === 'withdrawn'
                  ? '该条目带有撤稿标记，不会写入正式论据。'
                  : '该条目带有更正标记，请核对最新版本。'}
              </p>
            )}
            <div className="lyr-two">
              <label className="field">
                <span>筛选决定</span>
                <select
                  value={row.status}
                  onChange={(e) => change({ status: e.target.value as Study['status'] })}
                >
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {decisions[status]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>主题分组</span>
                <input
                  maxLength={80}
                  value={row.theme}
                  placeholder="例如，评价机制"
                  onChange={(e) => change({ theme: e.target.value })}
                />
              </label>
            </div>
            <label className="field">
              <span>共同研究编号（可选）</span>
              <input
                value={row.studyGroup || ''}
                maxLength={60}
                placeholder="同一研究的不同报告可填写相同编号"
                onChange={(e) => change({ studyGroup: e.target.value })}
              />
            </label>
            <label className="field">
              <span>筛选理由</span>
              <input
                value={row.reason}
                maxLength={600}
                placeholder={
                  row.status === 'exclude' ? '记录不符合哪条纳入标准' : '可填写判断依据或待查问题'
                }
                onChange={(e) => change({ reason: e.target.value })}
              />
            </label>
            {row.status === 'exclude' && !row.reason.trim() && (
              <p className="lyr-risk">建议补写排除理由，便于复核筛选过程。</p>
            )}
            {source && (
              <>
                <details className="lyr-meta">
                  <summary>
                    题录与摘要 · {source.provenance === 'local' ? '本机导入' : source.provenance}
                  </summary>
                  <p>{reference(source, review.style)}</p>
                  <p>{source.abstract || '没有提供摘要。'}</p>
                </details>
                <label className="lyr-check">
                  <input
                    type="checkbox"
                    checked={!!row.metadataChecked}
                    disabled={!source.title || recordState?.current === false}
                    onChange={(e) => change({ metadataChecked: e.target.checked ? Date.now() : undefined })}
                  />
                  <span>我已对照来源核查题名、作者、年份和出版信息。</span>
                </label>
              </>
            )}
          </div>
          <div className="lyr-field-list">
            {fieldOrder.map((field) => {
              const count = row.evidence.filter((e) => e.field === field).length
              return (
                <div key={field}>
                  <div className="row spread">
                    <label htmlFor={'lyr-field-' + field}>{fields[field]}</label>
                    <button
                      className="text-btn"
                      aria-label={fields[field] + '关联证据'}
                      onClick={() => record({ field })}
                    >
                      <Link2 size={14} />
                      {count ? count + ' 条 · 继续添加' : '关联证据'}
                    </button>
                  </div>
                  <textarea
                    className="input"
                    rows={field === 'finding' ? 4 : 2}
                    value={row.values[field]}
                    maxLength={5000}
                    id={'lyr-field-' + field}
                    onChange={(e) => change({ values: { ...row.values, [field]: e.target.value } })}
                    placeholder={
                      field === 'finding'
                        ? '用自己的话记录结果、数值、适用范围及不确定性。'
                        : '查到后填写，未报告的内容可留空。'
                    }
                  />
                </div>
              )
            })}
          </div>
        </section>
        <aside className="lyr-evidence">
          <div className="row spread">
            <strong>证据与回查 · {row.evidence.length}</strong>
            <button className="btn sm" onClick={() => void verifyRow()} disabled={!!pending}>
              <BookOpenCheck size={15} />
              回查原件
            </button>
          </div>
          <p className="lyr-caption">字段内容由你提取。摘要和个人笔记只作辅助，回查仅匹配文字与位置。</p>
          <ErrorLine message={error} />
          {pending && (
            <p className="row lyr-caption">
              <LoaderCircle size={16} className="spin" />
              {pending}
            </p>
          )}
          {recordState && (
            <div className={recordState.current ? 'lyr-good' : 'lyr-note'}>
              <p>{recordState.text}</p>
              {active && !recordState.current && source && (
                <>
                  <p>原快照　{reference(source, review.style)}</p>
                  <p>当前记录　{reference(active, review.style)}</p>
                  <button
                    className="text-btn"
                    onClick={() =>
                      change({
                        source: candidate(active).source,
                        label: active.title || active.doi || row.label,
                        metadataChecked: undefined,
                        evidence: row.evidence.map((item) => ({ ...item, checked: undefined })),
                      })
                    }
                  >
                    更新快照并重新核对
                  </button>
                </>
              )}
            </div>
          )}
          <button className="btn primary" onClick={() => record({ field: 'finding' })}>
            <Plus size={16} />
            添加原文证据
          </button>
          {row.evidence.map((item) => {
            const proof = check?.proofs.get(item.id)
            const confirmed = !!item.checked && haveClaim(row, item)
            return (
              <article className="lyr-proof" key={item.id}>
                <div className="row spread">
                  <strong>{fields[item.field]}</strong>
                  <button className="icon-btn" aria-label="移除这条摘录" onClick={() => confirm(item.id)}>
                    <Trash2 size={15} />
                  </button>
                </div>
                <p className="lyr-caption">
                  {item.title} · {location(item)}
                </p>
                <blockquote>{item.quote}</blockquote>
                <p className={proof?.verified ? 'success' : 'lyr-caption'}>
                  {proof?.verified && <CheckCircle2 size={14} />}{' '}
                  {proof?.text ||
                    (confirmed
                      ? '已人工确认，输出前会再次回查。'
                      : item.checked
                        ? '字段已变化，需要重新确认。'
                        : '待核对或辅助材料')}
                </p>
                <div className="row wrap">
                  <button className="text-btn" onClick={() => record({ field: item.field, item })}>
                    重新核对
                  </button>
                  {canOpen(item) && (
                    <button className="text-btn" onClick={() => original(item)}>
                      打开出处 <ArrowUpRight size={14} />
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </aside>
      </div>
      {capture && (
        <Capture
          api={api}
          row={row}
          initial={capture.field}
          editing={capture.item}
          add={attach}
          close={() => record(undefined)}
        />
      )}
      {deleting && (
        <Dialog
          title={deleting === 'row' ? '移除本条记录' : '移除摘录'}
          close={() => confirm(undefined)}
          footer={
            <>
              <button className="btn" onClick={() => confirm(undefined)}>
                取消
              </button>
              <button
                className="btn negative"
                onClick={() => {
                  if (deleting === 'row') remove()
                  else change({ evidence: row.evidence.filter((e) => e.id !== deleting) })
                  confirm(undefined)
                }}
              >
                确认移除
              </button>
            </>
          }
        >
          <p>
            将从这份综述移除{deleting === 'row' ? '记录、手填字段和关联摘录' : '所选摘录'}
            ，原题录、资料与知识库收藏保留。
          </p>
        </Dialog>
      )}
    </div>
  )
}
