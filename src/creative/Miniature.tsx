import { useEffect, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { ProductDrawing } from './drawing'
import type { Imports } from './geometry'
import { PREVIEW_FACES } from './software'
import type { SceneData, ViewSide } from './scene'
import type { Detail } from './detail'

const empty: Imports = new Map()

export function Miniature({
  scene,
  imports = empty,
  side = 'iso',
  label = '模型预演',
  level = 0,
}: {
  scene: SceneData
  imports?: Imports
  side?: ViewSide
  label?: string
  level?: Detail
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [issue, fail] = useState('')
  const [proxy, approximate] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const canvas = ref.current
      if (!canvas) return
      let drawing: ProductDrawing | undefined
      try {
        drawing = new ProductDrawing(scene, imports, level)
        approximate(drawing.graph.stats().triangles > PREVIEW_FACES)
        drawing.render(canvas, side, { exact: false, shadow: true })
        fail('')
      } catch (error) {
        fail(error instanceof Error ? error.message : '无法预览当前部件。')
      } finally {
        drawing?.dispose()
      }
    })
    return () => cancelAnimationFrame(id)
  }, [scene, imports, side, level])
  return (
    <div className="lyg-miniature">
      <canvas ref={ref} role="img" aria-label={label} width={620} height={428} hidden={!!issue} />
      {issue ? (
        <p>
          <TriangleAlert size={15} />
          {issue}
        </p>
      ) : (
        proxy && <small>预览已简化，模型保留完整网格</small>
      )}
    </div>
  )
}
