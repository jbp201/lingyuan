import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Box,
  Braces,
  Boxes,
  ClipboardCheck,
  Clapperboard,
  Download,
  ImageDown,
  Layers3,
  Triangle,
  type LucideIcon,
} from 'lucide-react'
import { Modal, Spinner } from '../ui/primitives'
import { safeTitle, type SaveFile } from './scene'
import { canvasBytes } from './drawing'
import { exportAsset } from './io'
import type { InspectorProps } from './Properties'
import type { Pivot } from './bounds'
import { bundle, manifest, prepareAsset, productPng, variations, type Unit } from './asset-package'
import { paintColors, skins, skinScene } from './skins'
import { Options } from './Inputs'
import { Miniature } from './Miniature'
import './delivery.css'
import { ExportOptions, LevelControls, VariantControls, Inspection, SheetPreview } from './DeliveryPanels'
import { type Detail } from './detail'
import { lodCounts, lodPackage } from './lod'
import { secondText } from './motion'

type MenuProps = Pick<InspectorProps, 'editor' | 'stage'> & {
  save: SaveFile
  close: () => void
  clipId?: string
}
type Tab = 'model' | 'variants' | 'lod' | 'source'
type Output =
  'glb' | 'animation' | 'obj' | 'sheet' | 'bundle' | 'audit' | 'variants' | 'lod' | 'png' | 'json'
type Entry = [Output, string, string, LucideIcon]
const files: Entry[] = [
  ['bundle', '完整资源包', '静态 GLB、OBJ + MTL、产品图、4 张透明视图与检查报告', Boxes],
  ['glb', 'GLB 模型', '静态基础造型、层级、标准材质和内嵌贴图', Box],
  ['obj', 'OBJ + MTL', 'ZIP 压缩包，烘焙世界变换与基础材质，不含贴图', Triangle],
  ['sheet', '多视图产品图', '2160 × 1620 PNG，轴测与等比例三视图', Layers3],
  ['audit', '模型检查报告', 'JSON，包含尺寸、面数与几何检查结果', ClipboardCheck],
]
const sourceFiles: Entry[] = [
  ['png', 'PNG 效果图', '按工作台当前取景导出，长边 2048 像素', ImageDown],
  ['json', '灵元项目', '完整场景、动作、隐藏对象和内嵌原模型，用于继续编辑', Braces],
]

