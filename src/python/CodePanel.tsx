import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { basicSetup } from 'codemirror'
import { Compartment, EditorState, Prec, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, keymap, placeholder } from '@codemirror/view'
import { indentWithTab, redo, undo } from '@codemirror/commands'
import { python, pythonLanguage } from '@codemirror/lang-python'
import { oneDark } from '@codemirror/theme-one-dark'
import { Braces, FileCode2, FileUp, Redo2, Table2, Undo2 } from 'lucide-react'
import { IconButton } from '../ui/primitives'

type Selected = { text: string; fromLine: number }
export interface CodeActions {
  jump: (line: number) => void
  selection: () => Selected | undefined
  insert: (text: string) => void
}
interface Props {
  ref: Ref<CodeActions>
  code: string
  name: string
  patch: (value: string) => void
  run: (selection?: Selected) => void
  save: () => void
  error?: number
  settings: () => void
  importScript?: () => void
  importTable: () => void
}

const dark = () => (document.documentElement.dataset.theme === 'dark' ? oneDark : [])
const colors = new Compartment()
const mark = StateEffect.define<number>()
const errorLine = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const action of tr.effects)
      if (action.is(mark)) {
        if (!action.value || action.value > tr.state.doc.lines) return Decoration.none
        const line = tr.state.doc.line(action.value)
        return Decoration.set([Decoration.line({ class: 'lyp-line-error' }).range(line.from)])
      }
    return tr.docChanged ? Decoration.none : value
  },
  provide: (field) => EditorView.decorations.from(field),
})
const theme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: 'var(--py-code-size,13px)',
    backgroundColor: 'var(--surface)',
    color: 'var(--text)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { fontFamily: 'var(--mono)', caretColor: 'var(--accent)', padding: '15px 0 4em' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.78', overscrollBehavior: 'contain' },
  '.cm-gutters': {
    fontFamily: 'var(--mono)',
    backgroundColor: 'var(--surface)',
    color: 'var(--subtle)',
    border: 0,
    paddingInline: '2px',
  },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '2.7em', paddingRight: '6px' },
  '.cm-line': { paddingInline: '7px' },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--accent-soft) 58%, transparent)',
  },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--text)' },
  '.cm-search input': {
    color: 'var(--text)',
    background: 'var(--surface)',
    border: '1px solid var(--line)',
    borderRadius: '5px',
  },
  '.lyp-line-error': {
    background: 'color-mix(in srgb,var(--danger) 13%,var(--surface))',
    boxShadow: 'inset 3px 0 var(--danger)',
  },
})
const studioCompletions = pythonLanguage.data.of({
  autocomplete: (context: { matchBefore: (pattern: RegExp) => { from: number; text: string } | null }) => {
    const word = context.matchBefore(/[a-zA-Z_]\w*/)
    if (!word) return null
    return {
      from: word.from,
      options: [
        { label: 'df', type: 'variable', detail: '主数据表' },
        { label: 'params', type: 'variable', detail: '分析参数字典' },
        { label: 'files', type: 'variable', detail: '数据文件路径' },
        { label: 'display', type: 'function', detail: '展示表格', apply: 'display(df, title="分析结果")' },
        {
          label: 'plot',
          type: 'function',
          detail: '绘制图表',
          apply: 'plot(df, kind="line", title="数据趋势")',
        },
        { label: 'pd', type: 'namespace', detail: 'pandas' },
        { label: 'np', type: 'namespace', detail: 'NumPy' },
      ],
    }
  },
})
function selected(editor: EditorView): Selected | undefined {
  const { from, to } = editor.state.selection.main
  const text = editor.state.sliceDoc(from, to)
  if (text.trim()) return { text, fromLine: editor.state.doc.lineAt(from).number }
}
function cell(editor: EditorView) {
  const state = editor.state
  const doc = state.doc
  const current = doc.lineAt(state.selection.main.head)
  let start = current.number,
    end = current.number
  const separator = (n: number) => /^\s*#\s*%%/.test(doc.line(n).text)
  while (start > 1 && !separator(start)) start--
  while (end < doc.lines && !separator(end + 1)) end++
  if (start === 1 && end === doc.lines) return undefined
  return { fromLine: start, text: state.sliceDoc(doc.line(start).from, doc.line(end).to) }
}

