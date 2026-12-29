import { AlignCenterHorizontal, RotateCcw, Ruler } from 'lucide-react'
import { Button } from '../../shared'
import { centered, preset, sizeText, slotAt } from './geometry'
import { recommended } from './fit'
import { fixed, titles, type Geometry, type Layout, type Style, type Template } from './model'

export function Formats({ paper, choose }: { paper: Layout; choose: (kind: Template) => void }) {
  return (
    <nav className="lycard-presets" aria-label="纸面布局">
      {(Object.keys(titles) as Template[]).map((kind) => (
        <button
          key={kind}
          data-kind={kind}
          aria-pressed={kind === paper.template}
          onClick={() => {
            if (kind !== paper.template) choose(kind)
          }}
        >
          <i aria-hidden />
          <span>{titles[kind]}</span>
        </button>
      ))}
    </nav>
  )
}
type Field = Exclude<keyof Layout, 'template' | 'landscape'>
export function Settings({
  paper,
  style,
  set,
  patch,
  geometry,
  calibrate,
}: {
  paper: Layout
  style: Style
  set: (p: Layout) => void
  patch: (v: Partial<Style>) => void
  geometry?: Geometry
  calibrate: () => void
}) {
  const tent = paper.template === 'tent'
  function field(name: Field, label: string, whole = false) {
    const value = paper[name] + (name === 'skip' ? 1 : 0)
    return (
      <label className="lycard-field">
        <span>{label}</span>
        <input
          type="number"
          aria-label={label}
          inputMode={whole ? 'numeric' : 'decimal'}
          min={whole ? 1 : 0}
          step={whole ? 1 : 0.01}
          value={Number.isFinite(value) ? value : ''}
          onChange={(e) => set({ ...paper, [name]: e.target.valueAsNumber - (name === 'skip' ? 1 : 0) })}
        />
      </label>
    )
  }
  return (
    <>
      <div className="lycard-switch" role="group" aria-label="A4 方向">
        <button
          aria-pressed={!paper.landscape}
          onClick={() => set({ ...paper, landscape: false, skip: 0 })}
        >
          A4 纵向
        </button>
        <button aria-pressed={paper.landscape} onClick={() => set({ ...paper, landscape: true, skip: 0 })}>
          A4 横向
        </button>
      </div>
      <div className="lycard-between">
        <b>尺寸与间距 · 毫米</b>
        <div className="lycard-links">
          <button onClick={() => set({ ...preset(paper.template), copies: paper.copies })}>
            <RotateCcw size={13} />
            恢复尺寸
          </button>
        </div>
      </div>
      <div className="lycard-grid">
        {field('width', '卡宽')}
        {field('height', tent ? '折后面高' : '卡高')}
        {field('gapX', '水平间距')}
        {field('gapY', '垂直间距')}
        {field('left', '左边距')}
        {field('top', '上边距')}
        {field('right', '右侧至少')}
        {field('bottom', '下侧至少')}
      </div>
      {geometry && (
        <>
          <p className="lycard-muted">
            首格按左、上边距定位。实际右侧 {fixed(geometry.right)} mm，下侧 {fixed(geometry.bottom)} mm。
          </p>
          <div className="lycard-links">
            <button onClick={() => set(centered(paper))}>
              <AlignCenterHorizontal size={14} />
              居中排列
            </button>
          </div>
        </>
      )}
      <div className="lycard-grid">
        {field('skip', '首张纸起印格', true)}
        {field('copies', '每行份数', true)}
      </div>
      <p className="lycard-muted">
        从左到右再换行，第一格填 1。每行连续印 1 至 20 份。起印格只在第一页生效。
      </p>
      <label className="lycard-check">
        <input type="checkbox" checked={style.cuts} onChange={(e) => patch({ cuts: e.target.checked })} />
        实线裁切框
      </label>
      {tent && (
        <label className="lycard-check">
          <input type="checkbox" checked={style.fold} onChange={(e) => patch({ fold: e.target.checked })} />
          虚线对折标记
        </label>
      )}
      <div className="lycard-hint">
        <Button tone="soft" icon={Ruler} disabled={!geometry} onClick={calibrate}>
          另存空白校准页
        </Button>
        <p>
          仅含格位、起印标记和参考尺。请用普通 A4 纸选择「实际大小」100% 试印，横尺和竖尺都应为 100
          mm。请勿缩放到纸张。
        </p>
      </div>
      <div className="lycard-sub">文字与配色</div>
      <label className="lycard-field">
        <span>统一标题（可选）</span>
        <input
          aria-label="统一标题"
          maxLength={96}
          value={style.title}
          placeholder="活动名或材料分类"
          onChange={(e) => patch({ title: e.target.value })}
        />
      </label>
      <div className="lycard-grid">
        <label className="lycard-field">
          <span>主文字目标（磅）</span>
          <input
            type="number"
            aria-label="主文字目标字号"
            inputMode="numeric"
            min={0}
            max={130}
            value={Number.isFinite(style.target) ? style.target : ''}
            onChange={(e) => patch({ target: e.target.valueAsNumber })}
          />
        </label>
        <label className="lycard-field">
          <span>对齐</span>
          <select
            aria-label="文字对齐"
            value={style.align}
            onChange={(e) => patch({ align: e.target.value as Style['align'] })}
          >
            <option value="auto">跟随卡型</option>
            <option value="center">居中</option>
            <option value="left">居左</option>
          </select>
        </label>
      </div>
      <p className="lycard-muted">
        0 为自动，当前以 {recommended(paper.template)}{' '}
        磅为起点。长文字会按可印宽度缩小或换行。无法放下时会提示具体行号。
      </p>
      <div className="lycard-switch" role="group" aria-label="印刷配色">
        {(['teal', 'blue', 'mono'] as const).map((key, i) => (
          <button key={key} aria-pressed={style.theme === key} onClick={() => patch({ theme: key })}>
            <span className={'lycard-dot is-' + key} />
            {['墨青', '深蓝', '黑白'][i]}
          </button>
        ))}
      </div>
    </>
  )
}

