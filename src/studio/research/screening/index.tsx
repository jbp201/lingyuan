import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Files,
  FlaskConical,
  FolderOpen,
  LibraryBig,
  ListChecks,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { Button, Dialog, useStudio } from '../../shared'
import { useTask } from '../../reading/useTask'
import type { ReadingSeed } from '../../reading/contract'
import { create, load, projects, remove, type Entry, type Session } from './archive'
import { importProject } from './exchange'
import { roundNames, titleOf, type Project } from './model'
import { sample } from './sample'
import { Setup, type Input } from './Setup'
import { Notice, Progress } from './pieces'
import { Workspace } from './Workspace'
import './screening.css'

export type ScreeningProps = { input: Input; close: () => void; read: (seed: ReadingSeed) => void }
type HomeProps = { input: Input; close: () => void; start: (session: Session) => void }
type Panel =
  | { kind: 'new' }
  | { kind: 'sample' }
  | { kind: 'drop'; entry: Entry }
  | { kind: 'import'; project: Project }
function Home({ input, close, start }: HomeProps) {
  const { scope } = useStudio()
  const task = useTask()
  const [entries, list] = useState<Entry[]>([])
  const [panel, show] = useState<Panel>()
  const [query, find] = useState('')
  const [limit, more] = useState(28)
  const file = useRef<HTMLInputElement>(null)
  function refresh() {
    void task.run('读取本机记录', async (signal) => {
      const values = await projects(scope)
      if (!signal.aborted) list(values)
    })
  }
  useEffect(() => {
    refresh()
  }, [scope])
  function dismiss() {
    if (!task.busy) {
      show(undefined)
      task.fail('')
    }
  }
  function resume(item: Entry) {
    void task.run('打开筛选项目', async (signal) => {
      const active = await load(scope, item)
      if (!signal.aborted) start(active)
    })
  }
  function erase(item: Entry) {
    void task.run('删除选定项目', async (signal) => {
      const next = await remove(scope, item)
      if (!signal.aborted) {
        list(next)
        show(undefined)
      }
    })
  }
  function read(file: File) {
    void task.run('检查项目与独立任务文件', async (signal) => {
      const project = await importProject(file)
      if (!signal.aborted) show({ kind: 'import', project })
    })
  }
  async function save(project: Project, _skipped: number, signal: AbortSignal) {
    const session = await create(scope, project)
    if (!signal.aborted) start(session)
  }
  function accept(project: Project) {
    void task.run('创建独立的本机记录', (signal) => save(project, 0, signal))
  }
  const filtered = entries.filter((e) => e.title.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <header className="lysc-top">
        <Button icon={X} label="关闭文献筛选" onClick={close} />
        <div className="lysc-name">
          <strong>文献筛选与复核</strong>
          <small>本机工作区 · 原题录保留</small>
        </div>
        <Button icon={FolderOpen} label="刷新本机项目" onClick={refresh} disabled={task.busy}>
          <span>刷新</span>
        </Button>
      </header>
      <div className="lysc-content">
        <div className="lysc-home">
          <section className="lysc-launch">
            <div>
              <div className="lysc-line lysc-accent">
                <LibraryBig size={18} />
                <strong>
                  {input.chosen ? '已勾选' : '当前范围'} {input.items.length.toLocaleString()} 条题录
                </strong>
              </div>
              <h2>逐轮筛选，保留判断依据</h2>
              <p>
                从「{input.title}
                」选材或合并多份文献库。先核对重复记录，再判断题摘与全文。每个项目独立保存。
              </p>
              <div className="lysc-line">
                <Button
                  tone="primary"
                  icon={Plus}
                  disabled={task.busy}
                  onClick={() => show({ kind: 'new' })}
                >
                  新建筛选
                </Button>
                <Button
                  icon={Upload}
                  tone="outline"
                  disabled={task.busy}
                  onClick={() => file.current?.click()}
                >
                  导入任务或备份
                </Button>
                <input
                  hidden
                  type="file"
                  aria-label="导入独立任务或项目备份"
                  ref={file}
                  accept=".json,application/json"
                  onChange={(e) => {
                    const input = e.target.files?.[0]
                    e.target.value = ''
                    if (input) read(input)
                  }}
                />
              </div>
            </div>
            <button
              className="lysc-demo"
              aria-label="打开筛选演练"
              disabled={task.busy}
              onClick={() => show({ kind: 'sample' })}
            >
              <div aria-hidden>
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              <span>
                <FlaskConical size={16} /> 用 8 条模拟题录演练 <ArrowUpRight size={15} />
              </span>
            </button>
          </section>
          {!panel && <Progress task={task} />}
          <div className="lysc-between">
            <strong>本机项目 · {entries.length}</strong>
            {!!entries.length && (
              <input
                type="search"
                value={query}
                aria-label="检索本机筛选项目"
                placeholder="查找项目"
                onChange={(e) => {
                  find(e.target.value)
                  more(28)
                }}
              />
            )}
          </div>
          <div className="lysc-projects">
            {filtered.slice(0, limit).map((e) => (
              <div key={e.id}>
                <button onClick={() => resume(e)} disabled={task.busy}>
                  {e.round ? <Files size={20} /> : <ListChecks size={20} />}
                  <span>
                    <strong>{e.title}</strong>
                    <small>
                      {e.round ? roundNames[e.round] + '任务' : '主筛'} · {e.count.toLocaleString()} 条 ·{' '}
                      {new Date(e.updated).toLocaleString()}
                    </small>
                  </span>
                </button>
                <Button
                  label={'删除 ' + e.title}
                  icon={Trash2}
                  disabled={task.busy}
                  onClick={() => show({ kind: 'drop', entry: e })}
                />
              </div>
            ))}
          </div>
          {!filtered.length && !task.busy && (
            <small>
              {entries.length
                ? '没有匹配的项目。'
                : '可先新建筛选。若收到他人的 JSON 空白复核任务，在这里导入后独立判断。'}
            </small>
          )}
          {filtered.length > limit && <Button onClick={() => more(limit + 28)}>继续显示</Button>}
          <small>
            项目随当前账号在本机加密留存，不随原文献库作品包迁移。清理设备前请单独备份。复核回执请在原主筛项目的「复核」中导入。
          </small>
        </div>
      </div>
      {panel?.kind === 'new' && <Setup input={input} mode="new" close={dismiss} finish={save} />}
      {panel?.kind === 'drop' && (
        <Dialog
          title="删除本机筛选项目"
          onClose={dismiss}
          footer={
            <>
              <Button disabled={task.busy} onClick={dismiss}>
                取消
              </Button>
              <Button tone="danger" disabled={task.busy} onClick={() => erase(panel.entry)}>
                确认删除
              </Button>
            </>
          }
        >
          <p>
            将删除「{panel.entry.title}」的本机筛选判断和复核结果。此操作无法撤销，原文献库和 PDF 保留。
          </p>
          <Progress task={task} />
        </Dialog>
      )}
      {(panel?.kind === 'sample' || panel?.kind === 'import') && (
        <Dialog
          title={panel.kind === 'sample' ? '开始模拟演练' : '核对导入范围'}
          onClose={dismiss}
          footer={
            <>
              <Button onClick={dismiss} disabled={task.busy}>
                取消
              </Button>
              <Button
                disabled={task.busy}
                tone="primary"
                onClick={() => accept(panel.kind === 'sample' ? sample() : panel.project)}
              >
                {panel.kind === 'sample' ? '开始演练' : '作为独立项目导入'}
              </Button>
            </>
          }
        >
          <div className="lysc-stack">
            {panel.kind === 'sample' ? (
              <>
                <strong>两份来源 · 八条模拟记录</strong>
                <p>
                  使用校园自习空间的虚构记录学习核对重复、两轮判断和研究归组。全部为练习材料，不提供真实引文，也不会写入原文献库。
                </p>
              </>
            ) : (
              <>
                <strong>{titleOf(panel.project)}</strong>
                <p>
                  {panel.project.pool.records.length} 条 ·{' '}
                  {panel.project.pool.task ? '独立复核任务' : '主筛项目'}
                  {panel.project.pool.demo ? ' · 教学演练' : ''}
                </p>
                <Notice>
                  仅在本机新增一个独立项目。文件不含 PDF，需本人重新关联原件。可以先核对任务来源与共享权限。
                </Notice>
              </>
            )}
            <Progress task={task} />
          </div>
        </Dialog>
      )}
    </>
  )
}

