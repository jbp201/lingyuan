import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EditorView } from '@codemirror/view'
import type { BufferTab, CodeWorkspace } from '../workspace'
import type { CompilerSession } from './client'
import type { SymbolPoint, TypeHint } from './protocol'
import { savedAnchor, markSaved } from './saved-symbol'
import './alt-type.css'

type HoverPoint = SymbolPoint & { path: string; length: number }
type View = { point: HoverPoint; left: number; top: number; hint?: TypeHint; notice?: string }
type Props = {
  workspace: CodeWorkspace
  source: BufferTab
  lease: string
  idle: () => CompilerSession | undefined
  open: (point: HoverPoint) => void
}

function locate(event: PointerEvent, source: BufferTab) {
  const element = event.target
  if (!(element instanceof Element) || !element.closest('.cm-line')) return
  const host = element.closest<HTMLElement>('[data-code-editor]')
  if (!host || host.dataset.codeEditor !== source.path) return
  const view = EditorView.findFromDOM(element as HTMLElement)
  if (!view || view.composing) return
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
  const word = pos === null ? undefined : view.state.wordAt(pos)
  if (!word || word.to - word.from > 160) return
  const name = view.state.sliceDoc(word.from, word.to)
  if (!/^[$_\p{ID_Start}][$_\p{ID_Continue}]*$/u.test(name)) return
  // posAtCoords returns a nearby character in line-end whitespace too.
  const start = view.coordsAtPos(word.from, 1)
  const end = view.coordsAtPos(word.to, -1)
  if (
    !start ||
    !end ||
    Math.abs(start.top - end.top) > 1 ||
    event.clientX < Math.min(start.left, end.left) ||
    event.clientX > Math.max(start.right, end.right) ||
    event.clientY < start.top ||
    event.clientY > start.bottom
  )
    return
  const line = view.state.doc.lineAt(word.from)
  const point = {
    path: source.path,
    line: line.number,
    column: word.from - line.from + 1,
    length: word.to - word.from,
  }
  const left = Math.max(10, Math.min(start.left, window.innerWidth - 428))
  const top = start.bottom + 205 < window.innerHeight ? start.bottom + 7 : Math.max(8, start.top - 202)
  return { point, left, top, offset: word.from, view }
}

/** Hold Alt and dwell deliberately. No observer or timer runs while away
 * from this editor. Never synthesize pointer/keyboard events or change the
 * live selection in order to resolve the symbol under the pointer. */
export function AltType(props: Props) {
  const { workspace, source, lease } = props
  const marker = useRef<HTMLSpanElement>(null)
  const [card, show] = useState<View>()
  const api = useRef(props)
  api.current = props
  useLayoutEffect(() => {
    const root = marker.current?.closest<HTMLElement>('.lyc-root')
    if (!root) return
    let active: ReturnType<typeof locate>
    let timer: ReturnType<typeof setTimeout> | undefined
    let task: AbortController | undefined
    function clear() {
      if (!active) return
      active = undefined
      clearTimeout(timer)
      task?.abort()
      task = undefined
      show(undefined)
    }
    function current() {
      const state = workspace.getState()
      const writing = document.activeElement?.closest('input,textarea,select,[contenteditable=true]')
      return (
        !!active &&
        active.view.dom.isConnected &&
        !active.view.composing &&
        (!writing || active.view.dom.contains(writing)) &&
        !document.hidden &&
        document.hasFocus() &&
        !document.querySelector('dialog[open]') &&
        workspace.active === source &&
        state.project?.lease === lease &&
        !state.opening &&
        !state.writing &&
        !state.running
      )
    }
    async function inspect() {
      if (!active || !current()) {
        clear()
        return
      }
      const { point, left, top } = active
      const base = { point, left, top }
      if (!source.base || source.base.text !== source.text) {
        show({ ...base, notice: '当前文件有未保存的修改。保存后可查看此处的类型。' })
        return
      }
      const compiler = api.current.idle()
      if (!compiler) {
        show({ ...base, notice: '编译器正在使用，请稍后再试。' })
        return
      }
      const controller = (task = new AbortController())
      const { signal } = controller
      const check = () => {
        signal.throwIfAborted()
        if (!current()) throw new Error()
      }
      try {
        show({ ...base, notice: '正在查看保存版…' })
        const file = await savedAnchor(workspace, lease, source, signal)
        check()
        const input = await workspace.inspectionSources(file, signal, 'file', true, {
          progress: check,
          localOnly: true,
        })
        check()
        const result = await compiler.symbols(
          input,
          source.path,
          { mode: 'hover', line: point.line, column: point.column },
          signal,
        )
        check()
        await markSaved(workspace, source.path, input, result, signal)
        check()
        show({
          ...base,
          hint: result.hover,
          notice: result.hover ? undefined : '这里没有可展示的类型信息。',
        })
      } catch {
        if (signal.aborted) return
        if (!current()) clear()
        else show({ ...base, notice: '无法核对保存版。请检查文件，或打开符号面板重新查询。' })
      }
    }
    function move(event: PointerEvent) {
      if (
        !event.isTrusted ||
        event.pointerType !== 'mouse' ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.buttons ||
        event.getModifierState('AltGraph')
      ) {
        clear()
        return
      }
      const place = locate(event, source)
      if (!place) {
        clear()
        return
      }
      if (active?.offset === place.offset && active.view === place.view) return
      clear()
      active = place
      timer = setTimeout(() => void inspect(), 490)
    }
    function key(event: KeyboardEvent) {
      if (!active) return
      if (event.isComposing || event.defaultPrevented || event.getModifierState('AltGraph') || !current()) {
        clear()
        return
      }
      if (event.type === 'keyup') {
        if (!event.altKey || event.key === 'Alt') clear()
        return
      }
      if (event.key === 'Alt') return
      const confirm =
        event.key === 'F12' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      const { point } = active
      clear()
      if (event.key === 'Escape' || confirm) {
        event.preventDefault()
        event.stopPropagation()
        if (confirm) api.current.open(point)
      }
    }
    root.addEventListener('pointermove', move)
    root.addEventListener('pointerleave', clear)
    root.addEventListener('pointerdown', clear, true)
    root.addEventListener('compositionstart', clear, true)
    root.addEventListener('scroll', clear, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', key, true)
    window.addEventListener('blur', clear)
    window.addEventListener('resize', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      clear()
      root.removeEventListener('pointermove', move)
      root.removeEventListener('pointerleave', clear)
      root.removeEventListener('pointerdown', clear, true)
      root.removeEventListener('compositionstart', clear, true)
      root.removeEventListener('scroll', clear, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('keyup', key, true)
      window.removeEventListener('blur', clear)
      window.removeEventListener('resize', clear)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [workspace, source, lease])
  return (
    <>
      <span hidden ref={marker} />
      {card &&
        createPortal(
          <aside role="status" className="lyc-alt-type" style={{ left: card.left, top: card.top }}>
            <small>
              类型 · 保存版　{card.point.line}:{card.point.column}
            </small>
            {card.hint && <code dir="ltr">{card.hint.signature}</code>}
            {(card.notice || card.hint?.documentation) && <p>{card.notice || card.hint?.documentation}</p>}
            <small>Alt+F12 查看详情　Esc 关闭</small>
          </aside>,
          document.body,
        )}
    </>
  )
}
