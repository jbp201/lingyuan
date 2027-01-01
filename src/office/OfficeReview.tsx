import { lazy, Suspense, useState } from 'react'
import { ChevronLeft, ChevronRight, Expand } from 'lucide-react'
import type { Approval } from '../core/types'
import { scope } from '../core/app'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import { approveMarks, needsMarkReview, readReview, type Review, type TextChange } from './inspection'
import type { Deck } from '../studio/model'
import './office-review.css'

const Canvas = lazy(() => import('../studio/slides/Canvas').then((m) => ({ default: m.Canvas })))
const Patch = lazy(() => import('../ui/ProjectPatch'))

function Words({ before, after, result }: TextChange) {
  return (
    <div className="ly-change-copy">
      <section>
        <strong>修改前</strong>
        <p>{before || '（空白）'}</p>
      </section>
      <section>
        <strong>修改后</strong>
        <p>{after || '（清空）'}</p>
        {result && <small>{result}</small>}
      </section>
    </div>
  )
}

function Face({
  deck,
  index,
  title,
  open,
}: {
  deck: Deck
  index: number
  title: string
  open: () => void
}) {
  return (
    <button
      type="button"
      className="ly-review-slide"
      onClick={open}
      aria-label={'放大' + title + '第 ' + (index + 1) + ' 页'}
    >
      <small>
        {title} · 第 {index + 1} 页<Expand size={14} />
      </small>
      <span>
        <Suspense fallback={<Spinner />}>
          <Canvas deck={deck} page={index} />
        </Suspense>
      </span>
    </button>
  )
}
function Pages({ review, index }: { review: Extract<Review, { kind: 'slides' }>; index: number }) {
  const [side, setSide] = useState<'before' | 'after'>('after')
  const [large, enlarge] = useState<'before' | 'after'>()
  const { from, to } = review.pages[index]
  const old = from != null ? review.before.slides[from] : undefined
  const fresh = to != null ? review.after.slides[to] : undefined
  const big = large === 'before' ? from : to
  const label = large === 'before' ? '修改前' : '修订副本'
  return (
    <>
      {from != null && to != null && (
        <div className="switch-tabs ly-review-side" role="group" aria-label="对照预览">
          <button
            aria-pressed={side === 'before'}
            data-active={side === 'before'}
            onClick={() => setSide('before')}
          >
            原件
          </button>
          <button
            aria-pressed={side === 'after'}
            data-active={side === 'after'}
            onClick={() => setSide('after')}
          >
            修订副本
          </button>
        </div>
      )}
      <div className="ly-slide-pair" data-side={side} data-compare={from != null && to != null}>
        {from != null && (
          <Face deck={review.before} index={from} title="原件" open={() => enlarge('before')} />
        )}
        {to != null && (
          <Face deck={review.after} index={to} title="修订副本" open={() => enlarge('after')} />
        )}
      </div>
      {review.notes && (old?.notes || '') !== (fresh?.notes || '') && (
        <details className="ly-note-difference">
          <summary>讲者备注有变化</summary>
          <Words label="讲者备注" before={old?.notes || ''} after={fresh?.notes || ''} />
        </details>
      )}
      {large && big != null && (
        <Modal
          title={label + ' · 第 ' + (big + 1) + ' 页'}
          close={() => enlarge(undefined)}
          extra="ly-large-revision"
          wide
          foot={
            from != null && to != null ? (
              <div className="switch-tabs">
                <button data-active={large === 'before'} onClick={() => enlarge('before')}>
                  看原件
                </button>
                <button data-active={large === 'after'} onClick={() => enlarge('after')}>
                  看副本
                </button>
              </div>
            ) : undefined
          }
        >
          <Suspense fallback={<Spinner />}>
            <Canvas deck={review[large]} page={big} />
          </Suspense>
        </Modal>
      )}
    </>
  )
}

export default function OfficeReview({ request }: { request: Approval }) {
  const review = readReview(scope(), request.runId, request.id)
  const [index, pick] = useState(0)
  const [detail, expand] = useState(false)
  if (!review) return <pre>{request.detail}</pre>
  const choices = review.kind === 'slides' ? review.pages : review.rows
  const current = choices[index]
  if (!current) return <pre>{request.detail}</pre>
  const impact = review.kind === 'sheet' ? review.impact : undefined
  return (
    <div className="ly-office-review">
      {impact && (impact.errors > 0 || impact.incomplete) && (
        <section className="ly-mark-review">
          {!!impact.errors && (
            <>
              <strong>修改后有 {impact.errors} 个原有公式出现错误</strong>
              <ol>
                {impact.rows.map((point, i) => (
                  <li key={i}>
                    第 {point.sheet} 表 · {point.cell}　<b>{point.code}</b>
                    {point.code === '#DIV/0!' ? '　请核对分母或样本数' : ''}
                  </li>
                ))}
              </ol>
              {impact.errors > impact.rows.length && <small>仅列前 {impact.rows.length} 处。</small>}
              <small>这些格的公式没有改动。请核对输入值，需要调整时可拒绝并附上反馈。</small>
            </>
          )}
          {impact.incomplete && <p>已达到自动核对上限，检查范围不完整。保存后请在作品卡上单独检查导出。</p>}
        </section>
      )}
      {review.kind === 'document' && !!review.marks?.length && (
        <section className="ly-mark-review">
          <strong>核对引文、脚注与插图</strong>
          <ol>
            {review.marks.map((mark, i) => (
              <li key={i}>
                <b>{mark.removed ? '减少' : '增加'}</b> {mark.label}
                <small>
                  原稿 {mark.before} → 副本 {mark.after}
                </small>
              </li>
            ))}
          </ol>
          <label>
            <input
              type="checkbox"
              key={request.runId + ':' + request.id}
              defaultChecked={!needsMarkReview(review)}
              onChange={(e) => {
                if (e.nativeEvent.isTrusted && readReview(scope(), request.runId, request.id) === review)
                  approveMarks(review, e.currentTarget.checked)
                else e.currentTarget.checked = !needsMarkReview(review)
              }}
            />
            我已核对，同意以上标记变动仅用于这份副本
          </label>
        </section>
      )}
      <div className="ly-revision-nav">
        {choices.length === 1 ? (
          <strong>{current.label}</strong>
        ) : (
          <>
            <IconButton
              label="上一处修改"
              icon={ChevronLeft}
              disabled={!index}
              onClick={() => pick(index - 1)}
            />
            <select aria-label="查看修改项" value={index} onChange={(e) => pick(Number(e.target.value))}>
              {choices.map((x, i) => (
                <option value={i} key={i}>
                  {i + 1} / {choices.length}　{x.label}
                  {'from' in x && x.from != null ? ' · 原第 ' + (x.from + 1) + ' 页' : ''}
                  {'to' in x && x.to != null ? ' → 第 ' + (x.to + 1) + ' 页' : ''}
                </option>
              ))}
            </select>
            <IconButton
              label="下一处修改"
              icon={ChevronRight}
              disabled={index === choices.length - 1}
              onClick={() => pick(index + 1)}
            />
          </>
        )}
      </div>
      {review.kind === 'slides' ? (
        <Pages key={index} review={review} index={index} />
      ) : (
        <Words {...review.rows[index]} />
      )}
      <details className="ly-revision-raw" onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>查看全部文字差异</summary>
        {detail &&
          request.detail &&
          (review.kind === 'sheet' ? (
            <pre>{request.detail}</pre>
          ) : (
            <Suspense fallback={<pre>{request.detail}</pre>}>
              <Patch text={request.detail} />
            </Suspense>
          ))}
      </details>
    </div>
  )
}
