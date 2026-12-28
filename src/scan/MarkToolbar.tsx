import { useEffect, useRef } from 'react'
import { Eraser, Eye, PenLine, Redo2, SquareDashed, Trash2, Undo2, type LucideIcon } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { Mode, Pen } from './MarkCanvas'

const tools: { name: Mode; icon: LucideIcon; title: string; hint: string }[] = [
  { name: 'mask', icon: SquareDashed, title: '遮挡', hint: '拖框盖住隐私，四周稍留余量。双指或滚轮缩放。' },
  { name: 'ink', icon: PenLine, title: '手写', hint: '用手指、触控笔或鼠标写画。' },
  { name: 'erase', icon: Eraser, title: '擦除', hint: '点一下移除一笔或一个遮挡框。长按撤销可连续回退。' },
  { name: 'inspect', icon: Eye, title: '预览', hint: '检查导出效果。放大后可拖动画面。' },
]
const colors = [
  { color: '#c52f36', name: '红色' },
  { color: '#165ad8', name: '蓝色' },
  { color: '#181921', name: '墨色' },
]
const sizes = [
  { width: 0.002, name: '细笔' },
  { width: 0.004, name: '中笔' },
  { width: 0.008, name: '粗笔' },
]
export const firstPen = { color: colors[0].color, width: sizes[1].width }

function HistoryButton({
  redo,
  disabled,
  apply,
}: {
  redo?: boolean
  disabled: boolean
  apply: () => void
}) {
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const action = useRef(apply)
  action.current = apply
  const label = redo ? '重做标记' : '撤销标记'
  const Icon = redo ? Redo2 : Undo2
  function stop() {
    window.clearTimeout(timer.current)
    timer.current = undefined
  }
  useEffect(() => {
    if (disabled) stop()
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('blur', stop)
      stop()
    }
  }, [disabled])
  return (
    <button
      type="button"
      className="icon-btn"
      title={`${label} · 长按连续操作`}
      aria-label={label}
      disabled={disabled}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return
        e.currentTarget.setPointerCapture(e.pointerId)
        stop()
        held.current = false
        function repeat() {
          held.current = true
          action.current()
          timer.current = window.setTimeout(repeat, 170)
        }
        timer.current = window.setTimeout(repeat, 520)
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if (!held.current || e.detail === 0) apply()
        held.current = false
      }}
    >
      <Icon size={17} />
    </button>
  )
}

type Props = {
  mode: Mode
  setMode: (next: Mode) => void
  pen: Pen
  setPen: (next: Pen) => void
  undo: () => void
  redo: () => void
  clear: () => void
  canUndo: boolean
  canRedo: boolean
  empty: boolean
}

export function MarkToolbar({
  mode,
  setMode,
  pen,
  setPen,
  undo,
  redo,
  clear,
  canUndo,
  canRedo,
  empty,
}: Props) {
  return (
    <>
      <div className="lys-mark-tools" role="group" aria-label="标记工具">
        {tools.map(({ name, icon: Icon, title }) => (
          <button
            key={name}
            type="button"
            aria-pressed={mode === name}
            data-scan-tool={name}
            className="lys-mark-tool"
            onClick={() => setMode(name)}
            title={title}
            aria-label={title}
          >
            <Icon size={16} />
            <span>{title}</span>
          </button>
        ))}
        <div className="lys-grow" />
        <HistoryButton apply={undo} disabled={!canUndo} />
        <HistoryButton redo apply={redo} disabled={!canRedo} />
        <IconButton icon={Trash2} size={16} label="清空本页标记" disabled={empty} onClick={clear} />
      </div>
      {mode === 'ink' ? (
        <div className="lys-mark-options">
          {colors.map(({ color, name }) => (
            <button
              type="button"
              key={color}
              aria-label={name}
              aria-pressed={pen.color === color}
              title={name}
              onClick={() => setPen({ ...pen, color })}
            >
              <i style={{ background: color }} />
            </button>
          ))}
          <span className="lys-divider" />
          {sizes.map(({ width, name }) => (
            <button
              type="button"
              key={width}
              aria-label={name}
              title={name}
              aria-pressed={pen.width === width}
              onClick={() => setPen({ ...pen, width })}
            >
              <i style={{ height: Math.round(width * 1000), width: 18 }} />
            </button>
          ))}
        </div>
      ) : (
        <p className="lys-mark-hint">{tools.find((tool) => tool.name === mode)?.hint}</p>
      )}
    </>
  )
}
