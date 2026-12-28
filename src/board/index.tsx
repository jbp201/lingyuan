import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Copy,
  FileUp,
  LayoutTemplate,
  LoaderCircle,
  Plus,
  Search,
  Sparkles,
  TextQuote,
  Trash2,
  X,
} from 'lucide-react'
import type { BoardData, BoardProps, BoardRequest, BoardSummary } from './contracts'
import { Preview } from './Art'
import { Builder, type InputMode } from './Builder'
import { Editor } from './Editor'
import { boardEvent, createBoard, deleteBoard, listBoards, loadBoard } from './library'
import { errorText, layouts } from './model'
import { palettes } from './palette'
import { clean, importText } from './parse'
import { BoardSession } from './session'
import { template, templates } from './templates'
import { Dialog, ToolButton } from './ui'
import './board.css'

export type { BoardProps, BoardRequest, BoardSummary, BoardData } from './contracts'
export default function Board(api: BoardProps) {
  return <BoardRoot key={api.scope} api={api} />
}

function documentFrom(request: BoardRequest) {
  const data = request.text ? importText(request.text) : template(request.template || 'blank')
  const title = request.title && clean(request.title).slice(0, 120)
  return title ? { ...data, title } : data
}

function BoardRoot({ api }: { api: BoardProps }) {
  const { scope, request } = api
  const [current, open] = useState<BoardSession>()
  const [items, update] = useState<BoardSummary[]>([])
  const [busy, wait] = useState('')
  const [error, fail] = useState('')
  const [builder, build] = useState<InputMode>()
  const [deleting, remove] = useState<BoardSummary>()
  const [filter, type] = useState('')
  const [expanded, expand] = useState(false)
  const handled = useRef<string | undefined>(undefined)
  const active = useRef(true)
  const sequence = useRef(0)
  const samples = useMemo(() => templates.map((entry) => ({ ...entry, preview: entry.create() })), [])
  const refresh = async () => {
    const order = ++sequence.current
    try {
      const rows = await listBoards(scope)
      if (active.current && sequence.current === order) update(rows)
    } catch (e) {
      if (active.current) fail(errorText(e))
    }
  }
  useEffect(() => {
    active.current = true
    const changed = (e: Event) => {
      if ((e as CustomEvent).detail?.scope === scope && !current) void refresh()
    }
    if (!current) void refresh()
    window.addEventListener(boardEvent, changed)
    return () => {
      active.current = false
      window.removeEventListener(boardEvent, changed)
    }
  }, [scope, current])

  const start = async (data: BoardData) => {
    const project = await createBoard(scope, data)
    if (active.current) open(new BoardSession(scope, project))
  }
  async function run(label: string, task: () => Promise<void>) {
    if (busy) return
    wait(label)
    fail('')
    try {
      await task()
    } catch (e) {
      if (active.current) fail(errorText(e))
    } finally {
      if (active.current) wait('')
    }
  }
  const receive = async (id: string) => {
    const project = await loadBoard(scope, id)
    if (active.current) open(new BoardSession(scope, project))
  }
  useEffect(() => {
    if (!request?.id || handled.current === request.id || busy) return
    handled.current = request.id
    void run('正在打开图解', async () => {
      try {
        await current?.flush()
        if (!active.current) return
        if (request.itemId) await receive(request.itemId)
        else await start(documentFrom(request))
      } finally {
        api.onConsumed?.(request.id)
      }
    })
  }, [request?.id, busy, scope])
  const visible = items.filter((item) =>
    item.title.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  )
  return (
    <section className="lyb-shell">
      {error && (
        <div role="alert" className="alert-panel">
          <span className="flex-1">{error}</span>
          <ToolButton name="关闭提示" icon={X} onClick={() => fail('')} />
        </div>
      )}
      {current ? (
        <Editor
          api={api}
          session={current}
          key={current.id}
          back={() => open(undefined)}
          saveCopy={(data) => start(data)}
        />
      ) : (
        <div className="lyb-home">
          <div className="lyb-wrap">
            <header className="lyb-welcome">
              <h1>图解白板</h1>
              <div className="row">
                <button className="btn" onClick={() => build('file')}>
                  <FileUp size={16} />
                  导入
                </button>
                <button
                  className="btn primary"
                  onClick={() => void run('创建白板', () => start(template('blank')))}
                >
                  <Plus size={17} />
                  新建白板
                </button>
              </div>
            </header>
            <div className="lyb-starters">
              {api.generate && (
                <button className="lyb-generate" onClick={() => build('ai')}>
                  <span>
                    <Sparkles size={20} />
                  </span>
                  <div>
                    <strong>用描述生成图解</strong>
                    <small>输入研究问题或业务目标，先预览再编辑</small>
                  </div>
                  <ArrowUpRight size={18} />
                </button>
              )}
              <button onClick={() => build('outline')}>
                <span>
                  <TextQuote size={20} />
                </span>
                <div>
                  <strong>从大纲开始</strong>
                  <small>将标题和缩进列表转成思维导图</small>
                </div>
                <ArrowUpRight size={18} />
              </button>
            </div>
            <section className="lyb-gallery">
              <div className="lyb-section">
                <h2>
                  <LayoutTemplate size={17} />
                  从模板开始
                </h2>
                <span className="lyb-caption">选择后创建副本</span>
              </div>
              <div className="lyb-samples">
                {samples.map((item) => (
                  <button
                    className="lyb-sample"
                    key={item.id}
                    onClick={() => void run('使用模板', () => start(item.create()))}
                    aria-label={item.title}
                  >
                    <div
                      className="lyb-thumbnail"
                      style={{ background: palettes[item.preview.theme].paper }}
                    >
                      <Preview data={item.preview} />
                    </div>
                    <div className="lyb-card-label">
                      <div>
                        <strong>{item.title}</strong>
                        <small>{item.caption}</small>
                      </div>
                      <ArrowUpRight size={16} />
                    </div>
                  </button>
                ))}
              </div>
            </section>
            <section className="lyb-history" data-filled={!!items.length}>
              <div className="lyb-section">
                <h2>
                  我的白板 <span>{items.length}</span>
                </h2>
                {items.length > 3 && (
                  <label className="search-box">
                    <Search size={15} />
                    <input
                      placeholder="搜索名称"
                      aria-label="搜索白板"
                      value={filter}
                      onChange={(e) => type(e.target.value)}
                    />
                  </label>
                )}
              </div>
              {!visible.length ? (
                <div className="lyb-empty">
                  {items.length ? '没有找到匹配的白板。' : '编辑过的白板会保存在当前账号的本机空间。'}
                </div>
              ) : (
                <div className="lyb-projects">
                  {(expanded || filter ? visible : visible.slice(0, 4)).map((item) => (
                    <div className="lyb-project" key={item.id}>
                      <button onClick={() => void run('读取白板', () => receive(item.id))}>
                        <span className="lyb-cover" style={{ background: palettes[item.theme].paper }}>
                          {palettes[item.theme].colors.slice(0, 3).map((hex) => (
                            <i key={hex} style={{ background: hex }} />
                          ))}
                        </span>
                        <div className="row-data">
                          <strong>{item.title}</strong>
                          <small>
                            {layouts[item.layout]} · {item.nodes} 个节点 ·{' '}
                            {new Date(item.updated).toLocaleDateString('zh-CN')}
                          </small>
                        </div>
                      </button>
                      <ToolButton
                        name={'复制 ' + item.title}
                        icon={Copy}
                        onClick={() =>
                          void run('复制白板', async () => {
                            const project = await loadBoard(scope, item.id)
                            await createBoard(scope, {
                              ...project.data,
                              title: project.data.title.slice(0, 108) + ' · 副本',
                            })
                          })
                        }
                      />
                      <ToolButton
                        name={'删除 ' + item.title}
                        icon={Trash2}
                        danger
                        onClick={() => remove(item)}
                      />
                    </div>
                  ))}
                </div>
              )}
              {!filter && visible.length > 4 && (
                <button className="text-btn lyb-more" onClick={() => expand(!expanded)}>
                  {expanded ? '收起列表' : '查看其余 ' + (visible.length - 4) + ' 张白板'}
                </button>
              )}
            </section>
          </div>
        </div>
      )}
      {busy && (
        <div className="lyb-busy" role="status">
          <LoaderCircle size={21} className="spin" />
          {busy}
        </div>
      )}
      {builder && <Builder api={api} mode={builder} close={() => build(undefined)} accept={start} />}
      {deleting && (
        <Dialog
          title="删除白板"
          close={() => remove(undefined)}
          footer={
            <>
              <button className="btn" onClick={() => remove(undefined)}>
                取消
              </button>
              <button
                className="btn negative"
                onClick={() => {
                  const id = deleting.id
                  remove(undefined)
                  void run('删除白板', () => deleteBoard(scope, id))
                }}
              >
                确认删除
              </button>
            </>
          }
        >
          <p className="explain">将从本机删除「{deleting.title}」。此操作无法撤销，已导出的文件会保留。</p>
        </Dialog>
      )}
    </section>
  )
}
