import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Expand } from 'lucide-react'
import { IconButton, Spinner } from '../../ui/primitives'
import { TimelineOriginal } from '../TimelineOriginal'
import { VersionLines } from '../TimelineReview'
import { compareRevision, type Comparison } from '../timeline'
import type { TurnDiff, TurnMode } from './contracts'
import '../timeline.css'

type Props = { diff: TurnDiff; view: TurnMode | 'history' | 'current' | 'batch' }
const names = {
  history: ['本轮写入前', '本轮写入后'],
  batch: ['该批写入前', '该批写入后'],
  current: ['本轮写入后', '当前已保存'],
  revert: ['当前已保存', '退回后'],
  recover: ['当前已保存', '恢复后'],
} as const

/** The same bounded line windows as the file timeline. Long files and lines
 * remain inspectable without creating a DOM node for every line. */
export function TurnDifference({ diff, view }: Props) {
  const before = view === 'current' || view === 'revert' ? diff.after : diff.before
  const after = view === 'current' ? (diff.current ?? null) : view === 'revert' ? diff.before : diff.after
  const [value, set] = useState<Comparison>()
  const [error, fail] = useState('')
  const [index, pick] = useState(0)
  const [original, open] = useState<0 | 1>()
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        set(compareRevision(before, after ?? ''))
      } catch (e) {
        fail(e instanceof Error ? e.message : '无法比较该版本。')
      }
    }, 12)
    return () => clearTimeout(timer)
  }, [before, after])
  if (error)
    return (
      <p role="alert" className="lyc-turn-alert">
        {error}
      </p>
    )
  if (!value)
    return (
      <div className="lyc-turn-empty">
        <Spinner />
        正在比较版本…
      </div>
    )
  const block = value.blocks[index]
  const pieces = value.blocks.length
  const title = names[view]
  const pair = [before, after]
  const format = diff.formats
  const labels =
    view === 'current'
      ? [format?.after, format?.current]
      : view === 'revert'
        ? [format?.after, format?.before]
        : [format?.before, format?.after]
  const delta = block && (
    <span className="lyc-turn-count">
      <b>−{block.before.count}</b>
      <b>+{block.after.count}</b>
    </span>
  )
  return (
    <div className="lyc-turn-comparison">
      <div className="lyc-turn-navigation">
        {delta}
        {value.whole ? (
          <small>大文件按完整版本逐页显示</small>
        ) : pieces > 1 ? (
          <div>
            <IconButton
              icon={ArrowUp}
              size={15}
              label="上一处差异"
              disabled={!index}
              onClick={() => pick(index - 1)}
            />
            <span>
              片段 {index + 1} / {pieces}
            </span>
            <IconButton
              icon={ArrowDown}
              size={15}
              label="下一处差异"
              disabled={index === pieces - 1}
              onClick={() => pick(index + 1)}
            />
          </div>
        ) : (
          <small>
            {before === null
              ? '新增文件'
              : after === null
                ? '移除文件'
                : pieces
                  ? '1 处差异'
                  : '规范化后的文本相同'}
          </small>
        )}
      </div>
      <div className="lyc-time-pair">
        {([0, 1] as const).map((i) => {
          const text = pair[i]
          const side = i === 0 ? 'before' : 'after'
          const region = block?.[side]
          return (
            <section key={i}>
              <header>
                <b>{title[i]}</b>
                {text !== null && (
                  <button
                    type="button"
                    className="text-btn"
                    aria-label={'查看' + title[i] + '原文'}
                    onClick={() => open(i)}
                  >
                    <Expand size={13} />
                    原文
                  </button>
                )}
              </header>
              {labels[i] && <small className="lyc-turn-format">{labels[i]}</small>}
              {text === null ? (
                <p className="lyc-turn-absent">
                  {view === 'revert'
                    ? '从项目收回，副本保留在本机记录中。'
                    : view === 'recover'
                      ? '将从备份放回此文件。'
                      : '此时没有这个文件。'}
                </p>
              ) : !text ? (
                <p className="lyc-turn-absent">空文件</p>
              ) : region ? (
                <VersionLines key={index} text={text} side={side} region={region} full />
              ) : (
                <p className="lyc-turn-absent">没有可逐行显示的差异，可打开原文。</p>
              )}
            </section>
          )
        })}
      </div>
      {original !== undefined && (
        <TimelineOriginal
          title={diff.path}
          heading={title[original] + '原文'}
          diff={{ source: pair[original] ?? '', current: null, blocks: [], whole: false }}
          close={() => open(undefined)}
        />
      )}
    </div>
  )
}