export function Diagram({
  paper,
  geometry,
  people,
}: {
  paper: Layout
  geometry: Geometry
  people: number
}) {
  const { width, height, columns, capacity, flat, panel } = geometry
  const tent = paper.template === 'tent'
  const skip = Math.max(0, Number.isInteger(paper.skip) ? paper.skip : 0)
  const valid = Number.isInteger(paper.copies) && paper.copies > 0
  const selected = valid ? people * paper.copies : 0
  return (
    <div className="lycard-sketch">
      <svg role="img" aria-label="A4 首张格位示意" viewBox={'0 0 ' + width + ' ' + height}>
        <rect width={width} height={height} fill="#fff" />
        {Array.from({ length: capacity }, (_, i) => {
          const { x, y } = slotAt(i, paper, geometry)
          const filled = i >= skip && i < skip + selected
          const cx = x + paper.width / 2
          const direction = (cy: number, back: boolean) => (
            <g transform={'translate(' + cx + ',' + cy + ')' + (back ? ' rotate(180)' : '')}>
              <rect
                x={-paper.width * 0.32}
                y={-panel * 0.25}
                width={paper.width * 0.64}
                height={0.75}
                fill={filled ? '#316B64' : '#B0BCB9'}
              />
              <text
                dominantBaseline="middle"
                textAnchor="middle"
                fill={filled ? '#16453D' : '#778381'}
                fontSize={Math.min(7, panel * 0.29)}
              >
                {tent ? (back ? '背面' : '正面') + ' · ' : ''}
                {i + 1}
              </text>
            </g>
          )
          return (
            <g key={i}>
              <rect
                x={x}
                y={y}
                width={paper.width}
                height={flat}
                stroke="#7F9690"
                strokeWidth={0.28}
                fill={filled ? '#E6F2EB' : '#F8FAF9'}
              />
              {tent && (
                <line
                  x1={x}
                  x2={x + paper.width}
                  y1={y + panel}
                  y2={y + panel}
                  strokeWidth={0.32}
                  stroke="#74928B"
                  strokeDasharray="2 2"
                />
              )}
              {direction(y + panel / 2, tent)}
              {tent && direction(y + panel * 1.5, false)}
            </g>
          )
        })}
      </svg>
      <div>
        <b>A4 首张格位示意</b>
        <p>
          {titles[paper.template]} · 单面 {sizeText(paper)}
        </p>
        <p>
          {columns} 列 × {geometry.rows} 行 · 每页 {capacity} 张
        </p>
        {tent && <p>展开高度 {fixed(flat)} mm。上半面旋转 180°，下半面正向。</p>}
        <small>此处数字是格位，不会印刷。实际文字以生成的 PDF 为准。</small>
      </div>
    </div>
  )
}
