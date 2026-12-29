import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, FileDiff, RefreshCw, ShieldCheck } from 'lucide-react'
import { Modal, Spinner, IconButton } from '../ui/primitives'
import type { CodeWorkspace } from './workspace'
import { dirty } from './workspace'
import { DiffView } from './DiffView'
import { SymbolPeek } from './SymbolPeek'
import { fileDiff } from './patch'
import type { SymbolRequest } from './SymbolNavigation'
import { spotKey, type SymbolSpot, type Symbols, type RenameCheck } from './compiler/protocol'
import type { ProjectSources } from './compiler/project'
import { nameProblem, proposedName, renameFiles, replacement, type RenameFile } from './compiler/rename'
import { MAX_EDITS } from './files'

type Props = {
  request: SymbolRequest
  result: Symbols
  workspace: CodeWorkspace
  snapshot: ProjectSources
  keepAliases: boolean
  chooseMode: (value: boolean) => void
  value?: string
  edit: (value: string) => void
  partial: boolean
  staged: () => void
  refresh: () => void
}
type Verified = { files: RenameFile[]; check: RenameCheck }
const failure = (e: unknown) => (e instanceof Error ? e.message : String(e))
const pageSize = 70

function RenameRow({
  row,
  checked,
  next,
  toggle,
}: {
  row: SymbolSpot
  checked: boolean
  next: string
  toggle: () => void
}) {
  const before = row.snippet.slice(0, row.offset).trimStart().slice(-44)
  const after = row.snippet.slice(row.offset + row.length)
  return (
    <label className="lyc-rename-row" data-selected={checked} data-rename-start={row.start}>
      <input
        type="checkbox"
        checked={checked}
        onChange={toggle}
        aria-label={'选择 ' + row.path + ' 第 ' + row.line + ' 行第 ' + row.column + ' 列'}
      />
      <small>
        {row.line}:{row.column}
      </small>
      <span>
        <code dir="ltr">
          <i>{before}</i>
          <del>{row.name}</del>
          <i>{after}</i>
        </code>
        {checked && next && (
          <code dir="ltr">
            <i>{before}</i>
            <ins>{replacement(row, next)}</ins>
            <i>{after}</i>
          </code>
        )}
      </span>
    </label>
  )
}
function FileDelta({ file, close, unsaved }: { file: RenameFile; close: () => void; unsaved: boolean }) {
  const patch = useMemo(
    () => fileDiff({ path: file.path, before: file.before, text: file.text, previous: null }),
    [file],
  )
  return (
    <Modal
      title="重命名差异"
      wide
      close={close}
      extra="lyc-modal"
      hint={
        unsaved
          ? '对照编辑器当前草稿，仅展示选中的重命名。保存前还会与已保存版本对照。'
          : '对照本次分析的源码，仅展示选中的重命名。'
      }
    >
      <div className="lyc-patch-path">
        <FileDiff size={15} />
        {file.path}
      </div>
      <div className="lyc-patch-wrap">
        <DiffView patch={patch} />
      </div>
    </Modal>
  )
}
function BindingReview({ verified, close }: { verified: Verified; close: () => void }) {
  const [index, show] = useState(0)
  const conflicts = verified.check.conflicts
  const { row, before, after, existing } = conflicts[index]
  const file = verified.files.find((change) => change.path === row.path)
  return (
    <Modal
      title="核对符号指向"
      close={close}
      extra="lyc-modal lyc-binding-review"
      hint={
        existing
          ? '原有的同名用法可能被新的声明遮蔽。下方高亮的是预检后的位置。'
          : '高亮处的符号在预检中指向了其他声明或无法解析。请检查作用域和所选位置。'
      }
      foot={
        <>
          <IconButton
            icon={ChevronLeft}
            label="上一处指向变化"
            size={16}
            disabled={!index}
            onClick={() => show(index - 1)}
          />
          <span>
            {index + 1} / {conflicts.length}
          </span>
          <IconButton
            icon={ChevronRight}
            label="下一处指向变化"
            size={16}
            disabled={index + 1 >= conflicts.length}
            onClick={() => show(index + 1)}
          />
          <button type="button" className="btn" onClick={close}>
            返回预检
          </button>
        </>
      }
    >
      <div className="lyc-binding-points">
        <span>原声明</span>
        <code>{before}</code>
        <span>预检后</span>
        <code>{after}</code>
      </div>
      {file && <SymbolPeek row={row} text={file.text} />}
    </Modal>
  )
}
function Choice({
  checked,
  some,
  label,
  toggle,
}: {
  checked: boolean
  some: boolean
  label: string
  toggle: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some && !checked
  }, [some, checked])
  return <input ref={ref} aria-label={label} type="checkbox" checked={checked} onChange={toggle} />
}

