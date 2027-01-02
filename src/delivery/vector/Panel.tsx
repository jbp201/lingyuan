import { useMemo, useState } from 'react'
import { Clipboard, Repeat2, ScanLine, FilePenLine } from 'lucide-react'
import { copyText } from '../../core/clipboard'
import { toast, warn } from '../../core/app'
import { inspect, type Review, type Spot } from './audit'
import { Frames, Live, type Measurement } from './Frames'
import type { Motion } from './player'
import { limit, stamp, type Range } from './time'
import './inspect.css'

type Props = {
  root: SVGSVGElement
  text: string
  motion?: Motion
  animated: boolean
  playing: boolean
  loop: boolean
  range: Range
  change: (window: Range, loop: boolean) => void
  jump: (n: number) => void
  source: (spot?: Spot) => void
  revise?: (message: string) => void
}
function brief(review: Review, range: Range, measure?: Measurement) {
  const notes = review.items.slice(0, 6).map(
    (i) =>
      (i.spot ? '第 ' + i.spot.line + ' 行' : '') +
      {
        missing: '检查本地引用是否有效',
        repeat: '检查重复 id 与对应引用',
        event: '检查是否需要自动开始',
        time: '检查过渡时长是否为零',
        position: '核对缩放前后的位置，把定位和缩放放在不同的组里',
      }[i.type],
  )
  return [
    '请核对这份 SVG，在原图基础上修订副本。保留画布尺寸和无关内容，不引入脚本或外部资源。',
    measure
      ? '本机在 ' +
        stamp(range.start) +
        ' 至 ' +
        stamp(range.end) +
        ' 秒取了四帧。' +
        (measure.changed === undefined
          ? '自动对照不可用。'
          : measure.changed
            ? '可见区域的图形几何或样式有变化。'
            : '未测到图形变化，请结合动作时机核对。')
      : '',
    ...Array.from(new Set(notes)),
    '这些是本机观察线索，不能代替实际播放效果。若没有明确修改要求，请先向我确认。',
  ]
    .filter(Boolean)
    .join('\n')
}

export default function Panel({
  root,
  text,
  motion,
  animated,
  playing,
  loop,
  range,
  change,
  jump,
  source,
  revise,
}: Props) {
  const review = useMemo(() => inspect(root, text), [root, text])
  const [start, a] = useState(stamp(range.start))
  const [end, b] = useState(stamp(range.end))
  const [serial, next] = useState(0)
  const [measurement, report] = useState<Measurement>()
  const token = [serial, range.start, range.end].join('/')
  const live = measurement?.key === token ? measurement : undefined
  const small = useMemo(
    () => !review.limited && text.length <= 200000 && root.querySelectorAll('*').length <= 1800,
    [review, root, text.length],
  )
  const samples = !!motion && small
  const from = Number(start),
    to = Number(end)
  const valid = start.trim() && end.trim() && from >= 0 && to <= limit && to - from >= 0.0099999
  const changed = from !== range.start || to !== range.end
  function apply(repeat: boolean) {
    if (!valid) return
    next((n) => n + 1)
    change({ start: from, end: to }, repeat)
  }
  const message = brief(review, range, live)
  return (
    <section className="ly-vfx" aria-label="本机检查">
      {motion && (
        <>
          <div className="ly-vfx-range">
            <label>
              从{' '}
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step=".01"
                max={limit}
                value={start}
                aria-label="区间开始秒数"
                onChange={(e) => a(e.target.value)}
              />
            </label>
            <label>
              到{' '}
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step=".01"
                max={limit}
                value={end}
                aria-label="区间结束秒数"
                onChange={(e) => b(e.target.value)}
              />{' '}
              秒
            </label>
            <button type="button" className="btn sm" disabled={!valid} onClick={() => apply(false)}>
              <ScanLine size={15} />
              取样
            </button>

            <button
              type="button"
              className="btn sm"
              aria-pressed={loop}
              disabled={!valid && !loop}
              onClick={() => (loop ? change(range, false) : apply(true))}
            >
              <Repeat2 size={15} />
              {loop ? '结束循环' : '循环此段'}
            </button>
          </div>
          {!valid ? (
            <small role="alert">请在 0 到 3600 秒间选取至少 0.01 秒。</small>
          ) : (
            changed && <small>下方仍为上次结果。点「取样」更新区间。</small>
          )}
          {samples ? (
            <>
              <Frames key={token} token={token} root={root} range={range} select={jump} report={report} />
              <div className="ly-vfx-report">
                <b>
                  {live
                    ? live.changed === undefined
                      ? '取样无法自动对照'
                      : live.changed
                        ? '区间内测到变化'
                        : '四帧未测到变化'
                    : '正在本机取样…'}
                </b>
                <Live motion={motion} playing={playing} token={token} />
              </div>
              <small>
                点画面暂停到该时点。只比较视区内图形的几何和样式。滤镜、遮挡及采样间的动作需目视核对。
              </small>
            </>
          ) : (
            <small>图形较多，未同时打开四帧。可在主画面逐帧核对。</small>
          )}
        </>
      )}
      {animated && !motion && <small>当前使用图片模式，无法控制时间或完成播放核对。预览不执行脚本。</small>}
      {!animated && <small>未识别到常用的原生或 CSS 动画声明。静态图无需处理。</small>}
      {review.total > 0 ? (
        <div className="ly-vfx-issues">
          <b>
            {review.total} 处请核对
            {review.total > review.items.length ? '，显示前 ' + review.items.length + ' 处' : ''}
          </b>

          {review.items.map((item, i) => (
            <div key={i}>
              <button type="button" className="text-btn" onClick={() => source(item.spot)}>
                {item.spot ? '第 ' + item.spot.line + ' 行' : '查看源码'}
              </button>
              <span>
                <b>{item.label}</b>　{item.note}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <small>
          {review.limited ? '图形过多，已跳过结构检查。' : '常见引用、定位和动画设置未见明显异常。'}
        </small>
      )}
      <div className="ly-vfx-draft">
        <button
          type="button"
          className="text-btn"
          onClick={() =>
            void copyText(message)
              .then(() => toast('已复制修改提示。'))
              .catch(warn)
          }
        >
          <Clipboard size={15} />
          复制修改提示
        </button>
        {revise && (
          <button type="button" className="btn sm" onClick={() => revise(message)}>
            <FilePenLine size={15} />
            带回草稿核对
          </button>
        )}
      </div>
      {revise && <small>下一步可改要求、选择源码。只放入本机草稿，不自动发送。</small>}
    </section>
  )
}