export default function ScreeningDesk({ input, close, read }: ScreeningProps) {
  const root = useRef<HTMLDialogElement>(null)
  // Opening the panel is the sampling boundary. A parent autosave or toast
  // must not reset a partially checked list in the source chooser.
  const [initial] = useState(input)
  const [session, activate] = useState<Session>()
  const back = useRef(close)
  if (!session) back.current = close
  useLayoutEffect(() => {
    const host = root.current!
    host.showModal()
    function onBack(event: Event) {
      if (event.defaultPrevented || host !== Array.from(document.querySelectorAll('dialog[open]')).at(-1))
        return
      event.preventDefault()
      back.current()
    }
    window.addEventListener('lingyuan:back', onBack)
    return () => {
      window.removeEventListener('lingyuan:back', onBack)
      host.close()
    }
  }, [])
  return (
    <dialog
      className="lysc-room"
      aria-label="文献筛选与复核"
      ref={root}
      onCancel={(e) => {
        if (e.currentTarget === e.target) {
          e.preventDefault()
          back.current()
        }
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          e.stopPropagation()
          session?.background()
        }
      }}
    >
      {session ? (
        <Workspace
          key={session.read().project.id}
          session={session}
          input={initial}
          read={read}
          close={close}
          back={back}
          home={() => activate(undefined)}
          start={activate}
        />
      ) : (
        <Home input={initial} close={close} start={activate} />
      )}
    </dialog>
  )
}
