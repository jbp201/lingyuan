import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from 'react'
import {
  ArrowDownToLine,
  CircleAlert,
  FilePlus2,
  Files,
  ListOrdered,
  Plus,
  Redo2,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react'
import { Confirm, IconButton, Modal, Spinner } from '../ui/primitives'
import type { AssembleProps } from './contract'
import { Guide, MoveDialog, RangeDialog } from './Dialogs'
import { ExportDialog } from './ExportDialog'
import { Actions, Grid, groupSize } from './Grid'
import { keys, remove, type Deck, type Sheet } from './pages'
import { Enlarged } from './preview'
import { deskFor, type AssembleDesk } from './session'
import { Sources } from './Sources'
import './assemble.css'

export type { AssembleProps, AssembleRequest } from './contract'
type WorkspaceProps = AssembleProps & { desk?: AssembleDesk }
type Dialog = 'sources' | 'range' | 'move' | 'export' | 'guide' | 'clear' | 'errors'

function Start({
  pick,
  example,
  guide,
  busy,
}: {
  pick: () => void
  example: () => void
  guide: () => void
  busy: boolean
}) {
  return (
    <div className="lyasm-start">
      <div>
        <div className="lyasm-art" aria-hidden>
          <span>
            <b>A</b>
            <i />
            <i />
            <i />
          </span>
          <span>
            <b>B</b>
            <i />
            <i />
            <i />
          </span>
          <span>
            <b>PDF</b>
            <i />
            <i />
            <i />
          </span>
        </div>
        <h1>把多份 PDF 排成一册</h1>
        <p>选页提取、调整顺序与方向，或拆分打包。</p>
        <div className="lyasm-start-ops">
          <button className="btn primary big" onClick={pick}>
            <FilePlus2 size={18} />
            {busy ? '继续添加' : '选择 PDF'}
          </button>
          <button className="btn big" disabled={busy} onClick={example}>
            试排示例
          </button>
        </div>
        <p className="lyasm-desktop-tip">可一次选择多份，也可拖放文件到这里</p>
        <div className="lyasm-local">
          <ShieldCheck size={15} />
          仅在本机处理
          <button className="text-btn" onClick={guide}>
            组卷说明
          </button>
        </div>
      </div>
    </div>
  )
}

function Workspace(props: WorkspaceProps) {
  const [desk] = useState(() => props.desk ?? deskFor(props.scope))
  const { deck, progress, notice, errors, queued } = useSyncExternalStore(desk.subscribe, desk.get)
  const { pages, sources, picked } = deck
  const [dialog, open] = useState<Dialog>()
  const [zoom, enlarge] = useState<number>()
  const [drop, highlight] = useState(false)
  const [group, turn] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const anchor = useRef<string | undefined>(undefined)
  const start = Math.max(0, Math.min(group, Math.floor((pages.length - 1) / groupSize) * groupSize))
  const close = () => open(undefined)
  const pick = () => input.current?.click()
  const guide = () => open('guide')
  const cancel = () => {
    anchor.current = undefined
    desk.pick(new Set())
  }

  function locate(index: number) {
    if (index < 0) return
    turn(Math.floor(index / groupSize) * groupSize)
    requestAnimationFrame(() => {
      root.current?.querySelector(`[data-page-index="${index}"]`)?.scrollIntoView({ block: 'nearest' })
    })
  }
  function apply(next: Deck, index: number) {
    desk.edit(next)
    anchor.current = undefined
    close()
    locate(index)
  }
  function toggle(page: Sheet, extend = false) {
    const next = new Set(picked)
    const index = pages.indexOf(page)
    const from = pages.findIndex((p) => p.id === anchor.current)
    if (extend && from !== -1) {
      for (let i = Math.min(from, index); i <= Math.max(from, index); i++) next.add(pages[i].id)
    } else {
      if (next.has(page.id)) next.delete(page.id)
      else next.add(page.id)
      anchor.current = page.id
    }
    desk.pick(next)
  }
  useEffect(() => {
    const request = props.request
    if (!request) return
    desk.add(request.files, request.id)
    props.onConsumed?.(request.id)
  }, [desk, props.request?.id])
  useEffect(() => {
    if (progress?.phase === 'read') {
      open(undefined)
      enlarge(undefined)
    }
  }, [progress?.phase])
  useEffect(() => {
    if (!notice || errors.length) return
    const timer = window.setTimeout(desk.dismiss, 3600)
    return () => window.clearTimeout(timer)
  }, [desk, notice, errors.length])
  useEffect(() => {
    if (group !== start) turn(start)
  }, [group, start])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        progress ||
        (document.querySelector('dialog[open]') &&
          (!props.desk ||
            Array.from(document.querySelectorAll('dialog[open]')).at(-1) !==
              root.current?.closest('dialog')))
      )
        return
      const target = e.target
      if (
        target instanceof HTMLElement &&
        (target.matches('input,textarea,select,[contenteditable]') ||
          (target !== document.body && !root.current?.contains(target)))
      )
        return
      const letter = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && letter === 'a') desk.pick(keys(pages))
      else if ((e.ctrlKey || e.metaKey) && (letter === 'z' || letter === 'y'))
        desk.history(e.shiftKey || letter === 'y')
      else if (e.key === 'Escape' && picked.size) cancel()
      else if (e.key === 'Delete' && picked.size && picked.size < pages.length)
        desk.edit(remove(deck, picked))
      else return
      e.preventDefault()
    }
    if (pages.length) window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [desk, deck, progress])

  function filesDrag(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    if (e.type === 'drop') {
      highlight(false)
      desk.add(Array.from(e.dataTransfer.files))
    } else highlight(true)
  }
  const fileList = (
    <Sources
      deck={deck}
      desk={desk}
      clear={() => open('clear')}
      guide={guide}
      select={(s) => {
        const group = pages.filter((p) => p.source === s.id)
        apply({ ...deck, picked: keys(group) }, pages.indexOf(group[0]))
      }}
    />
  )

  return (
    <div
      className="lyasm-root"
      data-assemble=""
      data-dragging={drop}
      ref={root}
      onDragOver={filesDrag}
      onDrop={filesDrag}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) highlight(false)
      }}
    >
      <input
        type="file"
        hidden
        multiple
        accept="application/pdf,.pdf"
        data-assemble-files=""
        ref={input}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          desk.add(files)
        }}
      />
      {pages.length > 0 && (
        <header className="lyasm-bar">
          <button className="btn sm lyasm-files-btn" onClick={() => open('sources')} disabled={!!progress}>
            <Files size={16} />
            文件 {sources.length}
          </button>
          <button className="btn sm lyasm-add" onClick={pick}>
            <Plus size={17} />
            添加<span>PDF</span>
          </button>
          <span className="lyasm-total">
            {sources.length} 份原件 · {pages.length} 页
          </span>
          <div className="lyasm-history">
            <IconButton
              label="撤销"
              icon={Undo2}
              onClick={() => desk.history(false)}
              disabled={!desk.canUndo || !!progress}
            />
            <IconButton
              label="重做"
              icon={Redo2}
              onClick={() => desk.history(true)}
              disabled={!desk.canRedo || !!progress}
            />
          </div>
          <button
            className="btn primary sm lyasm-output"
            disabled={!!progress}
            onClick={() => open('export')}
          >
            <ArrowDownToLine size={16} />
            导出
          </button>
        </header>
      )}
      {progress && (progress.phase === 'read' || dialog !== 'export') ? (
        <div className="lyasm-status" role="status">
          <Spinner />
          <span>{progress.title}</span>
          <small>
            {progress.current}/{progress.total}
            {queued ? ` · 另有 ${queued} 批` : ''}
          </small>
          {progress.phase !== 'save' && (
            <button className="text-btn" onClick={desk.cancel}>
              取消
            </button>
          )}
        </div>
      ) : (
        (errors.length > 0 || notice) && (
          <div role="status" className="lyasm-status" data-error={!!errors.length}>
            {errors.length ? (
              <>
                <CircleAlert size={17} />
                <span>
                  {errors.length === 1
                    ? errors[0]
                    : `有 ${errors.length} 条添加提示，已跳过无法处理的文件。`}
                </span>
                <button className="text-btn" onClick={() => open('errors')}>
                  查看详情
                </button>
              </>
            ) : (
              <span>{notice}</span>
            )}
            <IconButton label="关闭提示" icon={X} size={16} onClick={desk.dismiss} />
          </div>
        )
      )}
      {!pages.length ? (
        <div className="lyasm-blank">
          <Start pick={pick} example={desk.example} guide={guide} busy={!!progress} />
        </div>
      ) : (
        <div className="lyasm-work" inert={!!progress}>
          <aside>{fileList}</aside>
          <div className="lyasm-main">
            <div className="lyasm-select">
              {picked.size ? (
                <button
                  onClick={() => locate(pages.findIndex((p) => picked.has(p.id)))}
                  title="定位首个已选页"
                >
                  已选 {picked.size}/{pages.length}
                </button>
              ) : (
                <strong>共 {pages.length} 页</strong>
              )}
              <button className="lyasm-range" onClick={() => open('range')}>
                <ListOrdered size={16} />
                按页码
              </button>
              <button disabled={picked.size === pages.length} onClick={() => desk.pick(keys(pages))}>
                全选
              </button>
              <button onClick={() => desk.pick(keys(pages.filter((p) => !picked.has(p.id))))}>反选</button>
              <button disabled={!picked.size} onClick={cancel}>
                取消
              </button>
            </div>
            <Grid
              deck={deck}
              desk={desk}
              start={start}
              locate={locate}
              range={() => open('range')}
              toggle={toggle}
              zoom={enlarge}
            />
            <Actions deck={deck} desk={desk} locate={locate} openMove={() => open('move')} guide={guide} />
          </div>
        </div>
      )}
      {drop && (
        <div className="lyasm-drop">
          <FilePlus2 size={26} />
          松开以追加 PDF
        </div>
      )}
      {dialog === 'sources' && (
        <Modal title="来源文件" extra="lyasm-modal lyasm-source-list" close={close}>
          {fileList}
        </Modal>
      )}
      {dialog === 'range' && <RangeDialog deck={deck} apply={apply} close={close} />}
      {dialog === 'move' && <MoveDialog deck={deck} apply={apply} close={close} />}
      {dialog === 'export' && <ExportDialog desk={desk} props={props} close={close} />}
      {dialog === 'guide' && <Guide capacity={desk.capacity} close={close} />}
      {dialog === 'errors' && (
        <Modal title="文件添加提示" extra="lyasm-modal" close={close}>
          <div className="stack">
            {notice && <p>{notice}</p>}
            {errors.map((item, i) => (
              <p className="lyasm-problem" key={i}>
                {item}
              </p>
            ))}
          </div>
        </Modal>
      )}
      {dialog === 'clear' && (
        <Confirm title="清空当前组卷？" danger close={close} action="清空" confirm={desk.clear}>
          将移除本次编排的 {pages.length} 页及撤销记录，无法恢复。原件和已导出的文件会保留。
        </Confirm>
      )}
      {zoom !== undefined && pages[zoom] && (
        <Enlarged
          deck={deck}
          index={zoom}
          go={enlarge}
          toggle={toggle}
          close={() => {
            enlarge(undefined)
            locate(zoom)
          }}
        />
      )}
    </div>
  )
}

export default function Assemble(props: WorkspaceProps) {
  return <Workspace key={props.scope} {...props} />
}
