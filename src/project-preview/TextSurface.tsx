import { useLayoutEffect, useRef } from 'react'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
} from '@codemirror/view'
import { minimalSetup } from 'codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import { syntaxFor } from '../code/syntax'
import type { Slice, Span } from './lines'
import type { ReadingPlace } from './tabs'

const syntax = new Compartment()
const palette = new Compartment()
const wrapping = new Compartment()
const found = new Compartment()
const appearance = () => (document.documentElement.dataset.theme === 'dark' ? oneDark : [])
const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--surface)', color: 'var(--text)', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--mono)',
    lineHeight: '1.75',
    overscrollBehavior: 'contain',
    overflow: 'auto',
  },
  '.cm-content': { padding: '11px 0 35px', caretColor: 'transparent' },
  '.cm-gutters': {
    fontFamily: 'var(--mono)',
    backgroundColor: 'var(--surface)',
    color: 'var(--muted)',
    borderRight: '1px solid var(--line)',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    cursor: 'pointer',
    minWidth: '2.9em',
    paddingInline: '7px 10px',
    fontVariantNumeric: 'tabular-nums',
  },
  '.cm-line': { paddingInline: '11px 12px' },
  '.cm-activeLine,.cm-activeLineGutter': { backgroundColor: 'var(--lypf-line)' },
  '.cm-activeLineGutter': { color: 'var(--accent)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
})

export default function TextSurface({
  path,
  text,
  slice,
  focus,
  matches,
  wrap,
  plain = false,
  place,
  onSelect,
  onLine,
}: {
  path: string
  text: string
  slice: Slice
  focus?: Span
  matches: Span[]
  wrap: boolean
  plain?: boolean
  place?: ReadingPlace
  onSelect: (range: Span) => void
  onLine: (n: number, extend: boolean) => void
}) {
  const mount = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const user = useRef({ onSelect, onLine })
  user.current = { onSelect, onLine }
  const internal = useRef(false)
  const restore = useRef<ReturnType<EditorView['scrollSnapshot']> | undefined>(undefined)
  useLayoutEffect(() => {
    const host = mount.current
    if (!host) return
    const components: Extension[] = [
      EditorState.readOnly.of(true),
      EditorState.changeFilter.of(() => false),
      EditorView.editable.of(false),
      EditorState.tabSize.of(2),
      EditorView.contentAttributes.of({
        'aria-label': '只读文件 ' + path,
        'aria-readonly': 'true',
        role: 'textbox',
        'aria-multiline': 'true',
        tabindex: '0',
        spellcheck: 'false',
        autocapitalize: 'off',
        autocorrect: 'off',
        translate: 'no',
      }),
      lineNumbers({
        formatNumber: (n) => String(slice.first - 1 + n),
        domEventHandlers: {
          mousedown: (view, block, event) => {
            if ('button' in event && event.button !== 0) return false
            const n = view.state.doc.lineAt(block.from).number + slice.first - 1
            user.current.onLine(n, 'shiftKey' in event && !!event.shiftKey)
            return true
          },
        },
      }),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      minimalSetup,
      theme,
      syntax.of([]),
      palette.of(appearance()),
      wrapping.of([]),
      found.of([]),
      EditorView.updateListener.of((change) => {
        if (!change.selectionSet || internal.current) return
        const part = change.state.selection.main
        user.current.onSelect({ from: slice.from + part.from, to: slice.from + part.to })
      }),
    ]
    const state = EditorState.create({ doc: text.slice(slice.from, slice.to), extensions: components })
    const view = new EditorView({ state, parent: host })
    editor.current = view
    const prior = place?.raw
    restore.current = prior && prior.from === slice.from && prior.to === slice.to ? prior.scroll : undefined
    function remember() {
      if (!place || !view.scrollDOM.clientHeight) return
      place.raw = { from: slice.from, to: slice.to, scroll: view.scrollSnapshot() }
    }
    if (place) view.scrollDOM.addEventListener('scroll', remember, { passive: true })
    let live = true
    const style = new MutationObserver(() => {
      if (live) view.dispatch({ effects: palette.reconfigure(appearance()) })
    })
    style.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    // A cut in the middle of a giant single line has no reliable parser context.
    if (!plain && !slice.fragment)
      void syntaxFor(path)
        .then((language) => {
          if (language && live) view.dispatch({ effects: syntax.reconfigure(language) })
        })
        .catch(() => {
          /* Plain text remains usable if the optional grammar fails. */
        })
    return () => {
      if (place) {
        view.scrollDOM.removeEventListener('scroll', remember)
        remember()
      }
      live = false
      editor.current = null
      style.disconnect()
      view.destroy()
    }
  }, [path, text, slice, plain])
  useLayoutEffect(() => {
    editor.current?.dispatch({
      effects: wrapping.reconfigure(wrap && !slice.fragment ? EditorView.lineWrapping : []),
    })
  }, [wrap, slice])
  useLayoutEffect(() => {
    const view = editor.current
    if (!view) return
    const marks = matches.map((hit) => {
      const active = focus?.from === hit.from + slice.from && focus?.to === hit.to + slice.from
      return Decoration.mark({ class: active ? 'lypf-found lypf-hit' : 'lypf-found' }).range(
        hit.from,
        hit.to,
      )
    })
    view.dispatch({ effects: found.reconfigure(EditorView.decorations.of(Decoration.set(marks, true))) })
  }, [matches, slice, focus])
  useLayoutEffect(() => {
    const view = editor.current
    const resume = restore.current
    restore.current = undefined
    if (!view || (!focus && !resume)) return
    const anchor = focus ? Math.max(0, Math.min(view.state.doc.length, focus.from - slice.from)) : 0
    const head = focus ? Math.min(view.state.doc.length, Math.max(anchor, focus.to - slice.from)) : 0
    internal.current = true
    try {
      view.dispatch({
        selection: focus ? { anchor, head } : undefined,
        effects: resume ?? EditorView.scrollIntoView(anchor, { y: 'center', x: 'nearest' }),
      })
    } finally {
      internal.current = false
    }
  }, [focus, slice])
  return <div className="lypf-text" ref={mount} />
}
