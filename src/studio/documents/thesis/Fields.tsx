import { useState } from 'react'
import { Tabs } from '../../shared'
import type { ThesisRules, ThesisHeading } from '../../model'
import { citeLabels } from '../../research/citations'
import { bodyFonts, headFonts, westernFonts, sizes, standardMargins, type Format } from './schema'
import type { Caption, PlannedHeading } from './plan'

export type Edit = {
  format: Format
  patch: (value: Partial<Format>) => void
  rule: (value: Partial<ThesisRules>) => void
}

function NumberField({
  label,
  value,
  set,
  min = 0,
  max = 72,
  step = 0.5,
}: {
  label: string
  value: number
  set: (n: number) => void
  min?: number
  max?: number
  step?: number
}) {
  return (
    <label className="lyx-field">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : ''}
        inputMode={step === 1 ? 'numeric' : 'decimal'}
        onChange={(e) => set(e.currentTarget.valueAsNumber)}
      />
    </label>
  )
}
export function PointSize({
  label,
  value,
  set,
}: {
  label: string
  value: number
  set: (n: number) => void
}) {
  const [custom, manual] = useState(false)
  const active = custom || !sizes.some(([size]) => value === size)
  return (
    <div className="lyth-size">
      <label className="lyx-field">
        {label}
        <select
          value={active ? 'custom' : value}
          onChange={(e) => {
            manual(e.target.value === 'custom')
            if (e.target.value !== 'custom') set(Number(e.target.value))
          }}
        >
          {sizes.map(([n, name]) => (
            <option key={n} value={n}>
              {name} · {n} 磅
            </option>
          ))}
          <option value="custom">自定义（磅）</option>
        </select>
      </label>
      {active && (
        <NumberField
          label={label + '数值'}
          value={value}
          set={set}
          min={8}
          max={label === '正文字号' ? 30 : 36}
        />
      )}
    </div>
  )
}
export function PageFields({ format, patch, rule }: Edit) {
  const { rules } = format
  const margins = rules.margins
  const spacing = [1, 1.25, 1.4, 1.5, 1.75, 2]
  return (
    <div className="lyx-stack">
      <div className="lyth-grid">
        <label className="lyx-field">
          中文正文字体
          <select value={format.font} onChange={(e) => patch({ font: e.target.value as Format['font'] })}>
            {bodyFonts.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <PointSize label="正文字号" value={format.points} set={(points) => patch({ points })} />
        <label className="lyx-field">
          西文字体
          <select
            value={rules.western}
            onChange={(e) => rule({ western: e.target.value as ThesisRules['western'] })}
          >
            {westernFonts.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label className="lyx-field">
          正文行距
          <select
            value={rules.fixedLine !== undefined ? 'fixed' : String(format.lineSpacing)}
            onChange={(e) =>
              e.target.value === 'fixed'
                ? rule({ fixedLine: 22 })
                : patch({ lineSpacing: +e.target.value, rules: { ...rules, fixedLine: undefined } })
            }
          >
            {!spacing.includes(format.lineSpacing) && (
              <option value={format.lineSpacing}>{format.lineSpacing} 倍</option>
            )}
            {spacing.map((n) => (
              <option key={n} value={n}>
                {n} 倍
              </option>
            ))}
            <option value="fixed">固定值</option>
          </select>
        </label>
        {rules.fixedLine !== undefined && (
          <NumberField
            label="固定行距（磅）"
            value={rules.fixedLine}
            set={(fixedLine) => rule({ fixedLine })}
            min={8}
            max={80}
          />
        )}
        <NumberField
          label="正文段前（磅）"
          value={rules.bodyBefore}
          set={(bodyBefore) => rule({ bodyBefore })}
        />
        <NumberField
          label="正文段后（磅）"
          value={rules.bodyAfter}
          set={(bodyAfter) => rule({ bodyAfter })}
        />
        <label className="lyx-field">
          引文格式
          <select
            value={format.citationStyle}
            onChange={(e) => patch({ citationStyle: e.target.value as Format['citationStyle'] })}
          >
            {Object.entries(citeLabels).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="lyx-field">
          页边距（厘米）
          <select
            value={margins ? 'custom' : format.margins}
            onChange={(e) =>
              e.target.value === 'custom'
                ? rule({ margins: standardMargins(format.margins) })
                : patch({
                    margins: e.target.value as Format['margins'],
                    rules: { ...rules, margins: undefined },
                  })
            }
          >
            <option value="binding">左 3，其余 2.5</option>
            <option value="normal">四边 2.5</option>
            <option value="compact">四边 1.7</option>
            <option value="custom">自定义边距</option>
          </select>
        </label>
      </div>
      {rules.fixedLine !== undefined && (
        <small>固定行距可能使较高的行内公式显示不全，请在 Word 核对。独立公式保留适应内容的行高。</small>
      )}
      <label className="lyx-check">
        <input
          type="checkbox"
          checked={format.indent}
          onChange={(e) => patch({ indent: e.target.checked })}
        />
        正文首行缩进两字符
      </label>
      {margins && (
        <>
          <strong>A4 纵向 · 单位为厘米</strong>
          <div className="lyth-grid lyth-values">
            {(['top', 'bottom', 'left', 'right', 'header', 'footer'] as const).map((key, i) => (
              <NumberField
                key={key}
                value={margins[key]}
                min={i < 4 ? 0.5 : 0}
                max={8}
                step={0.01}
                label={['上边距', '下边距', '左边距', '右边距', '页眉距顶端', '页脚距底端'][i]}
                set={(v) => rule({ margins: { ...margins, [key]: v } })}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function HeadingFields({ format, rule, rows }: Edit & { rows: PlannedHeading[] }) {
  const { rules } = format
  const [index, select] = useState<0 | 1 | 2>(0)
  const heading = rules.headings[index]
  const update = (patch: Partial<ThesisHeading>) => {
    const next: [ThesisHeading, ThesisHeading, ThesisHeading] = [...rules.headings]
    next[index] = { ...heading, ...patch }
    rule({ headings: next })
  }
  const example =
    rows.find((row) => !row.front && row.level === index + 2)?.display ??
    ['一级标题', '二级标题', '三级标题'][index]
  return (
    <div className="lyx-stack">
      <Tabs
        label="标题级别"
        value={String(index)}
        onChange={(n) => select(+n as 0 | 1 | 2)}
        options={[
          ['0', '一级 ##'],
          ['1', '二级 ###'],
          ['2', '三级 ####'],
        ]}
      />
      <div
        className="lyth-heading-example"
        style={{
          fontFamily: '"' + rules.western + '", "' + heading.font + '", serif',
          fontSize: heading.points + 'pt',
          fontWeight: heading.bold ? 700 : 400,
          textAlign: heading.align,
        }}
      >
        {example}
      </div>
      <div className="lyth-grid">
        <label className="lyx-field">
          标题字体
          <select
            value={heading.font}
            onChange={(e) => update({ font: e.target.value as ThesisHeading['font'] })}
          >
            {headFonts.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <PointSize
          key={index}
          value={heading.points}
          label="标题字号"
          set={(points) => update({ points })}
        />
        <NumberField label="段前（磅）" value={heading.before} set={(before) => update({ before })} />
        <NumberField label="段后（磅）" value={heading.after} set={(after) => update({ after })} />
        <label className="lyx-field">
          对齐
          <select
            value={heading.align}
            onChange={(e) => update({ align: e.target.value as ThesisHeading['align'] })}
          >
            <option value="left">左对齐</option>
            <option value="center">居中</option>
          </select>
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={heading.bold}
            onChange={(e) => update({ bold: e.target.checked })}
          />
          加粗
        </label>
      </div>
      <small>字体使用本机已安装的字形。Word 另存时会写入选定字体名称。</small>
    </div>
  )
}

export function TableFields({ format, rule, captions }: Edit & { captions: Caption[] }) {
  const { rules } = format
  return (
    <div className="lyx-stack">
      <div className="lyth-grid">
        <label className="lyx-field">
          Word 表格
          <select
            value={rules.table}
            onChange={(e) => rule({ table: e.target.value as ThesisRules['table'] })}
          >
            <option value="three">三线表</option>
            <option value="grid">网格表</option>
          </select>
        </label>
        <PointSize
          value={rules.captionPoints}
          label="题注与表内字号"
          set={(captionPoints) => rule({ captionPoints })}
        />
      </div>
      <label className="lyx-field">
        图题与表题编号
        <select
          value={rules.captions}
          onChange={(e) => rule({ captions: e.target.value as ThesisRules['captions'] })}
        >
          <option value="keep">保留原文，不添加编号</option>
          <option value="continuous">全文依次编号 · 图 1、表 1</option>
          <option value="chapter">按章编号 · 图 1-1、表 1-1</option>
        </select>
      </label>
      <div className="lyth-table" data-three={rules.table === 'three'}>
        <strong>
          {rules.captions === 'keep' ? '' : rules.captions === 'continuous' ? '表 1　' : '表 1-1　'}
          表题位置示意
        </strong>
        <table>
          <thead>
            <tr>
              <th>项目</th>
              <th>指标</th>
              <th>单位</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>第一项</td>
              <td>—</td>
              <td>—</td>
            </tr>
            <tr>
              <td>第二项</td>
              <td>—</td>
              <td>—</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>图题在图下，表题在表上。用文稿工具栏的「图表题注」添加说明。空题注不会生成编号。</p>
      {rules.captions !== 'keep' && (
        <p className="lyth-tip">
          识别出的常见旧编号将在预览和 Word 中重排，手写交叉引用请逐项核对。
          {rules.captions === 'chapter' && '以所选章节的出现顺序自 1 起算，章节范围外保留原题注。'}
        </p>
      )}
      {!!captions.length && (
        <details className="lyx-details" open>
          <summary>本稿已识别 {captions.length} 条题注</summary>
          <div className="lyth-mini-list">
            {captions.slice(0, 100).map((item) => (
              <p key={item.line}>
                第 {item.line} 行 · {item.prefix}
                {item.text}
              </p>
            ))}
            {captions.length > 100 && <small>这里只显示前 100 条，完整内容请查看排版预览。</small>}
          </div>
        </details>
      )}
    </div>
  )
}
