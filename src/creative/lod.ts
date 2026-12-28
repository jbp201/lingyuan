import { ModelGraph, type Imports } from './geometry'
import { levels, type Detail } from './detail'
import { manifest, type AssetPlan, type Progress } from './asset-package'
import { canvasBytes, ProductDrawing } from './drawing'
import { inspectModel } from './inspection'

export function lodCounts(plan: AssetPlan, imports: Imports) {
  return levels.map((level) => {
    if (level === 0) return { level, triangles: plan.report.triangles }
    const graph = new ModelGraph()
    try {
      graph.sync(plan.scene, imports, level)
      return { level, triangles: graph.stats().triangles }
    } finally {
      graph.dispose()
    }
  })
}

export async function lodPackage(plan: AssetPlan, imports: Imports, selected: Detail[], step: Progress) {
  const { zipSync } = await import('fflate')
  const { exportAsset } = await import('./io')
  const files: Record<string, Uint8Array> = {}
  const entries = []
  for (const level of selected) {
    await step(`生成 LOD${level} 网格与预览`)
    const name = 'model-lod' + level
    const bytes = await exportAsset(plan.scene, imports, 'glb', level)
    const drawing = new ProductDrawing(plan.scene, imports, level)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 768
    try {
      const report = level === 0 ? plan.report : inspectModel(drawing.graph.root)
      if (report.issues.some((issue) => issue.severity === 'error'))
        throw new Error(`LOD${level} 含无效网格，未导出。`)
      drawing.render(canvas, 'iso')
      files[name + '.png'] = await canvasBytes(canvas)
      files[name + '.glb'] = bytes
      entries.push({ level, file: name + '.glb', bytes: bytes.byteLength, ...report })
    } finally {
      drawing.dispose()
      canvas.width = canvas.height = 0
    }
  }
  files['report.json'] = manifest(plan, {
    guide:
      '各级是独立静态模型，使用相同的单位、原点与场景层级。内置几何体按级别重采样，导入网格保持不变。切换距离请在目标引擎中设置。',
    levels: entries,
  })
  await step('打包分级模型')
  return zipSync(files, { level: 2 })
}
