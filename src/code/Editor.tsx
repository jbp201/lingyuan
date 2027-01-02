import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { EditorSelection, EditorState, Compartment, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import {
  copyLineDown,
  cursorCharLeft,
  cursorCharRight,
  indentLess,
  indentMore,
  redo,
  selectLine,
  toggleComment,
  undo,
} from '@codemirror/commands'
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  IndentDecrease,
  IndentIncrease,
  MessageSquareCode,
  Redo2,
  TextSelect,
  Undo2,
} from 'lucide-react'
import type { CodeWorkspace, BufferTab, DraftBatch } from './workspace'
import { inverseEdits, type DraftFile } from './draft-edits'
import { syntaxFor } from './syntax'
import { MAX_CONTEXT_CHARS, MAX_CONTEXT_PARTS, type CodePart } from './context-parts'

export type EditorSnapshot = { state: EditorState; position: ReturnType<EditorView['scrollSnapshot']> }
export type SelectionReader = () => { parts: CodePart[]; issue?: string }
type EditorProps = {
  workspace: CodeWorkspace
  save: () => void
  tab: BufferTab
  target?: { path: string; line: number; column: number; length?: number }
  cache: Map<string, EditorSnapshot>
  selectionReader: RefObject<SelectionReader | null>
  draftBatch?: DraftBatch
  /** A single-file surface must not undo or redo a project-wide batch. */
  singleFile?: { phrases: Record<string, string> }
}

function batchTransaction(state: EditorState, file: DraftFile, expected: string, selectName: boolean) {
  const text = state.doc.toString()
  const edits =
    text === file.before && expected === file.text
      ? file.edits
      : text === file.text && expected === file.before
        ? inverseEdits(file)
        : undefined
  if (!edits) return
  const changes = state.changes(edits.map(({ from, to, insert }) => ({ from, to, insert })))
  const range = state.selection.main
  const match = selectName && edits.find((edit) => edit.from <= range.from && range.to <= edit.to)
  const start = match ? changes.mapPos(match.from, -1) + match.offset : 0
  const end = start + (match ? match.length : 0)
  return state.update({
    changes,
    selection: match
      ? state.selection
          .map(changes)
          .replaceRange(
            range.anchor > range.head
              ? EditorSelection.range(end, start)
              : EditorSelection.range(start, end),
          )
      : undefined,
    annotations: Transaction.addToHistory.of(false),
  })
}
const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--surface)', color: 'var(--text)', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { fontFamily: 'var(--mono)', caretColor: 'var(--accent)', padding: '12px 0 28px' },
  '.cm-scroller': {
    fontFamily: 'var(--mono)',
    lineHeight: '1.72',
    overscrollBehavior: 'contain',
    overflow: 'auto',
  },
  '.cm-gutters': {
    fontFamily: 'var(--mono)',
    backgroundColor: 'var(--surface)',
    color: 'var(--subtle)',
    border: '0',
    paddingInline: '4px 6px',
  },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '3em', paddingRight: '8px' },
  '.cm-line': { paddingInline: '8px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--accent-soft)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--text)' },
  '.cm-search input': {
    color: 'var(--text)',
    background: 'var(--surface)',
    border: '1px solid var(--line)',
    borderRadius: '6px',
  },
})
const languages = new Compartment()
const colors = new Compartment()
const darkTheme = () => (document.documentElement.dataset.theme === 'dark' ? oneDark : [])

function batchHistory(workspace: CodeWorkspace, path: string, forward: boolean) {
  const { draftBatch, undoneBatch } = workspace.getState()
  const batch = forward ? undoneBatch : draftBatch
  if (!batch?.entries.some((entry) => entry.next.path === path)) return false
  // After subsequent edits, CodeMirror must undo those first. A batch is
  // reversed only while all of its documents still match the applied edits.
  if (!forward && !workspace.canRevertBatch()) return false
  try {
    if (forward) void workspace.redoBatch().catch((reason) => workspace.notice(reason))
    else workspace.revertBatch()
  } catch (reason) {
    workspace.notice(reason)
  }
  return true
}

