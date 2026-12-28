import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  AlignStartHorizontal,
  ArrowLeft,
  CheckCheck,
  CircleHelp,
  Copy,
  Download,
  Group,
  Layers,
  LoaderCircle,
  Pencil,
  Plus,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
  Ungroup,
  X,
} from 'lucide-react'
import {
  addNode,
  align,
  combine,
  connect,
  duplicate,
  existing,
  none,
  nudge,
  remove,
  spliceBranch,
  ungroup,
} from './actions'
import { Builder } from './Builder'
import type { BoardData, BoardProps, Choice, Point } from './contracts'
import { ExportDialog } from './Export'
import { errorText } from './model'
import { Properties } from './Properties'
import type { BoardSession } from './session'
import { Stage, type Mode, type StageHandle } from './Stage'
import { AlignmentDialog, Appearance, Help, Modes } from './Tools'
import { NameDialog, ToolButton } from './ui'

type Modal =
  | { kind: 'properties'; choice: Choice; proposed?: BoardData }
  | { kind: 'appearance' | 'export' | 'align' | 'help' | 'branch' | 'rename' | 'copy' }
interface EditorProps {
  api: BoardProps
  session: BoardSession
  back: () => void
  saveCopy: (data: BoardData) => Promise<void>
}
const statusLabel = { saved: '已保存', dirty: '待保存', writing: '正在保存', error: '保存失败' }
const modeLabel: Record<Mode, string> = {
  pan: '拖动画布，双指捏合缩放',
  select: '',
  marquee: '点选多个节点，或拖动画出选框',
  link: '选择起点和终点',
  add: '点击放置节点',
}