export function RenameReview({
  workspace,
  request,
  result,
  snapshot,
  keepAliases,
  chooseMode,
  value,
  edit,
  partial,
  staged,
  refresh,
}: Props) {
  const { rows, name } = result
  const [selected, pick] = useState(() => new Set(rows.map(spotKey)))
  const [verified, confirm] = useState<Verified>()
  const [error, warn] = useState('')
  const [stale, markStale] = useState(false)
  const [accepted, acknowledge] = useState(false)
  const [busy, wait] = useState<'verify' | 'stage'>()
  const [patch, showPatch] = useState<RenameFile>()
  const [bindings, showBindings] = useState(false)
  const [page, setPage] = useState(0)
  const [pathFilter, filter] = useState('')
  const control = useRef<AbortController | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const entered = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const text = useMemo(() => new Map(snapshot.sources.map((f) => [f.path, f.text])), [snapshot])
  const drafts = useMemo(() => new Set(snapshot.tabs.filter(dirty).map((t) => t.path)), [snapshot])
  const groups = useMemo(() => {
    const files = new Map<string, SymbolSpot[]>()
    for (const row of rows) {
      const list = files.get(row.path) ?? []
      list.push(row)
      files.set(row.path, list)
    }
    return files
  }, [rows])
  const visible = useMemo(() => {
    const all = pathFilter ? (groups.get(pathFilter) ?? []) : rows
    const start = page * pageSize
    const shown = new Map<string, SymbolSpot[]>()
    for (const row of all.slice(start, start + pageSize)) {
      const group = shown.get(row.path) ?? []
      group.push(row)
      shown.set(row.path, group)
    }
    return { groups: [...shown], total: all.length, pages: Math.ceil(all.length / pageSize) }
  }, [groups, rows, page, pathFilter])
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [visible])
  const chosen = rows.filter((row) => selected.has(spotKey(row)))
  const fileCount = new Set(chosen.map((row) => row.path)).size
  const proposed = proposedName(name, value ?? name)
  const invalidName = nameProblem(name, proposed)
  const invalid =
    invalidName || (fileCount > MAX_EDITS ? '一次最多改动 ' + MAX_EDITS + ' 个文件，请调整选择。' : '')
  const caution = !!(verified?.check.issues.length || verified?.check.warnings.length)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (matchMedia('(pointer:fine)').matches) {
        field.current?.focus({ preventScroll: true })
        field.current?.select()
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      control.current?.abort()
    }
  }, [])

  function reset() {
    warn('')
    markStale(false)
    confirm(undefined)
    acknowledge(false)
  }
  function toggle(targets: SymbolSpot[]) {
    reset()
    const next = new Set(selected)
    const off = targets.every((row) => next.has(spotKey(row)))
    for (const row of targets) {
      if (off) next.delete(spotKey(row))
      else next.add(spotKey(row))
    }
    pick(next)
  }
  function preview(list: SymbolSpot[]) {
    try {
      const changes = renameFiles(
        list.filter((row) => selected.has(spotKey(row))),
        proposed,
        (path) => text.get(path),
      )
      showPatch(changes[0])
    } catch (e) {
      warn(failure(e))
    }
  }
  async function proceed() {
    if (invalid || !chosen.length || busy || control.current) return
    if (stale) {
      refresh()
      return
    }
    const abort = new AbortController()
    control.current = abort
    const { signal } = abort
    wait(verified ? 'stage' : 'verify')
    warn('')
    try {
      workspace.assertCurrent(request.lease)
      if (!request.source || workspace.getState().tabs !== snapshot.tabs)
        throw new Error('文件或草稿有变化，请重新分析。')
      if (verified) {
        if (caution && !accepted) return
        await workspace.stageRename(snapshot, verified.files, '重命名 ' + name + ' → ' + proposed, signal)
        staged()
        return
      }
      const files = renameFiles(chosen, proposed, (path) => text.get(path))
      const response = await request.compiler.symbols(
        snapshot,
        request.source.path,
        {
          mode: 'rename',
          line: request.point.line,
          column: request.point.column,
          keepAliases,
          verify: { name: proposed, selected: [...selected] },
        },
        signal,
      )
      signal.throwIfAborted()
      const check = response.checked
      if (
        !check ||
        response.rows.length !== rows.length ||
        response.rows.some(
          (item, i) =>
            spotKey(item) !== spotKey(rows[i]) ||
            item.name !== rows[i].name ||
            replacement(item, proposed) !== replacement(rows[i], proposed),
        )
      )
        throw new Error('变更位置已更新，请重新分析。')
      if (partial) check.warnings.unshift('项目未完全载入。范围外的引用不会随本次修改更新。')
      if (result.limitedConfig) check.warnings.push('项目编译配置有未展开的选项，请核对导入路径。')
      confirm({ files, check })
    } catch (e) {
      if (!signal.aborted) {
        if (verified) {
          confirm(undefined)
          acknowledge(false)
          markStale(true)
        }
        warn(failure(e))
      }
    } finally {
      control.current = null
      if (!signal.aborted) wait(undefined)
    }
  }
  return (
    <>
      <fieldset className="lyc-rename-form" disabled={!!busy}>
        <div className="lyc-rename-name">
          <label className="field">
            <span>新名称</span>
            <input
              ref={field}
              aria-label="新名称"
              value={value ?? name}
              maxLength={180}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              onFocus={(e) => {
                if (!entered.current) e.currentTarget.select()
                entered.current = true
              }}
              onChange={(e) => {
                reset()
                edit(e.target.value)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && !verified) {
                  event.preventDefault()
                  void proceed()
                }
              }}
            />
          </label>
          <IconButton icon={RefreshCw} label="重新分析重命名" onClick={refresh} size={16} />
        </div>
        {result.alternate && (
          <label className="lyc-rename-alias">
            <input type="checkbox" checked={keepAliases} onChange={(e) => chooseMode(e.target.checked)} />
            保留原导入或导出名，必要时使用 as 别名
          </label>
        )}
        {result.localOnly && <p className="lyc-sym-hint">未解析外部定义，仅调整当前导入的本地别名。</p>}
        {invalid && value !== undefined && (
          <p className="lyc-rename-alert" role="alert">
            {invalid}
          </p>
        )}
        <div className="lyc-rename-total">
          <label>
            <Choice
              label="选择全部位置"
              checked={selected.size === rows.length}
              some={!!selected.size}
              toggle={() => toggle(rows)}
            />
            全选
          </label>
          <span>
            已选 {selected.size} / {rows.length} 处 · {fileCount} 个文件
          </span>
          {groups.size > 1 && (
            <select
              aria-label="筛选预览文件"
              value={pathFilter}
              title={pathFilter || '筛选预览文件，不改变已选位置'}
              onChange={(event) => {
                filter(event.currentTarget.value)
                setPage(0)
              }}
            >
              <option value="">全部文件</option>
              {[...groups].map(([path, items]) => (
                <option value={path} key={path}>
                  {path} · {items.filter((row) => selected.has(spotKey(row))).length}/{items.length}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="lyc-rename-files" ref={list}>
          {visible.groups.map(([path, display]) => {
            const items = groups.get(path)!
            const count = items.filter((row) => selected.has(spotKey(row))).length
            return (
              <section key={path} data-rename-file={path}>
                <div className="lyc-sym-path">
                  <label title={'选择文件 ' + path + ' 的全部位置'}>
                    <Choice
                      label={'选择文件 ' + path}
                      some={!!count}
                      checked={count === items.length}
                      toggle={() => toggle(items)}
                    />
                    <strong>{path}</strong>
                  </label>
                  {drafts.has(path) && <small>未保存</small>}
                  <span>
                    {count}/{items.length}
                  </span>
                  <button
                    type="button"
                    className="text-btn"
                    disabled={!count || !!invalidName}
                    aria-label={'查看差异 ' + path}
                    onClick={() => preview(items)}
                  >
                    <FileDiff size={14} />
                    差异
                  </button>
                </div>
                {display.map((row) => (
                  <RenameRow
                    key={spotKey(row)}
                    row={row}
                    checked={selected.has(spotKey(row))}
                    next={invalidName ? '' : proposed}
                    toggle={() => toggle([row])}
                  />
                ))}
              </section>
            )
          })}
        </div>
        {visible.pages > 1 && (
          <div className="lyc-rename-pages">
            <IconButton
              icon={ChevronLeft}
              label="上页重命名位置"
              size={15}
              disabled={!page}
              onClick={() => setPage(page - 1)}
            />
            <span>
              第 {page + 1} / {visible.pages} 页 · 共 {visible.total} 处
            </span>
            <IconButton
              icon={ChevronRight}
              label="下页重命名位置"
              size={15}
              disabled={page + 1 >= visible.pages}
              onClick={() => setPage(page + 1)}
            />
          </div>
        )}
      </fieldset>
      <div className="lyc-rename-feedback">
        {error && (
          <p className="lyc-rename-alert" role="alert">
            {error}
          </p>
        )}
        {verified && caution && (
          <div className="lyc-rename-caution" role="status">
            {verified.check.warnings.map((warning, i) => (
              <p key={i}>{warning}</p>
            ))}
            {!!verified.check.conflicts.length && (
              <button
                type="button"
                className="text-btn"
                onClick={() => showBindings(true)}
                disabled={!!busy}
              >
                核对符号指向{verified.check.conflicts.length === 12 ? ' · 最多 12 处' : ''}
              </button>
            )}
            {!!verified.check.issues.length && (
              <details>
                <summary>查看新增诊断</summary>
                {verified.check.issues.map((issue, i) => (
                  <p key={i}>
                    {issue.path} · {issue.line}:{issue.column} · TS{issue.code} {issue.message}
                  </p>
                ))}
              </details>
            )}
          </div>
        )}
        {caution && (
          <label className="lyc-rename-ack">
            <input
              type="checkbox"
              disabled={!!busy}
              checked={accepted}
              onChange={(e) => acknowledge(e.target.checked)}
            />
            已核对提示，仍将所选修改放入草稿
          </label>
        )}
      </div>
      <div className="lyc-rename-foot">
        <p>
          {busy
            ? busy === 'stage'
              ? '正在核对文件版本…'
              : '正在比较诊断和符号指向…'
            : stale
              ? '草稿未变。核对冲突文件后请重新分析。'
              : verified
                ? caution
                  ? '仅更新草稿，保存前需另行审阅。'
                  : '未发现新增诊断或指向变化。保存前仍可撤销。'
                : '仅更新项目草稿。保留已有编辑，不直接写入文件。'}
        </p>
        <button
          className="btn primary"
          disabled={!!invalid || !chosen.length || !!busy || (caution && !accepted)}
          onClick={() => void proceed()}
        >
          {busy ? (
            <Spinner />
          ) : stale ? (
            <RefreshCw size={15} />
          ) : verified ? (
            <Check size={15} />
          ) : (
            <ShieldCheck size={15} />
          )}
          {stale ? '重新分析' : verified ? '应用到草稿' : '预检变更'}
        </button>
      </div>
      {patch && (
        <FileDelta file={patch} unsaved={drafts.has(patch.path)} close={() => showPatch(undefined)} />
      )}
      {verified && bindings && <BindingReview verified={verified} close={() => showBindings(false)} />}
    </>
  )
}