function coordinates(state: EditorState, { from, to } = state.selection.main) {
  const start = state.doc.lineAt(from)
  const end = state.doc.lineAt(to)
  return {
    fromLine: start.number,
    fromColumn: from - start.from + 1,
    toLine: end.number,
    toColumn: to - end.from + 1,
  }
}
function selection(workspace: CodeWorkspace, path: string, state: EditorState, changed = false) {
  const { from, to } = state.selection.main
  const source = changed ? state.doc.toString() : (workspace.active?.text ?? state.doc.toString())
  workspace.update(path, source, state.sliceDoc(from, to), coordinates(state))
}

// Capture secondary selections on demand. Normal cursor updates keep the existing single-range cost.
function selectedParts(state: EditorState, path: string, dirty: boolean): ReturnType<SelectionReader> {
  const ranges = state.selection.ranges.filter((range) => !range.empty)
  if (ranges.length > MAX_CONTEXT_PARTS)
    return {
      parts: [],
      issue: '编辑器中有 ' + ranges.length + ' 个选区，请缩减至 ' + MAX_CONTEXT_PARTS + ' 个以内。',
    }
  if (ranges.reduce((n, r) => n + r.to - r.from, 0) > MAX_CONTEXT_CHARS)
    return { parts: [], issue: '选区合计超过 24,000 个字符，请缩小范围。' }
  const parts: CodePart[] = []
  for (const range of ranges) {
    const text = state.sliceDoc(range.from, range.to)
    if (text.trim())
      parts.push({
        ...coordinates(state, range),
        path,
        text,
        dirty,
        kind: 'code',
        whole: range.from === 0 && range.to === state.doc.length,
      })
  }
  return { parts }
}

const actions = [
  [Undo2, '撤销编辑', undo],
  [Redo2, '重做编辑', redo],
  [ArrowLeft, '向左移动', cursorCharLeft],
  [ArrowRight, '向右移动', cursorCharRight],
  [TextSelect, '选中当前行', selectLine],
  [Copy, '复制一行到下方', copyLineDown],
  [IndentIncrease, '增加缩进', indentMore],
  [IndentDecrease, '减少缩进', indentLess],
  [MessageSquareCode, '切换注释', toggleComment],
] as const
function insert(view: EditorView, pair: string) {
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, to)
  if (pair.length === 1) view.dispatch(view.state.replaceSelection(pair))
  else
    view.dispatch({
      changes: { from, to, insert: pair[0] + text + pair[1] },
      selection: { anchor: from + 1, head: to + 1 },
      scrollIntoView: true,
    })
}