export function CodePanel(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const [position, show] = useState({ line: 1, col: 1, selected: 0 })
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  useImperativeHandle(
    props.ref,
    () => ({
      jump(line: number) {
        const pane = view.current
        if (!pane) return
        const at = pane.state.doc.line(Math.min(Math.max(1, line), pane.state.doc.lines)).from
        pane.dispatch({
          selection: { anchor: at },
          effects: EditorView.scrollIntoView(at, { y: 'center' }),
        })
        pane.focus()
      },
      selection() {
        return view.current ? selected(view.current) : undefined
      },
      insert(text) {
        const pane = view.current
        if (!pane) return
        pane.dispatch(pane.state.replaceSelection(text))
        pane.focus()
      },
    }),
    [],
  )
  useLayoutEffect(() => {
    if (!host.current) return
    const state = EditorState.create({
      doc: latest.current.code,
      extensions: [
        Prec.highest(
          keymap.of([
            {
              key: 'Mod-Enter',
              run: (editor) => {
                latest.current.run(selected(editor))
                return true
              },
            },
            {
              key: 'Shift-Enter',
              run: (editor) => {
                latest.current.run(selected(editor) ?? cell(editor))
                return true
              },
            },
            {
              key: 'Mod-s',
              run: () => {
                latest.current.save()
                return true
              },
            },
            indentWithTab,
          ]),
        ),
        basicSetup,
        placeholder('输入或粘贴 Python 代码'),
        python(),
        studioCompletions,
        errorLine,
        theme,
        colors.of(dark()),
        EditorView.lineWrapping,
        EditorState.tabSize.of(4),
        EditorView.contentAttributes.of({
          spellcheck: 'false',
          'aria-label': 'Python 代码',
          autocapitalize: 'off',
          autocomplete: 'off',
        }),
        EditorView.updateListener.of((change) => {
          if (change.docChanged) latest.current.patch(change.state.doc.toString())
          if (!change.docChanged && !change.selectionSet) return
          const { head, from, to } = change.state.selection.main
          const line = change.state.doc.lineAt(head)
          show({ line: line.number, col: head - line.from + 1, selected: to - from })
        }),
      ],
    })
    const pane = new EditorView({ parent: host.current, state })
    view.current = pane
    const observer = new MutationObserver(() => pane.dispatch({ effects: colors.reconfigure(dark()) }))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      observer.disconnect()
      view.current = null
      pane.destroy()
    }
  }, [])
  useLayoutEffect(() => {
    view.current?.dispatch({ effects: mark.of(props.error ?? 0) })
  }, [props.error])
  return (
    <section className="lyp-code" aria-label="脚本编辑器">
      <div className="lyp-strip">
        <FileCode2 className="accent" size={16} />
        <strong>{props.name}.py</strong>
        <IconButton
          icon={Undo2}
          size={15}
          label="撤销"
          onClick={() => view.current && undo(view.current)}
        />
        <IconButton
          icon={Redo2}
          size={15}
          label="重做"
          onClick={() => view.current && redo(view.current)}
        />
        <button className="lyp-code-settings" onClick={props.settings}>
          <Braces size={15} />
          参数
        </button>
      </div>
      <div className="lyp-editor-wrap">
        <div ref={host} className="lyp-editor" data-python-code="" />
        {props.importScript && !props.code && (
          <div className="lyp-editor-import">
            <button className="text-btn" type="button" onClick={props.importScript}>
              <FileUp size={16} />
              导入脚本
            </button>
            <button className="text-btn" type="button" onClick={props.importTable}>
              <Table2 size={16} />
              导入表格
            </button>
          </div>
        )}
      </div>
      <div className="lyp-shortcuts" aria-label="快捷符号">
        {['    ', '(', ')', '[', ']', ':', '=', '"', '_', '#', ',', '.'].map((symbol) => (
          <button
            key={symbol}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              const pane = view.current
              if (pane) {
                pane.dispatch(pane.state.replaceSelection(symbol))
                pane.focus()
              }
            }}
          >
            {symbol.trim() || '缩进'}
          </button>
        ))}
      </div>
      <div className="lyp-status">
        <span>
          行 {position.line}，列 {position.col}
        </span>
        {position.selected ? (
          <button onClick={() => props.run(view.current ? selected(view.current) : undefined)}>
            运行选中 · {position.selected} 字符
          </button>
        ) : (
          <span className="lyp-key-tip">Ctrl + Enter 运行</span>
        )}
        <span>UTF-8</span>
      </div>
    </section>
  )
}
