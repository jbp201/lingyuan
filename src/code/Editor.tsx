import { useEffect, useLayoutEffect, useRef } from 'react'
import { EditorState, Compartment, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import type { CodeWorkspace, BufferTab } from './workspace'
import { syntaxFor } from './syntax'

type EditorProps = {
  workspace: CodeWorkspace
  tab: BufferTab
  target?: { path: string; line: number; column: number }
  cache: Map<string, EditorState>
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

export function Editor({ workspace, tab, target, cache }: EditorProps) {
  const mount = useRef<HTMLDivElement>(null)
  const instance = useRef<EditorView | null>(null)
  const path = tab.path
  useLayoutEffect(() => {
    if (!mount.current) return
    const cached = cache.get(path)
    const initial = workspace.active?.text ?? ''
    const state =
      cached?.doc.toString() === initial
        ? cached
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
              EditorView.contentAttributes.of({ spellcheck: 'false', 'aria-label': '编辑 ' + path }),
              EditorView.updateListener.of((change) => {
                if (!change.docChanged && !change.selectionSet) return
                const { from, to } = change.state.selection.main
                workspace.update(path, change.state.doc.toString(), change.state.sliceDoc(from, to))
              }),
            ],
          })
    const view = new EditorView({ parent: mount.current, state })
    instance.current = view
    const switchTheme = () => view.dispatch({ effects: colors.reconfigure(darkTheme()) })
    if (cached) {
      switchTheme()
      const { from, to } = view.state.selection.main
      workspace.update(path, view.state.doc.toString(), view.state.sliceDoc(from, to))
    }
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
      if (workspace.getState().tabs.some((item) => item.path === path)) cache.set(path, view.state)
      else cache.delete(path)
      instance.current = null
      view.destroy()
    }
  }, [path, workspace, cache])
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
      selection: { anchor: offset },
      effects: EditorView.scrollIntoView(offset, { y: 'center' }),
    })
    view.focus()
  }, [target, path])
  return <div className="lyc-editor" ref={mount} data-code-editor={path} />
}
