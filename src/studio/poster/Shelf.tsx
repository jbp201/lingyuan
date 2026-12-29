import { useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpenCheck,
  Copy,
  FileJson,
  FolderOpen,
  GalleryVerticalEnd,
  LayoutTemplate,
  Plus,
  Trash2,
} from 'lucide-react'
import { Button, Dialog } from '../shared'
import { example } from './model'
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

export function Welcome({
  entries,
  paperId,
  open,
  read,
  title,
  source,
  shelf,
  materials,
}: Props & { title: string; source: () => void; shelf: () => void; materials: number }) {
  const plan = useMemo(() => compose(example()), [])
  return (
    <div className="lypo-welcome">
      <div className="lypo-intro">
        <section>
          <span className="lypo-kicker">A0　/　A1　　 学术展板</span>
          <h2>用一张海报讲清研究</h2>
          <p>从《{title || '当前文稿'}》挑选原文、插图和数据。海报独立保存，原稿保持不变。</p>
          <div className="lypo-start">
            <Button tone="primary" icon={BookOpenCheck} disabled={!materials} onClick={source}>
              从论文选材
            </Button>
            <Button tone="outline" icon={Plus} onClick={() => open({ kind: 'blank' })}>
              空白海报
            </Button>
          </div>
          {!materials && (
            <small>当前没有可用正文。可从空白海报开始，添加文字、图片或工作簿中的图表。</small>
          )}
          <div className="lypo-launch-links">
            <Button icon={FolderOpen} onClick={shelf}>
              本机海报{entries.length ? ' ' + entries.length : ''}
            </Button>
            <SourceButton read={read} />
          </div>
          {!!entries.length && (
            <div className="lypo-recent">
              <small>最近保存</small>
              {entries.slice(0, 3).map((e) => (
                <Card
                  key={e.id}
                  entry={e}
                  here={e.paper === paperId}
                  open={() => open({ kind: 'entry', entry: e })}
                />
              ))}
            </div>
          )}
        </section>
        <button className="lypo-sample" aria-label="试用演练样张" onClick={() => open({ kind: 'demo' })}>
          <div>
            <Sheet plan={plan} />
          </div>
          <strong>
            试用演练样张 <ArrowUpRight size={16} />
          </strong>
          <small>模拟数据 · 可编辑图表和流程</small>
        </button>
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
          <Button tone="outline" icon={GalleryVerticalEnd} onClick={() => open({ kind: 'demo' })}>
            演练样张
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
