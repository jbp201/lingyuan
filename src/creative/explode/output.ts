import { units } from '../asset-package'
import { offsetModel } from '../bounds'
import type { Imports } from '../geometry'
import { exportAsset } from '../io'
import { newScene, saveScene } from '../library'
import { MAX_SOURCE, safeTitle, type SaveFile } from '../scene'
import type { View } from './Viewer'
import { project, type Plan } from './plan'
import { encode, type Recipe } from './recipe'
import type { Pages } from './pages'

export type Format = 'copy' | 'project' | 'glb' | 'xlsx' | 'png' | 'zip' | 'recipe' | 'pdf'
export interface Job {
  plan: Plan
  recipe: Recipe
  view: View | null
  imports: Imports
  account: string
  title: string
  save: SaveFile
  pages?: Pages
  signal: AbortSignal
  warn: (message: string) => void
  progress: (text: string, writing?: boolean) => Promise<void>
}

export async function output(format: Format, job: Job) {
  const { plan, recipe, view, imports, account, title, save, progress } = job
  const { unit } = recipe.notes
  const base = safeTitle(plan.inventory.scene.title).slice(0, 75) + '-拆解'
  const glb = async () => {
    await progress('生成可旋转的动画模型')
    const scope = project(plan, plan.lens, true)
    const { scene } = offsetModel(scope, plan.bounds, 'world', units[unit])
    return exportAsset(scene, imports, 'animation', 0, plan.clip?.id)
  }
  const xlsx = async () => {
    await progress('编制用量和工序表')
    const { workbook } = await import('./workbook')
    return workbook(plan, recipe)
  }
  const png = async () => {
    await progress('绘制当前帧')
    if (!view) throw new Error('预览尚未就绪，请稍后重试。')
    return view.photo()
  }
  const file = async (ext: string, mime: string, bytes: Uint8Array) => {
    await progress('选择保存位置', true)
    await save(base + ext, mime, bytes)
  }
  if (format === 'copy' || format === 'project') {
    const scene = project(plan, view?.camera())
    scene.title = title.trim() || scene.title
    if (format === 'project') {
      await progress('整理可编辑项目')
      const bytes = new TextEncoder().encode(JSON.stringify(scene))
      if (bytes.length > MAX_SOURCE) throw new Error('项目文件超过 24 MiB，请缩小范围或减少内嵌模型。')
      await progress('选择保存位置', true)
      return save(safeTitle(scene.title) + '.ly3d', 'application/json', bytes)
    }
    let cover: string | undefined
    try {
      cover = view?.preview()
    } catch {
      /* A cover is optional, e.g. after WebGL context loss. */
    }
    await progress('保存独立动作项目', true)
    return saveScene(account, newScene(scene), cover)
  }
  if (format === 'recipe') return file('.lyexplode.json', 'application/json', encode(plan, recipe))
  if (format === 'pdf') {
    if (!view || !job.pages || !plan.clip) throw new Error('请先确认可播放的拆解步骤。')
    await progress('准备图解')
    const { guide } = await import('./guide')
    const { bytes, warnings } = await guide(plan, recipe, job.pages, view, job.signal, progress)
    if (warnings.length) job.warn(warnings.join(' '))
    return file('-图解.pdf', 'application/pdf', bytes)
  }
  if (format === 'glb') return file('.glb', 'model/gltf-binary', await glb())
  if (format === 'png') return file('.png', 'image/png', await png())
  if (format === 'xlsx')
    return file('.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', await xlsx())
  const image = await png()
  const model = await glb()
  const book = await xlsx()
  const { zipSync } = await import('fflate')
  await progress('打包动画、图像、清单和编排')
  const guide = [
    '灵元创作工坊 · 部件拆解演示',
    '',
    'model.glb    使用支持动画的三维查看器，选「拆解与复装」。可自行旋转和缩放。',
    'view.png     当前帧与导出时的视角、编号显示设置。视野外或密集位置的引线可能省略。',
    'parts.xlsx   备料清单、逐件位置、拆解与复装及核对说明。A 为操作组件，P 为料项。',
    'plan.lyexplode.json    打开相应灵元源项目，在「部件拆解」内导入编排。文件中没有网格资源。',
    '',
    '操作清单和位移按 ' +
      unit +
      ' 记录，GLB 换算为米。动画按 30 帧/秒制作，第 ' +
      plan.spread +
      ' 帧完全展开，第 ' +
      plan.total +
      ' 帧回到合拢姿态。',
    '本包按模型网格统计，未经实物校验。包围盒提示无法替代对结构和工序的人工复核。',
    '文件含项目名、层级、可见部件的名称及已填写的说明。请按需保管。',
  ].join('\r\n')
  const data = zipSync(
    {
      'model.glb': [model, { level: 0 }],
      'view.png': [image, { level: 0 }],
      'parts.xlsx': [book, { level: 0 }],
      'plan.lyexplode.json': encode(plan, recipe),
      'README.txt': new TextEncoder().encode('\uFEFF' + guide),
    },
    { level: 3 },
  )
  return file('.zip', 'application/zip', data)
}
