import { useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpenCheck,
  Copy,
  FileJson,
  GalleryVerticalEnd,
  LayoutTemplate,
  Plus,
  Trash2,
} from 'lucide-react'
import { Button, Dialog } from '../shared'
import { example, sizeOf, type Poster } from './model'
import { ExampleHelp } from '../ExampleHelp'
import { compose } from './layout'
import type { Entry } from './archive'
import { Sheet } from './Preview'

type Target = { kind: 'entry'; entry: Entry } | { kind: 'blank' | 'demo' | 'template' | 'close' }
interface Props {
  entries: Entry[]
  paperId: string
  open: (target: Target) => void
  read: (file: File) => void
}
function SourceButton({ read }: { read: (file: File) => void }) {
  const pick = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={pick}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="选择海报源文件"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) read(file)
        }}
      />
      <Button icon={FileJson} onClick={() => pick.current?.click()}>
        导入源文件
      </Button>
    </>
  )
}
function Card({
  entry,
  here,
  active,
  open,
  remove,
}: {
  entry: Entry
  here: boolean
  active?: boolean
  open: () => void
  remove?: () => void
}) {
  return (
    <div className="lypo-card">
      <button disabled={active} onClick={open}>
        <GalleryVerticalEnd size={18} />
        <span>
          <strong>{entry.alias || entry.title}</strong>
          <small>
            {active ? '编辑中 · ' : here ? '本稿 · ' : ''}
            {entry.caption} ·{' '}
            {new Date(entry.updated).toLocaleString(undefined, {
              month: 'numeric',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </small>
        </span>
        {!active && <ArrowUpRight size={16} />}
      </button>
      {remove && <Button icon={Trash2} label={'删除 ' + (entry.alias || entry.title)} onClick={remove} />}
    </div>
  )
}

type Stock = Pick<Poster, 'format' | 'direction'>

function DemoCard({ open }: Pick<Props, 'open'>) {
  const plan = useMemo(() => compose(example()), [])
  return (
    <button
      type="button"
      className="lypo-sample"
      aria-label="试用演练样张"
      onClick={() => open({ kind: 'demo' })}
    >
      <div>
        <Sheet plan={plan} />
      </div>
      <span>
        <strong>
          试用演练样张 <ArrowUpRight size={15} />
        </strong>
        <small>使用模拟记录，可编辑图表与流程。</small>
      </span>
    </button>
  )
}

function StockIcon({ width, height, columns }: ReturnType<typeof sizeOf>) {
  const w = (width * 134) / 1189,
    h = (height * 134) / 1189
  return (
    <svg viewBox="0 0 150 150" aria-hidden="true">
      <g transform={`translate(${(150 - w) / 2} ${(150 - h) / 2})`}>
        <rect width={w} height={h} fill="var(--x-base)" stroke="currentColor" strokeWidth={1.5} rx={2} />
        <rect x={w * 0.075} y={h * 0.075} width={w * 0.85} height={h * 0.156} fill="currentColor" rx={1} />
        {Array.from({ length: columns }, (_, i) => (
          <rect
            key={i}
            x={w * (0.075 + (i * 0.89) / columns)}
            y={h * 0.296}
            width={w * (0.89 / columns - 0.04)}
            height={h * 0.625}
            fill="currentColor"
            opacity={0.18}
            rx={1}
          />
        ))}
      </g>
    </svg>
  )
}

export function Welcome({
  entries,
  paperId,
  open,
  read,
  title,
  source,
  materials,
  layout,
  configure,
}: Props & {
  title: string
  source: () => void
  materials: number
  layout: Poster
  configure: (stock: Stock) => void
}) {
  return (
    <div className="lypo-welcome">
      <div className="lypo-intro">
        <section>
          <div className="lypo-brief">
            <h2>新建海报</h2>
            {materials > 0 && (
              <p title={title}>
                {title || '当前文稿'} · 可选 {materials} 项素材
              </p>
            )}
          </div>
          <div className="lypo-papers" role="group" aria-label="选择海报纸型">
            {(['A1', 'A0'] as const).flatMap((format) =>
              (['portrait', 'landscape'] as const).map((direction) => {
                const paper = sizeOf({ ...layout, format, direction })
                const name = format + ' ' + (direction === 'portrait' ? '竖版' : '横版')
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={layout.format === format && layout.direction === direction}
                    onClick={() => configure({ format, direction })}
                  >
                    <StockIcon {...paper} />
                    <span>
                      <strong>{name}</strong>
                      <small>
                        {paper.width} × {paper.height} mm
                      </small>
                    </span>
                  </button>
                )
              }),
            )}
          </div>
          <div className="lypo-start">
            {materials > 0 && (
              <Button tone="primary" icon={BookOpenCheck} onClick={source}>
                从论文选材
              </Button>
            )}
            <Button
              tone={materials ? 'outline' : 'primary'}
              icon={Plus}
              onClick={() => open({ kind: 'blank' })}
            >
              空白海报
            </Button>
            <SourceButton read={read} />
          </div>
        </section>
        {entries.length > 0 && (
          <section>
            <strong>最近保存</strong>
            <div className="lypo-recent">
              {entries.slice(0, 4).map((e) => (
                <Card
                  key={e.id}
                  entry={e}
                  here={e.paper === paperId}
                  open={() => open({ kind: 'entry', entry: e })}
                />
              ))}
            </div>
          </section>
        )}
        <ExampleHelp>
          <p>海报独立于文稿保存。打开已有海报时使用其原来版式。可在「校对导出」中另存源文件。</p>
          {!materials && <p>当前文稿没有可选正文。可从空白海报添加文字、图片和工作簿图表。</p>}
          <DemoCard open={open} />
        </ExampleHelp>
      </div>
    </div>
  )
}

interface ShelfProps extends Props {
  active?: string
  editing: boolean
  busy: string
  error: string
  close: () => void
  copy: () => void
  remove: (entry: Entry) => void
}
export function Shelf({
  entries,
  paperId,
  active,
  open,
  read,
  editing,
  busy,
  error,
  close,
  copy,
  remove,
}: ShelfProps) {
  const [query, search] = useState('')
  const [only, narrow] = useState(false)
  const [limit, more] = useState(24)
  const shown = entries.filter(
    (e) =>
      (!only || e.paper === paperId) &&
      [e.title, e.alias].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <Dialog
      title="本机海报"
      onClose={close}
      footer={
        <>
          {busy ? (
            <small role="status">{busy}</small>
          ) : (
            <>
              <SourceButton read={read} />
              {editing && (
                <Button icon={Copy} tone="primary" onClick={copy}>
                  另存本机副本
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="lydf-stack" inert={!!busy}>
        {error && (
          <p className="lyx-error" role="alert">
            {error}
          </p>
        )}
        <div className="lyx-wrap">
          <Button tone="outline" icon={Plus} onClick={() => open({ kind: 'blank' })}>
            空白海报
          </Button>
          {editing && (
            <Button tone="outline" icon={LayoutTemplate} onClick={() => open({ kind: 'template' })}>
              仅复用当前版式
            </Button>
          )}
        </div>
        <small>
          保存在当前账号和设备。海报独立于文稿及作品包。换设备前可在「校对导出」中备份 JSON 源文件。
        </small>
        {!!entries.length && (
          <>
            <input
              type="search"
              aria-label="查找本机海报"
              value={query}
              onChange={(e) => {
                search(e.target.value)
                more(24)
              }}
              placeholder="按海报标题查找"
            />
            <label className="lyx-check">
              <input
                type="checkbox"
                checked={only}
                onChange={(e) => {
                  narrow(e.target.checked)
                  more(24)
                }}
              />
              仅列出从当前文稿创建的海报
            </label>
          </>
        )}
        <div className="lypo-recent">
          {shown.slice(0, limit).map((e) => (
            <Card
              key={e.id}
              entry={e}
              active={active === e.id}
              here={e.paper === paperId}
              open={() => open({ kind: 'entry', entry: e })}
              remove={active === e.id ? undefined : () => remove(e)}
            />
          ))}
          {shown.length > limit && <Button onClick={() => more(limit + 24)}>继续显示</Button>}
          {!shown.length && (
            <p className="lyx-muted">
              {entries.length ? '没有符合条件的海报。' : '还没有保存在本机的海报。'}
            </p>
          )}
        </div>
        <ExampleHelp>
          <Button tone="outline" icon={GalleryVerticalEnd} onClick={() => open({ kind: 'demo' })}>
            演练样张
          </Button>
        </ExampleHelp>
        {editing && (
          <small>
            复用版式只保留尺寸、色彩、分栏、字号、刊头样式和编号设置。标题从当前论文读取，重新选择内容。
          </small>
        )}
      </div>
    </Dialog>
  )
}

export type { Target }
