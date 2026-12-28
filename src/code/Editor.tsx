import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { EditorState, Compartment, Transaction } from '@codemirror/state'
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
import type { CodeWorkspace, BufferTab } from './workspace'
import { syntaxFor } from './syntax'
import { MAX_CONTEXT_CHARS, MAX_CONTEXT_PARTS, type CodePart } from './context-parts'

export type EditorSnapshot = { state: EditorState; position: ReturnType<EditorView['scrollSnapshot']> }
export type SelectionReader = () => { parts: CodePart[]; issue?: string }
type EditorProps = {
  workspace: CodeWorkspace
  tab: BufferTab
  target?: { path: string; line: number; column: number; length?: number }
  cache: Map<string, EditorSnapshot>
  selectionReader: RefObject<SelectionReader | null>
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

export function Editor({ workspace, tab, target, cache, selectionReader }: EditorProps) {
  const mount = useRef<HTMLDivElement>(null)
  const instance = useRef<EditorView | null>(null)
  const path = tab.path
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
              {
                key: 'Mod-s',
                run: () => {
                  if (workspace.isDirty(path))
                    void workspace.save().catch((reason) => workspace.notice(reason))
                  return true
                },
              },
            ]),
            basicSetup,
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
  }, [path, workspace, cache, selectionReader])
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
      selection: { anchor: offset, head: Math.min(line.to, offset + (target.length ?? 0)) },
      effects: EditorView.scrollIntoView(offset, { y: 'center' }),
    })
    view.focus()
  }, [target, path])
  function apply(action: (view: EditorView) => unknown) {
    const view = instance.current
    if (!view) return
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
