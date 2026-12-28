import { useRef, useEffect, useState, type ComponentProps } from 'react'
import { Boxes, Palette } from 'lucide-react'
import type { InspectorProps } from './Properties'
import type { AssetReport } from './inspection'
import type { AssetPlan, Unit } from './asset-package'
import type { Pivot } from './bounds'
import type { Part } from './scene'
import { ProductDrawing } from './drawing'
import { productSheet } from './product-sheet'
import { PREVIEW_FACES } from './software'
import { type Detail, levelNames } from './detail'
import { SkinPicker } from './SkinPicker'

export function Inspection({ report }: { report: AssetReport }) {
  const size = report.bounds?.size ?? []
  return (
    <details className="lyg-report" data-asset-report="">
      <summary>
        <strong>
          {report.triangles.toLocaleString('zh-CN')} 个三角面 · {report.objects} 个部件
        </strong>
        <small>{report.issues.length ? `${report.issues.length} 项提示` : '展开检查'}</small>
      </summary>
      <div className="lyg-facts">
        {[
          ['顶点', report.vertices],
          ['材质', report.materials],
          ['贴图', report.textures],
          ['独立网格', report.geometries],
          ['绘制批次估计', report.draws],
        ].map(([key, value]) => (
          <span key={key}>
            {key}
            <b>{value.toLocaleString('zh-CN')}</b>
          </span>
        ))}
      </div>
      <p className="lyg-note">世界尺寸（米）　{size.map((n, i) => 'XYZ'[i] + ' ' + n).join('　')}</p>
      {report.issues.length ? (
        report.issues.map((issue) => (
          <div key={issue.title} className="lyg-finding" data-severity={issue.severity}>
            {issue.title} · {issue.total.toLocaleString('zh-CN')}
            {issue.examples.length > 0 && <small>{issue.examples.join(' / ')}</small>}
          </div>
        ))
      ) : (
        <p className="lyg-note">未发现无效面、开放边或异常绕序。</p>
      )}
      <p className="lyg-note">
        按部件检测，接缝按近似位置合并。超过 10 万面或 30
        万顶点的单个网格跳过逐边检查。未检测自相交及部件间碰撞。
      </p>
    </details>
  )
}

export function SheetPreview({ plan, editor }: { plan: AssetPlan; editor: InspectorProps['editor'] }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, warn] = useState('')
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const frame = requestAnimationFrame(() => {
      let drawing: ProductDrawing | undefined
      try {
        drawing = new ProductDrawing(plan.scene, editor.imports)
        productSheet(drawing, plan.scene, plan.report, el, true)
        warn('')
      } catch (e) {
        warn(e instanceof Error ? e.message : '无法绘制图纸。')
      } finally {
        drawing?.dispose()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, plan])
  return (
    <>
      <canvas
        className="lyg-sheet-preview"
        ref={canvas}
        role="img"
        aria-label="产品图预览"
        hidden={!!error}
      />
      <p className="lyg-note">
        {error ||
          (plan.report.triangles > PREVIEW_FACES
            ? '此处简化复杂物体，正式图纸生成时保留全部三角面。'
            : '产品图按基础色绘制，原模型贴图和材质以 GLB 为准。')}
      </p>
    </>
  )
}

