import { useMemo, useState } from 'react'
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyStart,
  CalendarRange,
  Check,
  Columns3,
  Copy,
  Grid2X2,
  Hand,
  Layers,
  LayoutGrid,
  Milestone,
  MousePointer2,
  Network,
  PanelTop,
  Rows3,
  Share2,
  SquareDashed,
  SquarePlus,
  Workflow,
} from 'lucide-react'
import type { Alignment } from './actions'
import { Preview } from './Art'
import type { BoardData, Layout } from './contracts'
import { arrange } from './layout'
import { layouts, themeLabels } from './model'
import { palettes } from './palette'
import type { Mode } from './Stage'
import { Dialog, ToolButton } from './ui'

const glyphs = {
  free: PanelTop,
  mind: Share2,
  horizontal: Workflow,
  vertical: Network,
  grid: LayoutGrid,
  gantt: CalendarRange,
  timeline: Milestone,
}
export function Appearance({
  data,
  close,
  save,
  grid,
  snap,
}: {
  data: BoardData
  close: () => void
  save: (next: BoardData, grid: boolean, snap: boolean) => void
  grid: boolean
  snap: boolean
}) {
  const [layout, setLayout] = useState<Layout>()
  const [theme, choose] = useState(data.theme)
  const [showDots, dots] = useState(grid)
  const [snapOn, magnet] = useState(snap)
  const result = useMemo(() => {
    const next = layout ? arrange(data, layout) : data
    return theme === next.theme ? next : { ...next, theme }
  }, [data, theme, layout])
  return (
    <Dialog
      title="布局与主题"
      close={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={() => save(result, showDots, snapOn)}>
            应用
          </button>
        </>
      }
    >
      <div className="form-stack">
        {!!data.nodes.length && (
          <div className="lyb-preview" style={{ background: palettes[theme].paper }}>
            <Preview data={result} />
          </div>
        )}
        <div className="field">
          <span>重新排版</span>
          <div className="lyb-layouts">
            {(Object.keys(layouts) as Layout[]).map((mode) => {
              const Icon = glyphs[mode]
              return (
                <button
                  key={mode}
                  aria-pressed={layout === mode}
                  onClick={() => setLayout(layout === mode ? undefined : mode)}
                >
                  <Icon size={18} />
                  {layouts[mode]}
                </button>
              )
            })}
          </div>
          <small>
            {layout === 'gantt'
              ? '任务按时间刻度排列，保留分组信息。拖动进度条调整开始期。'
              : layout === 'mind'
                ? '按父子关系展开支线，跨分支的连线会保留。'
                : layout && layout !== 'free'
                  ? '应用后可以撤销本次排版。'
                  : '未选择新布局时，保留当前位置。'}
          </small>
        </div>
        <div className="field">
          <span>主题</span>
          <div className="lyb-themes">
            {(Object.keys(palettes) as (keyof typeof palettes)[]).map((key) => (
              <button
                key={key}
                aria-pressed={theme === key}
                onClick={() => choose(key)}
                style={{ background: palettes[key].paper, color: palettes[key].ink }}
              >
                <span>
                  {palettes[key].colors.slice(0, 3).map((c) => (
                    <i key={c} style={{ background: c }} />
                  ))}
                </span>
                {themeLabels[key]} {theme === key && <Check size={13} />}
              </button>
            ))}
          </div>
        </div>
        <div className="row wrap">
          <label className="row">
            <input type="checkbox" checked={showDots} onChange={(e) => dots(e.target.checked)} />
            显示网格
          </label>
          <label className="row">
            <input type="checkbox" checked={snapOn} onChange={(e) => magnet(e.target.checked)} />
            拖动时吸附网格
          </label>
        </div>
      </div>
    </Dialog>
  )
}

export function Modes({
  mode,
  choose,
  add,
}: {
  mode: Mode
  choose: (mode: Mode) => void
  add: () => void
}) {
  return (
    <div className="lyb-modes" role="toolbar" aria-label="画布工具">
      <ToolButton
        name="选择"
        title="选择和拖动 (V)"
        icon={MousePointer2}
        active={mode === 'select'}
        onClick={() => choose('select')}
      />
      <ToolButton
        name="平移"
        title="平移画布 (H)"
        icon={Hand}
        active={mode === 'pan'}
        onClick={() => choose('pan')}
      />
      <ToolButton
        name="多选"
        title="点选多个节点或拖出选框 (M)"
        icon={SquareDashed}
        active={mode === 'marquee'}
        onClick={() => choose('marquee')}
      />
      <ToolButton name="添加节点" title="在中央添加节点 (N)" icon={SquarePlus} onClick={add} />
      <ToolButton
        name="连线"
        title="依次点击两个节点 (C)"
        icon={Workflow}
        active={mode === 'link'}
        onClick={() => choose('link')}
      />
    </div>
  )
}

const groupActions = [
  ['left', '左对齐', AlignHorizontalJustifyStart],
  ['top', '顶端对齐', AlignVerticalJustifyStart],
  ['center', '水平居中', AlignHorizontalJustifyCenter],
  ['middle', '垂直居中', AlignVerticalJustifyCenter],
  ['across', '水平分布', Columns3],
  ['down', '垂直分布', Rows3],
] as const
export function AlignmentDialog({
  close,
  apply,
}: {
  close: () => void
  apply: (alignment: Alignment) => void
}) {
  return (
    <Dialog title="对齐与分布" close={close}>
      <div className="lyb-formats">
        {groupActions.map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => {
              apply(key)
              close()
            }}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      <p className="footnote">按当前选中范围调整节点，连线会同步移动。分布时会留出间距。</p>
    </Dialog>
  )
}

const shortcuts = [
  [MousePointer2, '双击节点修改文字，双击空白处添加节点。按住空格或拖动空白区域平移。'],
  [Workflow, '拖动节点边缘圆点连接到另一个节点，也可以先点击连线工具再选起点与终点。'],
  [Layers, '按住 Shift 点选，或用多选工具框选。成组后拖动分组背景，可移动整组。'],
  [CalendarRange, '甘特图按刻度移动任务。拖动条形右侧圆点调整工期，上下拖动改变顺序。'],
  [Grid2X2, '鼠标滚轮或双指捏合缩放。按 F 适应画布，按方向键微调，Shift 加速。'],
  [Copy, 'Tab 添加子节点，Ctrl+D 复制，Ctrl+Z 撤销，Ctrl+Shift+Z 重做。'],
] as const
export function Help({ close }: { close: () => void }) {
  return (
    <Dialog title="白板操作" close={close}>
      <div className="form-stack">
        {shortcuts.map(([Icon, line]) => (
          <div className="row" key={line}>
            <Icon size={19} className="accent" />
            <p>{line}</p>
          </div>
        ))}
      </div>
    </Dialog>
  )
}
