import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from 'react'
import { ArrowRight, BookMarked, Download, Files, SlidersHorizontal, Trash2, Upload, X } from 'lucide-react'
import { Confirm, IconButton } from '../ui/primitives'
import { platform } from '../platform'
import type { OrganizeProps, OutputRow } from './contracts'
import { workspaceFor } from './session'
import { plan, sizeLabel } from './plan'
import { Details, Preview } from './Preview'
import { Library, RulePanel } from './RulePanel'
import { ExportDialog, JobProgress } from './ExportDialog'
import './organize.css'

export type { OrganizeProps, OrganizeRequest, Rule, Preset } from './contracts'

function Organizer({ scope, request, onConsumed, ask, saveFile, shareFile }: OrganizeProps) {
  const [desk] = useState(() => workspaceFor(scope))
  const { setup, profiles, warning, notice, progress, truncated } = useSyncExternalStore(
    desk.subscribe,
    desk.get,
  )
  const preview = useMemo(() => plan(setup, desk.mobile), [setup, desk])
  const holder = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const directory = useRef<HTMLInputElement>(null)
  const [tab, show] = useState<'files' | 'rules'>('files')
  const [drop, highlight] = useState(false)
  const [sheet, open] = useState<'save' | 'library' | 'clear'>()
  const [focused, focus] = useState<OutputRow>()
  const close = () => open(undefined)
  const busy = !!progress
  const count = setup.files.length
  const pick = () => input.current?.click()
  const folder = platform.kind === 'android' ? undefined : () => directory.current?.click()
  useEffect(() => {
    void desk.ready().catch(desk.warn)
    directory.current?.setAttribute('webkitdirectory', '')
  }, [desk])
  useEffect(() => {
    if (!request) return
    desk.receive(request)
    show(request.rules ? 'rules' : 'files')
    onConsumed?.()
  }, [desk, request?.id])
  useEffect(() => {
    function back(event: Event) {
      if (
        event.defaultPrevented ||
        sheet ||
        focused ||
        tab !== 'rules' ||
        (holder.current?.clientWidth ?? 0) > 780
      )
        return
      event.preventDefault()
      event.stopImmediatePropagation()
      show('files')
    }
    window.addEventListener('lingyuan:back', back, true)
    return () => window.removeEventListener('lingyuan:back', back, true)
  }, [sheet, focused, tab])
  function chosen(field: HTMLInputElement) {
    const files = Array.from(field.files ?? [])
    field.value = ''
    if (!files.length || busy) return
    show('files')
    void desk.add(files)
  }
  function fileDrag(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    if (busy || sheet || focused) {
      event.dataTransfer.dropEffect = 'none'
      return
    }
    event.dataTransfer.dropEffect = 'copy'
    if (event.type === 'drop') {
      highlight(false)
      show('files')
      void desk.add(event.dataTransfer)
    } else if (!drop) highlight(true)
  }

  return (
    <div
      className="lyo-root"
      ref={holder}
      data-organizer=""
      data-tab={tab}
      onDragOver={fileDrag}
      onDrop={fileDrag}
      onDragLeave={(event) => {
        if (!holder.current?.contains(event.relatedTarget as Node | null)) highlight(false)
      }}
    >
      <input
        type="file"
        hidden
        multiple
        ref={input}
        data-organize-files=""
        onChange={(e) => chosen(e.currentTarget)}
      />
      {!!folder && (
        <input
          type="file"
          hidden
          multiple
          ref={directory}
          data-organize-folder=""
          onChange={(e) => chosen(e.currentTarget)}
        />
      )}
      <header className="lyo-header">
        <span className="lyo-symbol">
          <Files size={18} />
        </span>
        <h2>整理预览</h2>
        <div className="lyo-tabs">
          <button aria-pressed={tab === 'files'} onClick={() => show('files')}>
            <Files size={15} />
            文件{count ? ' · ' + count : ''}
          </button>
          <button aria-pressed={tab === 'rules'} onClick={() => show('rules')}>
            <SlidersHorizontal size={15} />
            规则
          </button>
        </div>
        <small>来源只读 · 仅在本机处理</small>
        <div>
          <IconButton
            label="打开规则库"
            icon={BookMarked}
            size={17}
            onClick={() => open('library')}
            disabled={busy}
            extra="lyo-small-library"
          />
          <IconButton
            label="清空整理区"
            icon={Trash2}
            size={16}
            onClick={() => open('clear')}
            disabled={!count || busy}
          />
          <button
            className="btn sm primary"
            disabled={!count || !!preview.problem || busy}
            onClick={() => open('save')}
            data-organize-export=""
          >
            <Download size={15} />
            导出
          </button>
        </div>
      </header>
      {(warning || notice) && (
        <div className="lyo-alert" role="alert">
          <span>{warning || notice}</span>
          <IconButton icon={X} size={14} label="关闭提示" onClick={() => desk.warn()} />
        </div>
      )}
      {truncated && <div className="lyo-alert">{truncated}</div>}
      {progress && sheet !== 'save' && <JobProgress progress={progress} stop={desk.abort} />}
      <div className="lyo-main" inert={busy}>
        <div className="lyo-list">
          <Preview files={pick} folder={folder} desk={desk} preview={preview} open={focus} />
        </div>
        <RulePanel desk={desk} rule={setup.rule} open={() => open('library')} />
      </div>
      <footer className="lyo-footer">
        {preview.problem ? (
          <span className="danger">{preview.problem}</span>
        ) : count ? (
          <span>
            {preview.archive.length} 个 ZIP · {preview.selected.length - preview.indexOnly} 份副本 · 排除{' '}
            {preview.skipped} 份
          </span>
        ) : (
          <span>添加原件后会先比对内容，再生成整理预览。</span>
        )}
        <small>单包上限 {sizeLabel(preview.cap)} · 可单独导出 Excel 或 CSV</small>
        <button className="text-btn" onClick={() => show(tab === 'files' ? 'rules' : 'files')}>
          {tab === 'files' ? '调整规则' : '查看预览'}
          <ArrowRight size={14} />
        </button>
      </footer>
      {drop && (
        <div className="lyo-drop">
          <Upload size={26} />
          松开后添加到当前整理区
        </div>
      )}
      {sheet === 'library' && <Library desk={desk} profiles={profiles} close={close} ask={ask} />}
      {sheet === 'save' && (
        <ExportDialog
          desk={desk}
          preview={preview}
          saveFile={saveFile}
          shareFile={shareFile}
          close={close}
          progress={progress}
        />
      )}
      {sheet === 'clear' && (
        <Confirm title="清空整理区？" action="清空列表" close={close} confirm={() => desk.clear()}>
          将释放本次选择的 {count} 份文件和单项设置。原件与已保存的规则不受影响。
        </Confirm>
      )}
      {focused && <Details row={focused} desk={desk} preview={preview} close={() => focus(undefined)} />}
    </div>
  )
}
export default function Organize(props: OrganizeProps) {
  return <Organizer key={props.scope} {...props} />
}
