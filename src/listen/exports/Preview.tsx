import { useEffect, useMemo, useState, useRef } from 'react'
import { AlertTriangle, ChevronLeft, ChevronRight, FileJson, ShieldCheck } from 'lucide-react'
import { IconButton } from '../../ui/primitives'
import { span } from './time'
import { category, type Delivery, type Plan } from './plan'
import { subtitle, subtitleText } from './subtitle'
import { columns } from './table'
import { cueTitle, intro, minutes, plainText } from './text'

const pageSize = 5
function TranscriptBody({ data, first }: { data: Delivery; first: number }) {
  const sections = useMemo(() => {
    if (data.product !== 'minutes') return [{ title: '', entries: data.rows, offset: 0 }]
    let offset = 0
    return minutes(data).map((group) => {
      const item = { ...group, offset }
      offset += group.entries.length
      return item
    })
  }, [data])
  return (
    <article className="lyce-paper">
      {!first && (
        <>
          <h3>{data.title}</h3>
          <p>{intro(data)}</p>
        </>
      )}
      {sections.map(({ offset, title, entries }) => {
        const start = Math.max(0, first - offset),
          end = Math.min(entries.length, first + pageSize - offset)
        if (end <= start) return null
        return (
          <section key={title}>
            {title && (
              <h4>
                {title}　{entries.length} 项
              </h4>
            )}
            {entries.slice(start, end).map((row, i) => (
              <div key={i}>
                <small>
                  {title ? `${start + i + 1}　` : ''}
                  {cueTitle(data, row)}
                </small>
                <p>{row.text}</p>
                {row.owner && <small>负责人　{row.owner}</small>}
                {row.due && <small>期限　{row.due}</small>}
                {row.note && <small>个人备注　{row.note}</small>}
              </div>
            ))}
          </section>
        )
      })}
    </article>
  )
}
function TableBody({ data, first }: { data: Delivery; first: number }) {
  const fields = columns(data)
  return (
    <table className="lyce-grid">
      <thead>
        <tr>
          {fields.map((field) => (
            <th key={field.name}>{field.name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.rows.slice(first, first + pageSize).map((row, i) => (
          <tr key={i}>
            {fields.map((field) => (
              <td key={field.name} data-title={field.name}>
                {field.get(row, i + first)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
function PublicPreview({ data }: { data: Delivery }) {
  const [page, show] = useState(0)
  useEffect(() => show(0), [data])
  const last = Math.max(0, Math.ceil(data.count / pageSize) - 1)
  const now = Math.min(last, page)
  const from = now * pageSize
  const name = category(data.product)
  return (
    <>
      <div className="lyce-row">
        <strong className="lyce-grow">交付内容预览</strong>
        {!!last && (
          <>
            <IconButton
              label="上一组预览"
              disabled={!now}
              icon={ChevronLeft}
              onClick={() => show(now - 1)}
            />
            <small>
              {from + 1}–{Math.min(data.count, from + pageSize)} / {data.count}
            </small>
            <IconButton
              label="下一组预览"
              disabled={now === last}
              icon={ChevronRight}
              onClick={() => show(now + 1)}
            />
          </>
        )}
      </div>
      <div key={from} className="lyce-sample" role="region" aria-label="交付预览" tabIndex={0}>
        {name === 'word' ? (
          <TranscriptBody data={data} first={from} />
        ) : name === 'excel' ? (
          <TableBody data={data} first={from} />
        ) : (
          <pre>{plainText(data, pageSize, from)}</pre>
        )}
      </div>
      {name === 'word' && (
        <small>
          展示导出内容。页码和换页由 Word 排版。
          {data.product === 'minutes' ? '行动项会排为可编辑表格。' : ''}
        </small>
      )}
      {name === 'excel' && (
        <small>
          {data.product === 'actions' ? '跟进状态可在 Excel 中下拉选择。' : '保留空段以便补齐文字。'}
        </small>
      )}
    </>
  )
}

function CaptionCard({ data, index, go }: { data: Delivery; index: number; go: (value: number) => void }) {
  const [raw, mode] = useState(false)
  const [draft, write] = useState<string>()
  const cue = data.rows[index]
  const vtt = data.product === 'vtt'
  const first = Math.floor(index / pageSize) * pageSize
  const lines = subtitleText(cue, vtt, data.wrap).lines
  function jump() {
    if (draft === undefined) return
    const value = Number(draft)
    write(undefined)
    if (Number.isInteger(value) && value >= 1 && value <= data.count) go(value - 1)
  }
  return (
    <>
      <div className="lyce-row lyce-card-head">
        <div className="lyce-options" role="group" aria-label="字幕预览方式">
          <button type="button" aria-pressed={!raw} onClick={() => mode(false)}>
            字幕
          </button>
          <button type="button" aria-pressed={raw} onClick={() => mode(true)}>
            文件
          </button>
        </div>
        <div className="lyce-grow" />
        <IconButton
          label="上一条字幕"
          disabled={raw ? first === 0 : index === 0}
          icon={ChevronLeft}
          onClick={() => go(raw ? first - pageSize : index - 1)}
        />
        <input
          type="text"
          inputMode="numeric"
          aria-label="预览字幕序号"
          maxLength={5}
          value={draft ?? String(index + 1)}
          onChange={(e) => write(e.target.value)}
          onBlur={jump}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) jump()
          }}
        />
        <small>/ {data.count}</small>
        <IconButton
          label="下一条字幕"
          icon={ChevronRight}
          disabled={raw ? first + pageSize >= data.count : index >= data.count - 1}
          onClick={() => go(raw ? first + pageSize : index + 1)}
        />
      </div>
      {raw ? (
        <div key={first} role="region" aria-label="交付预览" className="lyce-sample" tabIndex={0}>
          <pre>{subtitle(data, pageSize, first)}</pre>
        </div>
      ) : (
        <>
          <div className="lyce-frame" role="region" aria-label="交付预览">
            <div className="lyce-row">
              <time>{span(cue.start, cue.end)}</time>
              <span>{((cue.end - cue.start) / 1000).toFixed(3)} 秒</span>
            </div>
            <div className="lyce-caption-text" key={index} tabIndex={0}>
              {vtt && cue.speaker && <small>发言人标签 · {cue.speaker}</small>}
              <p>{lines.join('\n')}</p>
            </div>
            {data.count > 1 && (
              <input
                type="range"
                value={index + 1}
                min={1}
                max={data.count}
                step={1}
                aria-label="浏览字幕"
                onChange={(e) => go(+e.target.value - 1)}
              />
            )}
          </div>
          <small>仅示意本段文字和时间，实际换行随播放器变化。</small>
        </>
      )}
    </>
  )
}
export function Preview({ value }: { value: Plan }) {
  const copy = value.kind === 'copy'
  const [at, locate] = useState(0)
  const [epoch, refresh] = useState(0)
  const captions = value.product === 'srt' || value.product === 'vtt'
  const host = useRef<HTMLDivElement>(null)
  const checks = useRef<HTMLDivElement>(null)
  useEffect(() => locate(0), [value])
  function go(values: number[]) {
    locate(values.find((i) => i > at) ?? values[0])
    refresh((n) => n + 1)
    host.current?.parentElement?.scrollTo(0, 0)
    host.current?.scrollIntoView({ block: 'start' })
  }
  return (
    <div className="lyce-preview" ref={host}>
      <div className="lyce-summary">
        <span>
          <b>{value.count.toLocaleString()}</b> 段
          {value.matching > value.count && <small>　已略 {value.matching - value.count} 段</small>}
        </span>
        {!!value.count && <small>{span(value.start, value.end)}</small>}
        {!!value.warnings.length && (
          <button
            type="button"
            className="lyce-alert-link"
            onClick={() => checks.current?.scrollIntoView({ block: 'nearest' })}
          >
            <AlertTriangle size={14} />
            {value.warnings.length} 项提醒
          </button>
        )}
      </div>
      {(value.product === 'srt' || value.product === 'vtt') && value.offset !== 0 && (
        <small>上方为原时间。字幕从首段归零，后续间隔保留。</small>
      )}
      {copy ? (
        <div className="lyce-copy">
          <FileJson size={25} />
          <strong>可继续编辑的文字稿</strong>
          <p>
            保留选定范围内的全部字段，包括原题名、媒体文件名、时间、发言人、负责人、期限、标记、识别分数及个人备注。
          </p>
          <p>保留原始总时长和时间位置，不应用代号或文字替换。导入时会生成新的文字稿与片段编号。</p>
          <small>仅包含文字稿数据，音频请单独保管。</small>
        </div>
      ) : captions ? (
        <CaptionCard key={epoch} data={value} index={Math.min(at, value.count - 1)} go={locate} />
      ) : (
        <PublicPreview data={value} />
      )}
      {!!value.warnings.length && (
        <div className="lyce-checks" ref={checks}>
          <div className="lyce-row">
            <AlertTriangle size={15} />
            交付前核对
          </div>
          {value.warnings.map((item) => (
            <div key={item.message} className="lyce-issue">
              {captions && item.positions?.length ? (
                <button type="button" onClick={() => go(item.positions!)}>
                  {item.count?.toLocaleString()} {item.message}　
                  {item.positions.length > 1 ? '逐条查看' : '定位'}
                </button>
              ) : (
                <span>
                  {item.count?.toLocaleString()} {item.message}
                </span>
              )}
              {!!item.lines?.length && (
                <small>
                  原稿第 {item.lines.join('、')} 段{(item.count ?? 0) > item.lines.length ? '等' : ''}
                </small>
              )}
            </div>
          ))}
        </div>
      )}
      {!copy && (
        <div className="lyce-privacy">
          <ShieldCheck size={16} />
          <span>正文和手填标题也可能含有姓名、单位或联系方式。请检查后再分享。</span>
        </div>
      )}
    </div>
  )
}