export function Editor({
  workspace,
  save,
  tab,
  target,
  cache,
  selectionReader,
  draftBatch,
  singleFile,
}: EditorProps) {
  const mount = useRef<HTMLDivElement>(null)
  const instance = useRef<EditorView | null>(null)
  const previous = useRef<DraftBatch | undefined>(undefined)
  const path = tab.path
  // Apply exact edits to the live view and inactive snapshots. Replacing the
  // entire document would invalidate unrelated selections and prior undo steps.
  useLayoutEffect(() => {
    const batch = draftBatch ?? previous.current
    previous.current = draftBatch
    if (!batch) return
    const tabs = new Map(workspace.getState().tabs.map((t) => [t.path, t]))
    for (const { change } of batch.entries) {
      const target = tabs.get(change.path)
      const saved = cache.get(change.path)
      if (!target) {
        cache.delete(change.path)
        continue
      }
      const view = target.path === workspace.getState().active ? instance.current : null
      const state = view?.state ?? saved?.state
      if (!state) continue
      const tx = batchTransaction(state, change, target.text, batch.kind === 'rename')
      if (!tx) continue
      if (view) view.dispatch(tx)
      else if (saved)
        cache.set(change.path, {
          state: tx.state,
          position: saved.position.map(tx.changes) ?? saved.position,
        })
    }
  }, [draftBatch, cache, workspace])
  useLayoutEffect(() => {
    if (!mount.current) return
    const initial = workspace.active?.text ?? ''
    const entry = cache.get(path)
    const cached = entry?.state.doc.toString() === initial ? entry : undefined
    const state = cached
      ? cached.state
      : EditorState.create({
          doc: initial,
          extensions: [
            keymap.of([
              { key: 'Mod-z', run: () => !singleFile && batchHistory(workspace, path, false) },
              { key: 'Mod-Shift-z', run: () => !singleFile && batchHistory(workspace, path, true) },
              { key: 'Mod-y', run: () => !singleFile && batchHistory(workspace, path, true) },
              {
                key: 'Mod-s',
                run: () => {
                  if (workspace.isDirty(path)) save()
                  return true
                },
              },
            ]),
            basicSetup,
            singleFile ? EditorState.phrases.of(singleFile.phrases) : [],
            theme,
            EditorView.lineWrapping,
            languages.of([]),
            colors.of(darkTheme()),
            EditorState.tabSize.of(2),
            EditorView.contentAttributes.of({
              spellcheck: 'false',
              autocapitalize: 'off',
              autocorrect: 'off',
              'aria-label': '编辑 ' + path,
            }),
            EditorView.updateListener.of((change) => {
              if (!change.docChanged && !change.selectionSet) return
              selection(workspace, path, change.state, change.docChanged)
            }),
          ],
        })
    const view = new EditorView({ parent: mount.current, state, scrollTo: cached?.position })
    instance.current = view
    selectionReader.current = () => selectedParts(view.state, path, workspace.isDirty(path))
    const switchTheme = () => view.dispatch({ effects: colors.reconfigure(darkTheme()) })
    if (cached) switchTheme()
    selection(workspace, path, view.state)
    const observer = new MutationObserver(switchTheme)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    let alive = true
    void syntaxFor(path)
      .then((value) => {
        if (alive && value) view.dispatch({ effects: languages.reconfigure(value) })
      })
      .catch((error) => {
        if (alive) workspace.notice(error)
      })
    return () => {
      alive = false
      observer.disconnect()
      if (workspace.getState().tabs.some((item) => item.path === path))
        cache.set(path, { state: view.state, position: view.scrollSnapshot() })
      else cache.delete(path)
      instance.current = null
      selectionReader.current = null
      view.destroy()
    }
  }, [path, workspace, cache, selectionReader, save, singleFile])
  useEffect(() => {
    const view = instance.current
    if (!view || view.state.doc.toString() === tab.text) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: tab.text },
      annotations: Transaction.addToHistory.of(false),
    })
  }, [tab.text])
  useEffect(() => {
    const view = instance.current
    if (!view || !target || target.path !== path) return
    const line = view.state.doc.line(Math.min(Math.max(1, target.line), view.state.doc.lines))
    const offset = Math.min(line.to, line.from + Math.max(0, target.column - 1))
    view.dispatch({
      selection: {
        anchor: offset,
        head: Math.min(singleFile ? view.state.doc.length : line.to, offset + (target.length ?? 0)),
      },
      effects: EditorView.scrollIntoView(offset, { y: 'center' }),
    })
    view.focus()
  }, [target, path, singleFile])
  function apply(action: (view: EditorView) => unknown) {
    const view = instance.current
    if (!view) return
    if (
      !singleFile &&
      (action === undo || action === redo) &&
      batchHistory(workspace, path, action === redo)
    )
      return
    action(view)
    view.focus()
  }
  return (
    <>
      <div className="lyc-editor" ref={mount} data-code-editor={path} />
      <div className="lyc-mobile-keys" aria-label="代码编辑快捷键">
        {actions.map(([Icon, title, command]) => (
          <button
            key={title}
            title={title}
            aria-label={title}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => apply(command)}
          >
            <Icon size={16} />
          </button>
        ))}
        {['()', '[]', '{}', '""', "''", ':', ';', '=', ',', '.', '_', '/', '<', '>', '#', '|'].map(
          (symbol) => (
            <button
              key={symbol}
              aria-label={'插入 ' + symbol}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => apply((view) => insert(view, symbol))}
            >
              {symbol}
            </button>
          ),
        )}
      </div>
    </>
  )
}
