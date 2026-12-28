import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  Axis3d,
  Box,
  Focus,
  Magnet,
  Move3d,
  Orbit,
  Pause,
  Play,
  Rotate3d,
  Scale3d,
  Triangle,
  Waypoints,
} from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { SceneEditor } from './editor'
import { Stage, type StageOptions } from './stage'
import { PREVIEW_FACES } from './software'
import { branchFlag, type ToolMode, type Transform } from './scene'
import type { MotionClip } from './motion'

export interface Controls extends Omit<StageOptions, 'selected'> {}
export const modes = [
  { key: 'orbit', name: '观察', icon: Orbit, shortcut: 'Q' },
  { key: 'translate', name: '移动', icon: Move3d, shortcut: 'W' },
  { key: 'rotate', name: '旋转', icon: Rotate3d, shortcut: 'E' },
  { key: 'scale', name: '缩放', icon: Scale3d, shortcut: 'R' },
] as const
type Props = {
  editor: SceneEditor
  stage: RefObject<Stage | null>
  controls: Controls
  update: (options: Partial<Controls>) => void
  select: (id?: string) => void
  move: (id: string, transform: Transform) => void
  clip?: MotionClip
  animation: boolean
  frame: number
  playing: boolean
  focusProps: () => void
  failed: (message: string) => void
}

function ToolShelf({
  controls,
  update,
  enabled,
}: {
  controls: Controls
  update: Props['update']
  enabled: boolean
}) {
  function choose(mode: ToolMode) {
    update({ mode, spin: false })
  }
  return (
    <div className="lyg-tool-shelf lyg-glass">
      {modes.map(({ key, name, icon: Icon, shortcut }) => (
        <button
          key={key}
          title={name + ' · ' + shortcut}
          aria-label={name}
          aria-pressed={key === controls.mode}
          disabled={key !== 'orbit' && !enabled}
          data-transform={key}
          onClick={() => choose(key)}
        >
          <Icon size={17} />
          <span>{name}</span>
        </button>
      ))}
      <i />
      <IconButton
        label={`吸附到 ${controls.steps?.[0] ?? 0.25} 单位、${controls.steps?.[1] ?? 15}° 或 ${controls.steps?.[2] ?? 0.1} 倍`}
        icon={Magnet}
        size={16}
        active={controls.snap}
        onClick={() => update({ snap: !controls.snap })}
      />
      <IconButton
        label={controls.local ? '切换到世界轴' : '切换到局部轴'}
        icon={Axis3d}
        size={17}
        active={controls.local}
        onClick={() => update({ local: !controls.local })}
      />
    </div>
  )
}

export function StageView({
  editor,
  stage,
  controls,
  update,
  select,
  move,
  animation,
  clip,
  frame,
  playing,
  focusProps,
  failed,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [stats, setStats] = useState({ triangles: 0, objects: 0 })
  const [offline, problem] = useState(false)
  const [software, showSoftware] = useState(false)
  const [retry, forceSoftware] = useState(false)
  const latest = useRef({ select, move, failed })
  const { scene, selected } = editor.getState()
  const bg = scene.lighting.background
  const luminance = [0.2126, 0.7152, 0.0722].reduce(
    (n, w, i) => n + w * Number.parseInt(bg.slice(1 + 2 * i, 3 + 2 * i), 16),
    0,
  )
  const active = editor.active
  useEffect(() => {
    latest.current = { select, move, failed }
  }, [select, move, failed])
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const lost = (event: Event) => {
      event.preventDefault()
      forceSoftware(true)
    }
    try {
      const runtime = new Stage(
        el,
        {
          select: (id) => latest.current.select(id),
          camera: editor.camera,
          move: (id, change) => latest.current.move(id, change),
          stats: setStats,
        },
        retry,
      )
      stage.current = runtime
      showSoftware(runtime.software)
      if (!runtime.software) el.addEventListener('webglcontextlost', lost)
      problem(false)
      return () => {
        el.removeEventListener('webglcontextlost', lost)
        stage.current = null
        runtime.dispose()
      }
    } catch {
      if (!retry) forceSoftware(true)
      else problem(true)
    }
  }, [editor, stage, retry])
  useEffect(() => {
    try {
      stage.current?.setScene(scene, editor.imports)
    } catch (error) {
      latest.current.failed(error instanceof Error ? error.message : '此模型暂时无法渲染。')
    }
  }, [scene, editor, stage, retry])
  useEffect(() => stage.current?.options({ ...controls, selected }), [controls, selected, stage, retry])
  useEffect(() => {
    stage.current?.pose(clip, frame, playing)
  }, [clip, frame, playing, scene.parts, scene.title, stage, retry])

  return (
    <div
      className="lyg-stage"
      data-creative-canvas=""
      data-dark={luminance < 130}
      style={{ backgroundColor: scene.lighting.background }}
    >
      <canvas key={retry ? '2d' : 'auto'} ref={canvas} aria-label={scene.title + '，三维交互画布'} />
      {offline && (
        <div className="lyg-no-gpu">此设备无法开启本地画布。仍可使用图层与属性面板编辑、导出项目。</div>
      )}
      {!offline && (
        <>
          <nav className="lyg-views lyg-glass" aria-label="相机视图">
            {(
              [
                ['iso', '斜视'],
                ['front', '正面'],
                ['right', '右侧'],
                ['top', '俯视'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                title={label}
                onClick={() => {
                  update({ spin: false })
                  stage.current?.viewSide(id)
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="lyg-view-tools lyg-glass">
            <IconButton
              label={clip?.tracks.length ? '动作入镜' : '全部入镜'}
              icon={Focus}
              onClick={() => stage.current?.focus()}
            />
            {!animation && (
              <IconButton
                label={controls.spin ? '暂停旋转' : '自动旋转'}
                icon={controls.spin ? Pause : Play}
                active={controls.spin}
                onClick={() => update({ spin: !controls.spin, mode: 'orbit' })}
              />
            )}
            <IconButton
              label="线框显示"
              icon={Waypoints}
              active={controls.wire}
              onClick={() => update({ wire: !controls.wire })}
            />
          </div>
          {!animation && (
            <div className="lyg-counts">
              <span>
                <Box size={12} />
                {stats.objects} 个物体
              </span>
              <span>
                <Triangle size={12} />
                {stats.triangles.toLocaleString('zh-CN')} 面
              </span>
            </div>
          )}
          {editor.active && !animation && (
            <button className="lyg-target lyg-glass" onClick={focusProps}>
              {editor.active.name}
            </button>
          )}
          {playing || (animation && !clip) ? null : software ? (
            <div
              className="lyg-software lyg-glass"
              title="此设备无法使用 WebGL 2。预览与 PNG 会简化光影和贴图，模型导出保留原始几何体。"
            >
              {stats.triangles > PREVIEW_FACES
                ? '兼容预览 · 复杂网格显示为包围盒'
                : animation
                  ? '兼容预览'
                  : '兼容预览 · 在属性面板调整物体'}
            </div>
          ) : (
            <ToolShelf
              controls={controls}
              update={update}
              enabled={
                !!active &&
                !branchFlag(active, scene.parts, 'locked') &&
                !branchFlag(active, scene.parts, 'hidden')
              }
            />
          )}
        </>
      )}
    </div>
  )
}