export function Editor({ api, session, back, saveCopy }: EditorProps) {
  const snapshot = useSyncExternalStore(session.subscribe, session.read)
  const { data, status } = snapshot
  const [selection, select] = useState<Choice>(none)
  const [mode, modeAs] = useState<Mode>('select')
  const [from, setFrom] = useState<string>()
  const [modal, dialog] = useState<Modal>()
  const [grid, dots] = useState(true)
  const [snap, magnet] = useState(false)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const stage = useRef<StageHandle>(null)
  const space = useRef<Mode | undefined>(undefined)
  const choice = existing(data, selection)
  const selected = !!(choice.nodes.length || choice.edge)
  const single =
    choice.nodes.length === 1 && !choice.group
      ? data.nodes.find((n) => n.id === choice.nodes[0])
      : undefined
  const gantt = data.layout === 'gantt'
  const close = () => dialog(undefined)
  function chooseMode(next: Mode) {
    setFrom(next === 'link' ? single?.id : undefined)
    modeAs(next)
  }
  const report = (e: unknown) => fail(errorText(e))
  function commit(next: BoardData, key?: string) {
    try {
      session.commit(next, key)
      fail('')
      return true
    } catch (error) {
      report(error)
      return false
    }
  }
  const fit = () => requestAnimationFrame(() => stage.current?.fit())
  const highlight = (id: string) => requestAnimationFrame(() => stage.current?.reveal(id))
  function apply(next: { data: BoardData; choice: Choice }) {
    if (!commit(next.data)) return
    select(next.choice)
    chooseMode('select')
  }
  function link(start: string, to?: string) {
    if (!to) {
      modeAs('link')
      setFrom(start)
      select({ nodes: [start] })
      return
    }
    try {
      apply(connect(data, start, to))
    } catch (error) {
      report(error)
    }
  }
  function add(point?: Point, parent?: string) {
    const at = point || stage.current?.center() || { x: 0, y: 0 }
    const proposal = addNode(data, at, 'card', parent)
    dialog({ kind: 'properties', choice: proposal.choice, proposed: proposal.data })
  }
  function edit(next: Choice = choice) {
    if (next.edge || next.nodes.length) dialog({ kind: 'properties', choice: next })
  }
  function drop() {
    if (selected) commit(remove(data, choice))
    select(none)
    chooseMode('select')
    close()
  }
  const undo = (redo = false) => {
    if (redo) session.redo()
    else session.undo()
    select(none)
    chooseMode('select')
  }
  function group() {
    if (choice.group) {
      commit(ungroup(data, choice.group))
      select({ nodes: choice.nodes })
    } else if (choice.nodes.length > 1) apply(combine(data, choice))
  }
  const copy = () => {
    if (choice.nodes.length) {
      const proposal = duplicate(data, choice)
      apply(proposal)
      if (proposal.choice.nodes.length === 1) highlight(proposal.choice.nodes[0])
    }
  }
  const leave = async () => {
    if (busy) return
    wait(true)
    try {
      await session.flush()
      back()
    } catch (err) {
      report(err)
      wait(false)
    }
  }
  function escape(exit: boolean) {
    if (mode !== 'select') {
      chooseMode('select')
      return
    }
    if (selected) {
      select(none)
      return
    }
    if (exit) void leave()
  }

  useEffect(() => {
    const flush = () => void session.flush().catch(report)
    const hide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [session])
  useEffect(() => {
    const blocked = () => modal || document.querySelector('dialog[open],.drawer-dim')
    const onBack = (event: Event) => {
      if (blocked() || event.defaultPrevented) return
      event.preventDefault()
      escape(true)
    }
    const down = (event: KeyboardEvent) => {
      if (
        blocked() ||
        event.isComposing ||
        (event.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')
      )
        return
      const key = event.key.toLowerCase()
      const modifier = event.ctrlKey || event.metaKey
      if (modifier) {
        if (key === 'z' || key === 'y') undo(key === 'y' || event.shiftKey)
        else if (key === 'a') select({ nodes: data.nodes.map((n) => n.id) })
        else if (key === 'd') copy()
        else if (key === 's') void session.flush().catch(report)
        else return
      } else if (key === 'escape') escape(false)
      else if (key === ' ') {
        if ((event.target as HTMLElement).closest?.('button')) return
        if (!space.current) space.current = mode
        modeAs('pan')
      } else if (key === 'f') stage.current?.fit()
      else if (key === 'n') add()
      else if (key === 'v') chooseMode('select')
      else if (key === 'm') chooseMode('marquee')
      else if (key === 'h') chooseMode('pan')
      else if (key === 'c') chooseMode('link')
      else if (key === '+' || key === '=') stage.current?.zoom(1.2)
      else if (key === '-') stage.current?.zoom(1 / 1.2)
      else if (
        key === 'tab' &&
        single &&
        !event.shiftKey &&
        !(event.target as HTMLElement).closest?.('button')
      )
        add(undefined, gantt ? undefined : single.id)
      else if (key === 'enter' && selected && !(event.target as HTMLElement).closest?.('button')) edit()
      else if (selected && (key === 'backspace' || key === 'delete')) drop()
      else if (choice.nodes.length && key.startsWith('arrow')) {
        const step = event.shiftKey ? 12 : 1
        const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
        const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
        commit(nudge(data, choice, dx, dy), 'nudge-' + choice.nodes.join(','))
      } else return
      event.preventDefault()
    }
    const reset = () => {
      if (space.current) {
        modeAs(space.current)
        space.current = undefined
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') reset()
    }
    window.addEventListener('lingyuan:back', onBack)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('lingyuan:back', onBack)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', reset)
    }
  })

  const showName = (copy = false) => {
    dialog({ kind: copy ? 'copy' : 'rename' })
  }
  const setName = async (title: string) => {
    if (!title || busy) return
    if (modal?.kind === 'copy') {
      wait(true)
      try {
        await saveCopy({ ...data, title })
        close()
      } catch (err) {
        report(err)
        close()
        wait(false)
      }
    } else {
      commit({ ...data, title })
      close()
    }
  }
  const hint = mode === 'link' && from ? '点击另一节点完成连线' : modeLabel[mode]
  return (
    <div className="lyb-editor">
      <header className="lyb-top">
        <ToolButton name="返回白板列表" icon={ArrowLeft} disabled={busy} onClick={() => void leave()} />
        <div className="lyb-name">
          <button title="重命名" onClick={() => showName()}>
            {data.title}
          </button>
          <span data-status={status} role="status">
            {status === 'saved' ? (
              <CheckCheck size={13} />
            ) : status === 'writing' ? (
              <LoaderCircle size={12} className="spin" />
            ) : null}
            {statusLabel[status]}
          </span>
        </div>
        <div className="lyb-top-actions">
          <ToolButton
            name="撤销"
            title="撤销 (Ctrl+Z)"
            icon={Undo2}
            disabled={!snapshot.undo}
            onClick={() => undo()}
          />
          <ToolButton
            name="重做"
            title="重做 (Ctrl+Shift+Z)"
            icon={Redo2}
            disabled={!snapshot.redo}
            onClick={() => undo(true)}
          />
          <i className="lyb-separator" />
          <ToolButton
            name="布局与主题"
            icon={Layers}
            label
            onClick={() => dialog({ kind: 'appearance' })}
          />
          <ToolButton name="操作帮助" icon={CircleHelp} onClick={() => dialog({ kind: 'help' })} />
          <button className="btn primary sm" title="导出与插入" onClick={() => dialog({ kind: 'export' })}>
            <Download size={15} />
            <span>导出</span>
          </button>
        </div>
      </header>
      {(error || snapshot.error) && (
        <div className="alert-panel" role="alert">
          <span className="flex-1">{error || snapshot.error}</span>
          {status === 'error' ? (
            <button className="btn sm" onClick={() => showName(true)}>
              另存副本
            </button>
          ) : (
            <ToolButton name="关闭提示" icon={X} onClick={() => fail('')} />
          )}
        </div>
      )}
      <div className="lyb-editor-main">
        <Modes
          mode={mode}
          choose={(next) => chooseMode(next === mode ? 'select' : next)}
          add={() => add()}
        />
        <Stage
          data={data}
          stage={stage}
          choice={choice}
          select={select}
          mode={mode}
          setMode={chooseMode}
          from={from}
          link={link}
          edit={edit}
          create={(point) => add(point)}
          commit={commit}
          flush={session.flush}
          grid={grid}
          snap={snap}
        />
        {hint && (
          <div className="lyb-hint">
            {hint}
            <ToolButton name="结束当前工具" icon={X} onClick={() => chooseMode('select')} />
          </div>
        )}
      </div>
      <div className="lyb-ribbon">
        {selected ? (
          <>
            <ToolButton name="编辑" icon={Pencil} label onClick={() => edit()} />
            {single && !gantt && (
              <ToolButton name="子节点" icon={Plus} label onClick={() => add(undefined, single.id)} />
            )}
            {single && !gantt && api.generate && (
              <ToolButton name="AI 扩展" icon={Sparkles} label onClick={() => dialog({ kind: 'branch' })} />
            )}
            {(choice.nodes.length > 1 || choice.group) && !gantt && (
              <ToolButton
                name={choice.group ? '取消分组' : '成组'}
                icon={choice.group ? Ungroup : Group}
                label
                onClick={group}
              />
            )}
            {choice.nodes.length > 1 && !gantt && (
              <ToolButton
                name="对齐"
                icon={AlignStartHorizontal}
                label
                onClick={() => dialog({ kind: 'align' })}
              />
            )}
            {!!choice.nodes.length && (
              <ToolButton name="复制" title="复制节点 (Ctrl+D)" icon={Copy} onClick={copy} />
            )}
            <ToolButton name="删除" icon={Trash2} danger onClick={drop} />
            <ToolButton
              name="取消选择"
              icon={X}
              onClick={() => {
                select(none)
                chooseMode('select')
              }}
            />
          </>
        ) : (
          <>
            <span>
              {data.nodes.length} 个节点 · {data.edges.length} 条连线
            </span>
            <button className="text-btn" onClick={() => dialog({ kind: 'help' })}>
              操作帮助
            </button>
          </>
        )}
      </div>
      {modal?.kind === 'properties' && (
        <Properties
          data={modal.proposed || data}
          choice={modal.choice}
          close={close}
          remove={modal.proposed ? close : drop}
          commit={(next) => {
            if (!commit(next)) return
            select(modal.choice)
            chooseMode('select')
            if (modal.proposed && modal.choice.nodes[0]) highlight(modal.choice.nodes[0])
          }}
        />
      )}
      {modal?.kind === 'appearance' && (
        <Appearance
          data={data}
          close={close}
          grid={grid}
          snap={snap}
          save={(next, grid, snap) => {
            commit(next)
            dots(grid)
            magnet(snap)
            select(none)
            close()
            fit()
          }}
        />
      )}
      {modal?.kind === 'align' && (
        <AlignmentDialog close={close} apply={(op) => commit(align(data, choice, op))} />
      )}
      {modal?.kind === 'help' && <Help close={close} />}
      {modal?.kind === 'export' && (
        <ExportDialog data={data} art={() => stage.current?.art() || null} api={api} close={close} />
      )}
      {modal?.kind === 'branch' && single && (
        <Builder
          api={api}
          branch={single}
          close={close}
          mode="ai"
          accept={async (branch) => {
            session.commit(spliceBranch(data, single.id, branch))
            fit()
          }}
        />
      )}
      {(modal?.kind === 'rename' || modal?.kind === 'copy') && (
        <NameDialog
          title={data.title}
          copy={modal.kind === 'copy'}
          busy={busy}
          close={close}
          save={(title) => void setName(title)}
        />
      )}
    </div>
  )
}