export function ExportOptions({
  scope,
  selected,
  choose,
  pivot,
  rebase,
  unit,
  convert,
}: {
  scope: 'all' | 'selection'
  selected?: Part
  choose: (v: 'all' | 'selection') => void
  pivot: Pivot
  rebase: (p: Pivot) => void
  unit: Unit
  convert: (u: Unit) => void
}) {
  return (
    <div className="lyg-export-options">
      <label className="field">
        <span>导出范围</span>
        <select
          aria-label="导出范围"
          value={scope}
          onChange={(e) => {
            choose(e.target.value === 'selection' ? 'selection' : 'all')
          }}
        >
          <option value="all">全部可见</option>
          <option value="selection" disabled={!selected}>
            所选 · {selected?.name ?? '尚未选中'}
          </option>
        </select>
      </label>
      <label className="field">
        <span>模型原点</span>
        <select
          aria-label="模型原点"
          value={pivot}
          onChange={(e) =>
            rebase(e.target.value === 'center' ? 'center' : e.target.value === 'base' ? 'base' : 'world')
          }
        >
          <option value="world">世界原点</option>
          <option value="base">底面中心</option>
          <option value="center">几何中心</option>
        </select>
      </label>
      <label className="field">
        <span>场景 1 单位</span>
        <select
          aria-label="场景单位"
          value={unit}
          onChange={(e) => convert(e.target.value === 'mm' ? 'mm' : e.target.value === 'cm' ? 'cm' : 'm')}
        >
          <option value="m">1 米</option>
          <option value="cm">1 厘米</option>
          <option value="mm">1 毫米</option>
        </select>
      </label>
    </div>
  )
}

export function LevelControls({
  lod,
  level,
  detail,
  includedLevels,
  disabled,
  download,
}: {
  lod: { level: Detail; triangles: number }[]
  level: Detail
  detail: (level: Detail) => void
  includedLevels: Detail[]
  disabled: boolean
  download: () => void
}) {
  return (
    <div>
      <div className="lyg-lod-options">
        {lod.map(({ level: id, triangles }) => (
          <button
            type="button"
            key={id}
            data-lod={id}
            onClick={() => detail(id)}
            aria-pressed={level === id}
          >
            <span>
              LOD{id} · {levelNames[id]}
            </span>
            <strong>{triangles.toLocaleString('zh-CN')} 面</strong>
            <span>
              {!id
                ? '基准'
                : includedLevels.includes(id)
                  ? `减少 ${((1 - triangles / lod[0].triangles) * 100).toFixed(1)}%`
                  : '同前级'}
            </span>
          </button>
        ))}
      </div>
      <p className="lyg-note">
        只调整内置曲面、圆角和曲线的采样。导入网格、原有层级和材质保留，部件数量不变。请复核简化后的轮廓和接缝。
      </p>
      {includedLevels.length > 1 ? (
        <>
          <button
            type="button"
            data-export-scene="lod"
            className="btn primary"
            disabled={disabled}
            onClick={download}
          >
            <Boxes size={16} />
            打包 {includedLevels.length} 级模型
          </button>
          <p className="lyg-note">输出各级独立 GLB、透明预览和检查报告。请在目标引擎配置切换距离。</p>
        </>
      ) : (
        <p className="lyg-note">此范围没有可精简的内置网格。可在「模型与图纸」直接保存原始 GLB。</p>
      )}
    </div>
  )
}
export function VariantControls({
  colors,
  disable,
  download,
  limit,
  ...picker
}: ComponentProps<typeof SkinPicker> & {
  colors: [string, number][]
  disable: boolean
  download: () => void
  limit: (color: string) => void
}) {
  return (
    <div>
      {colors.length ? (
        <>
          <label className="field">
            <span>配色范围</span>
            <select value={picker.onlyColor} onChange={(e) => limit(e.target.value)}>
              <option value="">整体调色 · 保留明暗层次</option>
              {colors.map(([color, n]) => (
                <option key={color} value={color}>
                  仅 {color.toUpperCase()} · {n} 件
                </option>
              ))}
            </select>
          </label>
          <SkinPicker {...picker} />
          <p className="lyg-note">
            点色卡预览，勾选要导出的配色。保留原始材质的导入网格不改色，编辑器内原件不变。
          </p>
          <button
            className="btn primary"
            data-export-scene="variants"
            disabled={!picker.included.length || disable}
            onClick={download}
          >
            <Palette size={16} />
            打包原件 + {picker.included.length} 款配色
          </button>
          <p className="lyg-note">每款包含一份 GLB 和一张透明 PNG，压缩包另附检查报告。</p>
        </>
      ) : (
        <p className="lyg-note">没有可替换的基础色。导入的网格请先在属性中关闭「保留原始材质」。</p>
      )}
    </div>
  )
}