export function ExportMenu({ editor, stage, save, close, clipId }: MenuProps) {
  const [scene] = useState(editor.scene)
  const [selected] = useState(editor.active)
  const [scope, choose] = useState<'all' | 'selection'>('all')
  const [pivot, rebase] = useState<Pivot>('world')
  const [unit, convert] = useState<Unit>('m')
  const [tab, switchTo] = useState<Tab>('model')
  const [animation, chooseAnimation] = useState(clipId ?? '')
  const [skin, preview] = useState(skins[0])
  const [options, setOptions] = useState(skins)
  const [level, detail] = useState<Detail>(0)
  const [included, include] = useState(() => skins.map((s) => s.id))
  const [onlyColor, limit] = useState('')
  const [transparent, clear] = useState(false)
  const [busy, working] = useState('')
  const [failed, warn] = useState('')
  const pending = useRef<AbortController | null>(null)
  const result = useMemo(() => {
    try {
      const plan = prepareAsset(
        scene,
        editor.imports,
        scope === 'selection' ? selected?.id : undefined,
        pivot,
        unit,
      )
      return { plan, colors: paintColors(plan.scene) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : '无法生成导出数据。' }
    }
  }, [scene, editor.imports, scope, selected, unit, pivot])
  const { plan, colors } = result
  const clips = plan?.scene.animations ?? []
  const chosen = clips.find((c) => c.id === animation)
  const missing = !!animation && !chosen
  const blocked = plan?.report.issues.some((issue) => issue.severity === 'error')
  const previewScene = useMemo(
    () => (plan ? skinScene(plan.scene, skin, onlyColor) : undefined),
    [plan, skin, onlyColor],
  )
  const lod = useMemo(
    () => (plan && tab === 'lod' ? lodCounts(plan, editor.imports) : []),
    [plan, tab, editor.imports],
  )
  const includedLevels = lod
    .filter((item, i) => !i || item.triangles < lod[i - 1].triangles)
    .map((item) => item.level)
  useEffect(
    () => () => {
      pending.current?.abort()
    },
    [],
  )
  function dismiss() {
    if (!busy) close()
    else if (busy !== '保存文件') pending.current?.abort()
  }
  async function write(type: Output) {
    if (pending.current) return
    warn('')
    const controller = new AbortController()
    const { signal } = controller
    pending.current = controller
    const step = async (label: string) => {
      signal.throwIfAborted()
      working(label)
      await new Promise((resolve) => setTimeout(resolve, 16))
      signal.throwIfAborted()
    }
    const download = async (name: string, mime: string, bytes: Uint8Array) => {
      await step('保存文件')
      await save(name, mime, bytes)
    }
    const json = 'application/json',
      zip = 'application/zip'
    try {
      await step('准备导出')
      if (type === 'json') {
        await download(
          safeTitle(scene.title) + '.ly3d',
          json,
          new TextEncoder().encode(JSON.stringify(scene)),
        )
      } else if (type === 'png') {
        if (!stage.current) throw new Error('请等待三维画布就绪。')
        const canvas = stage.current.capture(transparent)
        await download(safeTitle(scene.title) + '.png', 'image/png', await canvasBytes(canvas))
      } else {
        if (!plan) throw new Error(result.error)
        const name = safeTitle(plan.scene.title)
        if (type === 'audit') await download(name + '.report.json', json, manifest(plan))
        else if (type === 'animation') {
          if (missing) throw new Error('所选动作在此范围内没有可见轨道。')
          await step('生成动画轨道')
          const bytes = await exportAsset(plan.scene, editor.imports, 'animation', 0, chosen?.id)
          await download(
            name + (chosen ? '.' + safeTitle(chosen.name) : '') + '.motion.glb',
            'model/gltf-binary',
            bytes,
          )
        } else if (type === 'sheet')
          await download(name + '.sheet.png', 'image/png', await productPng(plan, editor.imports))
        else if (type === 'bundle')
          await download(name + '.assets.zip', zip, await bundle(plan, editor.imports, step))
        else if (type === 'lod') {
          await download(
            name + '.lod.zip',
            zip,
            await lodPackage(plan, editor.imports, includedLevels, step),
          )
        } else if (type === 'variants') {
          const choices = options.filter((s) => included.includes(s.id))
          await download(
            name + '.skins.zip',
            zip,
            await variations(plan, editor.imports, choices, onlyColor, step),
          )
        } else {
          const bytes = await exportAsset(plan.scene, editor.imports, type)
          await download(
            name + (type === 'glb' ? '.glb' : '.obj.zip'),
            type === 'glb' ? 'model/gltf-binary' : zip,
            bytes,
          )
        }
      }
      if (!signal.aborted) close()
    } catch (e) {
      if (!signal.aborted) warn(e instanceof Error ? e.message : '未能导出作品。')
    } finally {
      pending.current = null
      working('')
    }
  }
  const download = (rows: Entry[]) => (
    <div className="lyg-exports">
      {rows.map(([id, label, note, Icon]) => (
        <button
          key={id}
          type="button"
          disabled={
            !!busy || (blocked && id !== 'audit' && tab !== 'source') || (id === 'animation' && missing)
          }
          data-export-scene={id}
          onClick={() => void write(id)}
        >
          <Icon size={20} />
          <div>
            <strong>{label}</strong>
            <small>{note}</small>
          </div>
          <Download size={16} />
        </button>
      ))}
    </div>
  )
  return (
    <Modal
      title="导出作品"
      close={dismiss}
      wide
      extra="lyg-modal lyg-model-dialog lyg-delivery"
      hint="模型导出只含可见部件。项目文件保留完整编辑结构。"
      foot={
        busy ? (
          <>
            <Spinner />
            <span role="status">{busy}</span>
            {busy !== '保存文件' && (
              <button className="btn" onClick={dismiss}>
                停止
              </button>
            )}
          </>
        ) : undefined
      }
    >
      <div className="lyg-model-stack" inert={!!busy}>
        <Options
          name="导出类别"
          value={tab}
          choices={[
            ['model', '模型与图纸'],
            ['variants', '批量配色'],
            ['lod', 'LOD 分级'],
            ['source', '画面与项目'],
          ]}
          choose={(v) => {
            switchTo(v)
            warn('')
          }}
        />
        {tab === 'source' ? (
          <>
            {download(sourceFiles)}
            <label className="lyg-toggle">
              PNG 使用透明背景
              <input type="checkbox" checked={transparent} onChange={(e) => clear(e.target.checked)} />
            </label>
            <p className="lyg-note">此处按编辑器当前状态生成，不应用模型页的选区、原点、单位和配色设置。</p>
          </>
        ) : (
          <>
            <ExportOptions
              scope={scope}
              selected={selected}
              choose={(v) => {
                choose(v)
                limit('')
              }}
              pivot={pivot}
              rebase={rebase}
              unit={unit}
              convert={convert}
            />
            {plan && colors ? (
              <div className="lyg-model-split">
                {tab === 'model' && !!clips.length && (
                  <div className="lyg-deliver-motion">
                    <label>
                      导出动作
                      <select
                        aria-label="导出动作"
                        value={animation}
                        onChange={(e) => chooseAnimation(e.target.value)}
                      >
                        {missing && (
                          <option value={animation} disabled>
                            所选动作不可见
                          </option>
                        )}
                        <option value="">全部可见动作 · {clips.length}</option>
                        {clips.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} · {secondText(c.frames)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {missing && (
                      <p className="lyg-note" role="status">
                        当前范围内没有这个动作的轨道。请更换动作或导出范围。
                      </p>
                    )}
                    {download([
                      ['animation', '动画 GLB', '含可见图层的位置、旋转与缩放轨道', Clapperboard],
                    ])}
                    <p className="lyg-note">图纸和静态模型使用基础造型。继续编辑关键帧请保存灵元项目。</p>
                  </div>
                )}
                <div className="lyg-deliver-inspection">
                  {tab === 'lod' ? (
                    <Miniature
                      scene={plan.scene}
                      imports={editor.imports}
                      level={level}
                      label={`LOD${level} 预览`}
                    />
                  ) : tab === 'variants' && previewScene ? (
                    <Miniature scene={previewScene} imports={editor.imports} label={skin.name + '预览'} />
                  ) : (
                    <SheetPreview plan={plan} editor={editor} />
                  )}
                  {tab === 'lod' && (
                    <p className="lyg-note">选取右侧或下方级别查看网格。下方检查统计以原始级别为准。</p>
                  )}
                  <Inspection report={plan.report} />
                </div>
                {tab === 'model' ? (
                  <div className="lyg-deliver-files">
                    {!clips.length && !!scene.animations?.length && (
                      <p className="lyg-note">当前范围内没有可见的动画轨道。请检查选区和图层可见性。</p>
                    )}
                    {download(files)}
                    <p className="lyg-note">以米为输出单位。重设原点或换算单位仅作用于导出副本。</p>
                  </div>
                ) : tab === 'lod' ? (
                  <LevelControls
                    lod={lod}
                    level={level}
                    detail={detail}
                    includedLevels={includedLevels}
                    disabled={!!blocked}
                    download={() => void write('lod')}
                  />
                ) : (
                  <VariantControls
                    colors={colors}
                    disable={!!blocked}
                    download={() => void write('variants')}
                    limit={limit}
                    options={options}
                    change={setOptions}
                    current={skin}
                    preview={preview}
                    included={included}
                    include={include}
                    onlyColor={onlyColor}
                  />
                )}
              </div>
            ) : (
              <p className="lyg-error" role="alert">
                {result.error}
              </p>
            )}
          </>
        )}
        {failed && (
          <p role="alert" className="lyg-error">
            {failed}
          </p>
        )}
      </div>
    </Modal>
  )
}
