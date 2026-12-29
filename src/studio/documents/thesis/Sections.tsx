import { useState } from 'react'
import type { ThesisAnchor, ThesisRules } from '../../model'
import { anchorFor, findAnchor, type Heading, type Plan } from './plan'
import type { Edit } from './Fields'
import type { Format } from './schema'

export function Order({ format, plan }: { format: Format; plan: Plan }) {
  const { rules } = format
  const front = plan.start > 1
  const roman = ({ upperRoman: 'I、II', lowerRoman: 'i、ii', decimal: '1、2', none: '无页码' } as const)[
    rules.frontNumbers
  ]
  const pages = [
    ...(format.cover ? [['封面', '无页码']] : []),
    ...(format.contents && (!front || rules.contentsAt === 'before')
      ? [['自动目录', rules.depth + ' 级']]
      : []),
    ...(front ? [['前置页', format.pageNumbers ? roman : '无页码']] : []),
    ...(format.contents && front && rules.contentsAt === 'after'
      ? [['自动目录', rules.depth + ' 级']]
      : []),
    ['正文', format.pageNumbers ? '从 ' + (rules.mainStart || '—') + ' 起' : '无页码'],
  ]
  return (
    <ol className="lyth-order" aria-label="输出顺序">
      {pages.map(([name, info]) => (
        <li key={name}>
          <strong>{name}</strong>
          <small>{info}</small>
        </li>
      ))}
    </ol>
  )
}

