import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { BoardData } from '../board/contracts'
import { Art } from '../board/Art'
import { drawing } from '../board/geometry'
import { sceneSvg } from '../board/output'
import { encode } from './shared'

/** A detached render of the same vector primitives as the editor. No SVG imports or external assets. */
export function boardSvg(data: BoardData) {
  const host = document.createElement('div')
  const root = createRoot(host)
  const scene = drawing(data)
  try {
    flushSync(() =>
      root.render(
        <svg>
          <Art data={data} scene={scene} />
        </svg>,
      ),
    )
    const group = host.querySelector<SVGGElement>('svg > g')
    if (!group) throw new Error('白板渲染失败，请打开白板检查内容。')
    return encode(sceneSvg(group, scene.bounds, data, false))
  } finally {
    root.unmount()
  }
}
