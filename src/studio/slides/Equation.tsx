import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { render } from 'katex'
import 'katex/dist/katex.min.css'
import type { Piece } from './typography'
import { formulaFragments } from './math-text'

export default function Equation({ piece }: { piece: Piece }) {
  const label = useRef<HTMLDivElement>(null)
  const { x, y, w, h, value = '', align, color, bold, size = 24 } = piece
  useLayoutEffect(() => {
    const host = label.current!
    const output: Node[] = []
    for (const atom of formulaFragments(value)) {
      if (typeof atom === 'string') {
        output.push(document.createTextNode(atom))
        continue
      }
      const span = document.createElement('span')
      try {
        render(atom.source, span, {
          displayMode: atom.display,
          throwOnError: true,
          strict: false,
          trust: false,
          maxExpand: 400,
          maxSize: 40,
        })
        output.push(span)
      } catch {
        output.push(document.createTextNode(atom.raw))
      }
    }
    host.replaceChildren(...output)
    let live = true
    const fit = () => {
      if (!live) return
      host.style.fontSize = size + 'px'
      for (let i = 0; i < 3; i++) {
        const ratio = Math.min(1, w / Math.max(1, host.scrollWidth), h / Math.max(1, host.scrollHeight))
        if (ratio >= 0.995) return
        host.style.fontSize = Math.max(11, Math.floor(ratio * parseFloat(host.style.fontSize))) + 'px'
      }
    }
    fit()
    void document.fonts.ready.then(fit)
    return () => {
      live = false
    }
  }, [value, w, h, size])
  const style: CSSProperties = {
    color,
    fontSize: size,
    fontWeight: bold ? 650 : 420,
    textAlign: align || 'left',
    width: '100%',
    lineHeight: 1.36,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  }
  return (
    <foreignObject x={x} y={y} width={w} height={h}>
      <div style={{ display: 'flex', height: '100%', alignItems: 'center' }}>
        <div ref={label} style={style} className="lyx-slide-math" />
      </div>
    </foreignObject>
  )
}
