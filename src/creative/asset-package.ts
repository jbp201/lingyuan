import type { Imports } from './geometry'
import { inspectScene, type AssetReport } from './inspection'
import { measure, offsetModel, visibleScene, type Pivot } from './bounds'
import { ProductDrawing, canvasBytes } from './drawing'
import { exportAsset, objBundle } from './io'
import { directions, productSheet, sharedSpan } from './product-sheet'
import { skinScene, type Skin } from './skins'
import type { SceneData, Vec3 } from './scene'

export const units = { m: 1, cm: 0.01, mm: 0.001 }
export type Unit = keyof typeof units
export type AssetPlan = {
  scene: SceneData
  report: AssetReport
  pivot: Pivot
  unit: Unit
  offset: Vec3
}
export function prepareAsset(
  source: SceneData,
  imports: Imports,
  id: string | undefined,
  pivot: Pivot,
  unit: Unit,
): AssetPlan {
  const visible = visibleScene(source, id ? [id] : undefined)
  if (id) visible.title = visible.parts.find((p) => p.id === id)?.name ?? source.title
  const box = measure(visible, imports)
  const { scene, offset } = offsetModel(visible, box, pivot, units[unit])
  const report = inspectScene(scene, imports)
  return { scene, report, pivot, offset, unit }
}

export function manifest(plan: AssetPlan, extra: Record<string, unknown> = {}) {
  return new TextEncoder().encode(
    JSON.stringify(
      {
        format: 'lingyuan.asset-report',
        version: 1,
        name: plan.scene.title,
        coordinates: {
          handedness: 'right',
          up: '+Y',
          front: '+Z',
          sourceUnit: plan.unit,
          unit: 'm',
          pivot: plan.pivot,
          sourceOffset: plan.offset,
        },
        ...plan.report,
        inspection:
          '每个网格按位置焊接后的边计数，单网格超过 10 万面或 30 万顶点时跳过边检查。不含自相交或碰撞检查。',
        ...extra,
      },
      null,
      2,
    ),
  )
}

export type Progress = (label: string) => Promise<void>
export async function productPng(plan: AssetPlan, imports: Imports) {
  const drawing = new ProductDrawing(plan.scene, imports)
  const canvas = document.createElement('canvas')
  try {
    productSheet(drawing, plan.scene, plan.report, canvas)
    return await canvasBytes(canvas)
  } finally {
    canvas.width = canvas.height = 0
    drawing.dispose()
  }
}

export async function bundle(plan: AssetPlan, imports: Imports, step: Progress) {
  const { zipSync } = await import('fflate')
  await step('导出二进制模型')
  const glb = await exportAsset(plan.scene, imports, 'glb')
  await step('转换 OBJ 与材质')
  const drawing = new ProductDrawing(plan.scene, imports)
  const canvas = document.createElement('canvas')
  try {
    const files: Record<string, Uint8Array> = {
      'model.glb': glb,
      ...objBundle(drawing.graph.root, 'model'),
      'report.json': manifest(plan, {
        guide:
          'model.glb 含完整静态网格与支持的材质。model.obj 和 model.mtl 仅含基本材质，坐标数值以米计。views 内三视图使用相同正交比例，采用基础色。',
      }),
    }
    await step('绘制产品图')
    productSheet(drawing, plan.scene, plan.report, canvas)
    files['sheet.png'] = await canvasBytes(canvas)
    canvas.width = canvas.height = 1536
    const span = sharedSpan(drawing)
    for (const [i, dir] of directions.entries()) {
      await step(`渲染透明视图 ${i + 1} / 4`)
      drawing.render(canvas, dir, { span: dir === 'iso' ? undefined : span })
      files[`views/${dir}.png`] = await canvasBytes(canvas)
    }
    await step('打包模型与图纸')
    return zipSync(files, { level: 2 })
  } finally {
    drawing.dispose()
    canvas.width = canvas.height = 0
  }
}

export async function variations(
  plan: AssetPlan,
  imports: Imports,
  selected: Skin[],
  onlyColor: string,
  step: Progress,
) {
  const { zipSync } = await import('fflate')
  const files: Record<string, Uint8Array> = {}
  const variations = [
    { scene: plan.scene, slug: 'original' },
    ...selected.map((skin) => ({ scene: skinScene(plan.scene, skin, onlyColor), slug: skin.id })),
  ]
  for (const [i, { scene, slug }] of variations.entries()) {
    await step(`导出配色 ${i + 1} / ${variations.length}`)
    files[slug + '.glb'] = await exportAsset(scene, imports, 'glb')
    const drawing = new ProductDrawing(scene, imports)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 768
    try {
      drawing.render(canvas, 'iso')
      files[slug + '.png'] = await canvasBytes(canvas)
    } finally {
      drawing.dispose()
      canvas.width = canvas.height = 0
    }
  }
  files['report.json'] = manifest(plan, {
    sourceColor: onlyColor || 'all',
    variants: selected,
    guide:
      'original.glb 为基准版。每款配色包含同一坐标和尺寸的独立 GLB 与透明预览图。检查统计以基准版为准。',
  })
  await step('打包配色')
  return zipSync(files, { level: 2 })
}