interface Props extends Edit {
  outline: Heading[]
  plan: Plan
  start?: ThesisAnchor
  end?: ThesisAnchor
  from: (anchor?: ThesisAnchor) => void
  until: (anchor?: ThesisAnchor) => void
}
export function Sections({ outline, plan, start, end, from, until, format, patch, rule }: Props) {
  const { rules } = format
  const options = outline.filter((row) => row.level === 2)
  const anchor = (value?: ThesisAnchor) =>
    value ? String(findAnchor(outline, value)?.line ?? 'stale') : '0'
  const [limit, more] = useState(50)
  const entries = plan.headings.filter((h) => !h.front && h.level >= 2 && h.level <= 4)
  const removed = entries.filter((h) => h.removed)
  return (
    <div className="lyx-stack">
      <label className="lyx-field">
        正文从哪里开始
        <select
          aria-label="正文起点"
          value={anchor(start)}
          onChange={(e) => from(anchorFor(outline, +e.target.value))}
        >
          {anchor(start) === 'stale' && (
            <option value="stale" disabled>
              原起点已失效，请重新选择
            </option>
          )}
          <option value="0">从文首开始 · 不单列前置正文</option>
          {options.map((item) => (
            <option key={item.at} value={String(item.line)}>
              第 {item.line} 行 · {item.title.slice(0, 115)}
            </option>
          ))}
        </select>
        <small>
          {options.length
            ? '选定第一章后，其前的摘要等内容归为前置页。正文单独从指定页码起算。'
            : '可先用两个井号和空格（## ）写出各章标题，再选择正文起点。'}
        </small>
      </label>
      <div className="lyth-grid">
        <label className="lyx-field">
          章节编号截止于
          <select value={anchor(end)} onChange={(e) => until(anchorFor(outline, +e.target.value))}>
            {anchor(end) === 'stale' && (
              <option value="stale" disabled>
                原位置已失效
              </option>
            )}
            <option value="0">到文末</option>
            {options.map((item) => (
              <option key={item.at} disabled={item.line <= plan.start} value={String(item.line)}>
                「{item.title.slice(0, 68)}」之前 · 第 {item.line} 行
              </option>
            ))}
          </select>
        </label>
        <label className="lyx-field">
          标题编号
          <select
            value={rules.numbering}
            onChange={(e) => rule({ numbering: e.target.value as ThesisRules['numbering'] })}
          >
            <option value="keep">保留原标题</option>
            <option value="chapter">第1章、1.1、1.1.1</option>
            <option value="decimal">1、1.1、1.1.1</option>
          </select>
        </label>
      </div>
      <label className="lyx-check">
        <input
          type="checkbox"
          checked={rules.newChapter}
          onChange={(e) =>
            rule({
              newChapter: e.target.checked,
              header: !e.target.checked && rules.header === 'chapter' ? 'title' : rules.header,
            })
          }
        />
        正文中每章另起一页，页码连续
      </label>
      {rules.numbering !== 'keep' && (
        <div className="lyth-tip">
          <p>
            可把截止位置选在致谢或参考文献之前。编号只用于预览和 Word，不改写正文和手写引用。
            {!!removed.length && `已识别 ${removed.length} 处原有编号，将在排版中替换。请核对下方标题。`}
          </p>
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={rules.preserveHeadingText}
              onChange={(e) => rule({ preserveHeadingText: e.target.checked })}
            />
            添加编号时保留标题开头原有的数字和章节字样
          </label>
        </div>
      )}
      {!!entries.length && (
        <details className="lyx-details" open={rules.numbering !== 'keep'}>
          <summary>核对标题顺序</summary>
          <div className="lyth-mini-list">
            {entries.slice(0, limit).map((row) => (
              <p key={row.line} style={{ paddingLeft: 14 * (row.level - 2) }}>
                <small>第 {row.line} 行　</small>
                {row.removed && <del>{row.removed}</del>}
                {row.display}
              </p>
            ))}
            {entries.length > limit && (
              <button type="button" onClick={() => more(limit + 50)}>
                显示更多标题
              </button>
            )}
          </div>
        </details>
      )}
      <div className="lyth-grid">
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={format.cover}
            onChange={(e) => patch({ cover: e.target.checked })}
          />
          生成独立封面
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={format.contents}
            onChange={(e) => patch({ contents: e.target.checked })}
          />
          生成自动目录
        </label>
        {format.contents && (
          <>
            <label className="lyx-field">
              目录位置
              <select
                value={rules.contentsAt}
                onChange={(e) => rule({ contentsAt: e.target.value as ThesisRules['contentsAt'] })}
              >
                <option value="before">在前置内容之前</option>
                <option value="after">前置内容后、正文前</option>
              </select>
            </label>
            <label className="lyx-field">
              目录层级
              <select
                value={rules.depth}
                onChange={(e) => rule({ depth: Number(e.target.value) as 1 | 2 | 3 })}
              >
                <option value="1">只列一级</option>
                <option value="2">列到二级</option>
                <option value="3">列到三级</option>
              </select>
            </label>
          </>
        )}
      </div>
      {format.cover && (
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={rules.omitCoverTitle}
            onChange={(e) => rule({ omitCoverTitle: e.target.checked })}
          />
          封面已有题名，省略文首重复的 # 标题
        </label>
      )}
      {format.contents && (
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={rules.includeFront}
            onChange={(e) => rule({ includeFront: e.target.checked })}
          />
          目录收录前置页中的分级标题
        </label>
      )}
      <label className="lyx-check">
        <input
          type="checkbox"
          checked={format.pageNumbers}
          onChange={(e) => patch({ pageNumbers: e.target.checked })}
        />
        显示页脚页码
      </label>
      <div className="lyth-grid">
        {format.pageNumbers && (
          <>
            <label className="lyx-field">
              前置页与目录的页码
              <select
                value={rules.frontNumbers}
                onChange={(e) => rule({ frontNumbers: e.target.value as ThesisRules['frontNumbers'] })}
              >
                <option value="upperRoman">I、II、III</option>
                <option value="lowerRoman">i、ii、iii</option>
                <option value="decimal">1、2、3</option>
                <option value="none">不显示</option>
              </select>
            </label>
            <label className="lyx-field">
              正文起始页码
              <input
                type="number"
                value={Number.isFinite(rules.mainStart) ? rules.mainStart : ''}
                inputMode="numeric"
                min={1}
                max={9999}
                onChange={(e) => rule({ mainStart: e.currentTarget.valueAsNumber })}
              />
            </label>
            <label className="lyx-field">
              页码位置
              <select
                value={rules.footer}
                onChange={(e) => rule({ footer: e.target.value as ThesisRules['footer'] })}
              >
                <option value="center">底端居中</option>
                <option value="right">底端居右</option>
              </select>
            </label>
          </>
        )}
        <label className="lyx-field">
          正文页眉
          <select
            value={rules.header}
            onChange={(e) =>
              rule({
                header: e.target.value as ThesisRules['header'],
                newChapter: e.target.value === 'chapter' || rules.newChapter,
              })
            }
          >
            <option value="none">无页眉</option>
            <option value="title">文稿标题</option>
            <option value="authorTitle">署名与标题</option>
            <option value="chapter">本章标题 · 分章</option>
          </select>
        </label>
      </div>
      <small>
        封面字段在普通排版设置中填写。目录和页码请在 Word 更新域后核对。后续各章和参考文献会延续正文页码。
      </small>
    </div>
  )
}
