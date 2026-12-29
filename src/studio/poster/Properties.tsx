import { useState, type ClipboardEvent } from 'react'
import { ArrowDown, ArrowUp, Copy, Grid2X2, ImagePlus, Trash2 } from 'lucide-react'
import { Button, Tabs } from '../shared'
import type { Plan } from './drawing'
import {
  isData,
  labels,
  limits,
  numberOf,
  pageName,
  sizeOf,
  themes,
  type Poster,
  type Block,
  type BlockType,
  type ThemeName,
  type Columns,
  type Format,
  type Direction,
} from './model'
import { DataGrid } from './DataGrid'

interface FieldProps {
  label: string
  value: string
  max: number
  change: (s: string) => void
  help?: string
  rows?: number
}
function Field({ label, value, max, change, help, rows }: FieldProps) {
  const [error, fail] = useState('')
  function paste(e: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const { selectionStart, selectionEnd } = e.currentTarget
    const length = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').length
    if (value.length + length - ((selectionEnd ?? 0) - (selectionStart ?? 0)) > max) {
      e.preventDefault()
      fail(`本栏上限 ${max} 字符。内容太长，本次没有粘贴。`)
    } else fail('')
  }
  const props = {
    'aria-label': label,
    value,
    maxLength: max,
    placeholder: help,
    onPaste: paste,
    onInput: () => fail(''),
  }
  return (
    <label className="lyx-field">
      {label}
      {rows ? (
        <textarea rows={rows} {...props} onChange={(e) => change(e.target.value)} />
      ) : (
        <input {...props} onChange={(e) => change(e.target.value)} />
      )}
      {error && (
        <small className="lyx-error" role="alert">
          {error}
        </small>
      )}
    </label>
  )
}
type StyleTab = 'style' | 'header' | 'footer'
interface Props {
  poster: Poster
  plan: Plan
  focus: string
  select: (id: string) => void
  photo: (id: string) => void
  change: (next: Partial<Poster>, group?: string) => void
  alter: (block: Block, next: Partial<Block>, group?: string) => void
  move: (from: number, to: number) => void
  duplicate: (block: Block) => void
  remove: (block: Block) => void
}
export const tabNames: [StyleTab, string][] = [
  ['style', '版式'],
  ['header', '标题区'],
  ['footer', '页脚'],
]
export function Properties({
  poster: p,
  plan,
  focus,
  select,
  photo,
  change,
  alter,
  move,
  duplicate,
  remove,
}: Props) {
  const [editing, grid] = useState(false)
  const i = p.blocks.findIndex((b) => b.id === focus)
  const row = p.blocks[i]
  const field = (
    key: 'title' | 'subtitle' | 'byline' | 'venue' | 'lead' | 'footer' | 'qr',
    label: string,
    help: string,
    rows?: number,
  ) => (
    <Field
      label={label}
      help={help}
      rows={rows}
      value={p[key]}
      max={limits[key]}
      change={(v) => change({ [key]: v }, key)}
    />
  )
  const prop = (key: 'heading' | 'body' | 'caption', label: string, help: string, rows?: number) => (
    <Field
      label={label}
      help={help}
      rows={rows}
      value={row[key]}
      max={limits[key]}
      change={(v) => alter(row, { [key]: v }, key)}
    />
  )
  const size = (plan.body * (row?.scale === 'small' ? 0.86 : row?.scale === 'large' ? 1.18 : 1)).toFixed(1)
  const issue = plan.issues.filter((issue) => issue.id === focus)
  const picture = plan.photos.find((info) => info.id === focus)
  const active = tabNames.some(([name]) => name === focus) ? (focus as StyleTab) : 'style'
  return (
    <div className="lypo-properties">
      {row ? (
        <div className="lypo-prop-head">
          <strong>
            {numberOf(i)} · {labels[row.kind]}
          </strong>
          <Button icon={ArrowUp} label="上移区块" disabled={i === 0} onClick={() => move(i, i - 1)} />
          <Button
            icon={ArrowDown}
            label="下移区块"
            disabled={i === p.blocks.length - 1}
            onClick={() => move(i, i + 1)}
          />
          <Button
            icon={Copy}
            label="复制区块"
            disabled={p.blocks.length >= limits.blocks}
            onClick={() => duplicate(row)}
          />
          <Button icon={Trash2} label="移除区块" onClick={() => remove(row)} />
        </div>
      ) : (
        <Tabs label="页面设置" value={active} onChange={select} options={tabNames} />
      )}
      {issue.map((it) => (
        <p key={it.message} className={it.stop ? 'lypo-error' : 'lydf-warn'}>
          {it.message}
        </p>
      ))}
      {row ? (
        <>
          {row.origin && (
            <small>
              取材位置 · {row.origin}
              <br />
              独立副本，后续修改不与原稿同步。
            </small>
          )}
          {prop('heading', '区块标题', '可留空')}
          <div className="lypo-property">
            栏位
            <Tabs<Block['placement']>
              label="栏位"
              value={row.placement}
              onChange={(placement) => alter(row, { placement })}
              options={[
                ['flow', '自动'],
                ['next', '新栏起'],
                ['full', '通栏'],
              ]}
            />
          </div>
          {row.placement === 'next' && <small>同组从左到右换栏。首个区块自然从第一栏开始。</small>}
          {row.kind === 'image' ? (
            <>
              <img className="lypo-thumbnail" src={row.image?.data} alt="本区块插图" />
              <Button tone="outline" icon={ImagePlus} onClick={() => photo(row.id)}>
                替换本机图片
              </Button>
              <label className="lyx-field">
                图片宽度上限 · 栏宽的 {row.imageWidth}%
                <input
                  aria-label="图片宽度上限"
                  type="range"
                  min={20}
                  max={100}
                  step={1}
                  value={row.imageWidth}
                  onChange={(e) => alter(row, { imageWidth: +e.target.value }, 'imageWidth')}
                />
              </label>
              {picture && (
                <small>
                  {picture.pixels} px · 印刷约 {picture.millimetres} mm · {picture.density} ppi
                </small>
              )}
            </>
          ) : isData(row.kind) ? (
            <>
              <div className="lypo-property">
                图表类型
                <Tabs<BlockType>
                  label="图表类型"
                  value={row.kind}
                  onChange={(kind) => alter(row, { kind })}
                  options={[
                    ['table', '表格'],
                    ['columns', '柱状'],
                    ['bars', '条形'],
                    ['line', '折线'],
                  ]}
                />
              </div>
              <Button tone="soft" icon={Grid2X2} onClick={() => grid(true)}>
                逐格编辑
              </Button>
              {prop('body', '数据文本', '首行为列名。可粘贴工作簿中的区域或 CSV。', 5)}
              <small>
                首列为类别，图表最多 16 个类别、4 组数值。空单元格不会按 0 作图。表格最多 8 列、18 行数据。
              </small>
              {editing && (
                <DataGrid
                  block={row}
                  close={() => grid(false)}
                  save={(body) => {
                    alter(row, { body })
                    grid(false)
                  }}
                />
              )}
            </>
          ) : (
            <>
              <Tabs<'text' | 'steps'>
                label="文字形式"
                value={row.kind}
                onChange={(kind) => alter(row, { kind })}
                options={[
                  ['text', '正文'],
                  ['steps', '流程'],
                ]}
              />
              {prop(
                'body',
                row.kind === 'text' ? '正文内容' : '步骤内容',
                row.kind === 'text' ? '输入文字，可分行显示。' : '每步单独一行，建议用短语。',
                row.kind === 'text' ? 8 : 5,
              )}
              <small>
                {row.kind === 'steps'
                  ? '2 至 8 步，按行从左到右排列。'
                  : '按普通文字排版。公式可使用图片展示。'}
              </small>
            </>
          )}
          {(row.kind === 'image' || (isData(row.kind) && row.kind !== 'table')) && (
            <div className="lypo-property">
              {row.kind === 'image' ? '图片高度上限' : '图表高度'}
              <Tabs<Block['depth']>
                label="图高"
                value={row.depth}
                onChange={(depth) => alter(row, { depth })}
                options={[
                  ['small', '小'],
                  ['medium', '中'],
                  ['large', '大'],
                ]}
              />
            </div>
          )}
          {prop('caption', '图注或来源', '来源、单位、口径或必要说明', 3)}
          <div className="lypo-property">
            文字比例 · 正文 {size} pt
            <Tabs<Block['scale']>
              label="区块文字比例"
              value={row.scale}
              onChange={(scale) => alter(row, { scale })}
              options={[
                ['small', '紧凑'],
                ['normal', '标准'],
                ['large', '加大'],
              ]}
            />
          </div>
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={row.emphasis}
              onChange={(e) => alter(row, { emphasis: e.target.checked })}
            />
            使用重点底色
          </label>
        </>
      ) : active === 'style' ? (
        <>
          <strong>印刷规格</strong>
          <div className="lypo-pair">
            <Tabs<Format>
              label="纸张"
              value={p.format}
              onChange={(format) => change({ format })}
              options={[
                ['A0', 'A0'],
                ['A1', 'A1'],
              ]}
            />
            <Tabs<Direction>
              label="方向"
              value={p.direction}
              onChange={(direction) => change({ direction })}
              options={[
                ['portrait', '竖版'],
                ['landscape', '横版'],
              ]}
            />
          </div>
          <small>
            {pageName(p)} · 四周留白约 {p.format === 'A0' ? 20 : 14} mm
          </small>
          <div className="lypo-property">
            分栏
            <Tabs<Columns>
              label="分栏"
              value={p.columns}
              onChange={(columns) => change({ columns })}
              options={[
                ['auto', '自动'],
                ['2', '两栏'],
                ['3', '三栏'],
                ['4', '四栏'],
              ]}
            />
          </div>
          <label className="lyx-field">
            正文基准 · {plan.body.toFixed(1)} pt
            <input
              aria-label="正文基准字号"
              type="range"
              value={p.size}
              min={20}
              max={42}
              step={1}
              onChange={(e) => change({ size: +e.target.value }, 'size')}
            />
          </label>
          <hr />
          <strong>色彩方案</strong>
          <div className="lypo-swatches" role="group" aria-label="海报配色">
            {(Object.keys(themes) as ThemeName[]).map((theme) => {
              const t = themes[theme]
              return (
                <button key={theme} aria-pressed={p.theme === theme} onClick={() => change({ theme })}>
                  <i style={{ background: t.dark }} />
                  <i style={{ background: t.brand }} />
                  <i style={{ background: t.glow }} />
                  <span>{t.name}</span>
                </button>
              )
            })}
          </div>
          <div className="lypo-property">
            刊头
            <Tabs<Poster['masthead']>
              label="刊头"
              value={p.masthead}
              onChange={(masthead) => change({ masthead })}
              options={[
                ['banner', '深色横幅'],
                ['plain', '白底细线'],
              ]}
            />
          </div>
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={p.numbered}
              onChange={(e) => change({ numbered: e.target.checked })}
            />
            为有标题的区块连续编号
          </label>
          <small>正文按从上到下、从左到右的顺序平衡分栏。通栏区块前后各自排版。</small>
        </>
      ) : active === 'header' ? (
        <>
          {field('venue', '会议信息', '会议名称、分组或海报编号')}
          {field('title', '海报标题', '建议一至两行', 2)}
          <label className="lyx-field">
            标题字号 · {(p.titleSize * sizeOf(p).scale).toFixed(1)} pt
            <input
              type="range"
              aria-label="标题字号"
              min={50}
              max={96}
              step={1}
              value={p.titleSize}
              onChange={(e) => change({ titleSize: +e.target.value }, 'titleSize')}
            />
          </label>
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={p.ornament}
              onChange={(e) => change({ ornament: e.target.checked })}
            />
            显示刊头图案
          </label>
          {field('subtitle', '副标题', '可填写英文题名', 2)}
          {field('byline', '作者与单位', '确认对外公开后再填写', 2)}
          {field('lead', '核心发现', '用几句话概括研究问题与主要发现', 4)}
          <strong>单位标识</strong>
          {p.badge && <img className="lypo-thumbnail" src={p.badge.data} alt="单位标识" />}
          <Button icon={ImagePlus} tone="outline" onClick={() => photo('header')}>
            {p.badge ? '替换标识' : '添加本机标识'}
          </Button>
          {p.badge && <Button onClick={() => change({ badge: undefined })}>移除标识</Button>}
          <small>使用获授权的 PNG 或 JPEG。标识会按原比例放入方形白底。</small>
        </>
      ) : (
        <>
          {field('footer', '页脚说明', '项目资助、联系方式、参考文献或致谢', 6)}
          {field('qr', '二维码链接', 'https://…', 3)}
          <small>
            仅在本机编码公开的 HTTPS 地址。请勿填入访问令牌、内部共享链接或私人联系方式。交付前需试扫。
          </small>
        </>
      )}
      {picture && !row && (
        <small>
          图片 {picture.pixels} px，印刷约 {picture.millimetres} mm，约 {picture.density} ppi。
        </small>
      )}
    </div>
  )
}
