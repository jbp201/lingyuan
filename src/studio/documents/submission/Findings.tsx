import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, LocateFixed } from 'lucide-react'
import type { StudioLocator } from '../../contract'
import { Button } from '../../shared'
import { examplesFor, locationOf, maxExamples, type Finding, type Hit, type Paragraph } from './checks'
import type { Draft } from './prepare'

type Jump = (location: StudioLocator) => void
function Paging({ start, count, go }: { start: number; count: number; go: (n: number) => void }) {
  if (count <= maxExamples) return null
  return (
    <div className="lysub-paging">
      <Button icon={ChevronLeft} label="上一组" disabled={!start} onClick={() => go(start - maxExamples)} />
      <span>
        {start + 1} – {Math.min(start + maxExamples, count)} / {count}
      </span>
      <Button
        icon={ChevronRight}
        label="下一组"
        disabled={start + maxExamples >= count}
        onClick={() => go(start + maxExamples)}
      />
    </div>
  )
}

function Context({ hit, raw, jump }: { hit: Hit; raw: string; jump?: Jump }) {
  const { paragraph, start, end } = hit
  const before = Math.max(0, start - 36)
  const after = end + 36
  const text = paragraph.text
  const locator = useMemo(() => jump && locationOf(raw, hit), [raw, hit, jump])
  return (
    <div className="lysub-context">
      <div className="lyx-line">
        <small>
          {paragraph.area} · 第 {paragraph.number} 段
        </small>
        {jump && locator && (
          <Button icon={LocateFixed} onClick={() => jump(locator)}>
            定位原文
          </Button>
        )}
      </div>
      <p>
        {before ? '…' : ''}
        {text.slice(before, start)}
        <mark>{text.slice(start, end)}</mark>
        {text.slice(end, after)}
        {after < text.length ? '…' : ''}
      </p>
    </div>
  )
}

function Keyword({
  item,
  checked,
  change,
  raw,
  draft,
  jump,
}: {
  item: Finding
  checked: boolean
  change: () => void
  raw: string
  draft: Draft
  jump?: Jump
}) {
  const [expanded, toggle] = useState(false)
  const [start, go] = useState(0)
  const hits = useMemo(
    () =>
      expanded ? examplesFor(draft.rows, item, draft.options.flexible, start) : item.examples.slice(0, 1),
    [draft, expanded, item, start],
  )
  return (
    <article className="lysub-word" data-chosen={checked}>
      <div className="lyx-line">
        <label className="lyx-check">
          <input type="checkbox" aria-label={`替换 ${item.value}`} checked={checked} onChange={change} />
          <span>
            <strong>{item.value}</strong>
            <small>
              {item.reason} · {item.count} 处
            </small>
          </span>
        </label>
        {item.count > 1 && (
          <Button
            icon={expanded ? ChevronUp : ChevronDown}
            aria-expanded={expanded}
            onClick={() => toggle(!expanded)}
          >
            {expanded ? '收起' : '全部位置'}
          </Button>
        )}
      </div>
      {hits.map((hit, i) => (
        <Context key={i} hit={hit} raw={raw} jump={jump} />
      ))}
      {expanded && <Paging start={start} count={item.count} go={go} />}
    </article>
  )
}

export function ParagraphList({ values, title }: { values: Paragraph[]; title: string }) {
  const [start, go] = useState(0)
  if (!values.length) return null
  return (
    <details className="lysub-details">
      <summary>
        {title} · {values.length} 段
      </summary>
      {values.slice(start, start + maxExamples).map((row) => (
        <div className="lysub-context" key={row.id}>
          <small>
            {row.area} · 第 {row.number} 段
          </small>
          <p>{row.text}</p>
        </div>
      ))}
      <Paging start={start} count={values.length} go={go} />
    </details>
  )
}

function Picture({ name, draft }: { name: string; draft: Draft }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const bytes = new Uint8Array(draft.files[name])
    const src = URL.createObjectURL(
      new Blob([bytes], { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' }),
    )
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [draft, name])
  return url && <img src={url} alt="需人工核对的插图" />
}

export function Pictures({ draft }: { draft: Draft }) {
  const [index, focus] = useState(0)
  const { images, omitted } = draft
  return (
    <>
      {omitted > 0 && <p className="lyx-muted">已移除 {omitted} 处图片，保留可提取的图注和占位文字。</p>}
      {images.length > 0 && (
        <section className="lysub-pictures">
          <p className="lysub-warning">
            保留了 {images.length} 个图像文件。请逐张核查签名、水印、二维码、照片和图中文字。
          </p>
          <div className="lysub-picture">
            <Picture key={index} name={images[index]} draft={draft} />
          </div>
          {images.length > 1 && (
            <div className="lysub-paging">
              <Button
                icon={ChevronLeft}
                label="上一张图片"
                disabled={index === 0}
                onClick={() => focus(index - 1)}
              />
              <span>
                {index + 1} / {images.length}
              </span>
              <Button
                icon={ChevronRight}
                label="下一张图片"
                disabled={index === images.length - 1}
                onClick={() => focus(index + 1)}
              />
            </div>
          )}
        </section>
      )}
    </>
  )
}

export function Findings({
  draft,
  selected,
  select,
  raw,
  jump,
}: {
  draft: Draft
  selected: Set<string>
  select: (keys: Set<string>) => void
  raw: string
  jump?: Jump
}) {
  const { findings, manual, missing, truncated } = draft.report
  return (
    <>
      <div className="lyx-line">
        <strong>
          命中 {findings.length} 项 · 勾选 {selected.size} 项
        </strong>
        {findings.length > 0 && (
          <Button
            tone="soft"
            onClick={() =>
              select(selected.size === findings.length ? new Set() : new Set(findings.map((f) => f.key)))
            }
          >
            {selected.size === findings.length ? '取消全选' : '全选命中'}
          </Button>
        )}
      </div>
      <p className="lyx-muted">
        检查的是新 Word 中的段落文字。同一项在正文、脚注和题录等位置会一起替换，重叠范围合并处理。
      </p>
      {truncated && <p className="lysub-warning">疑似联系方式较多，仅列出前 80 项。其余请人工检查。</p>}
      {missing.length > 0 && (
        <details className="lysub-details">
          <summary>未在成稿文字中找到 · {missing.length} 项</summary>
          <p>{missing.join('、')}</p>
          <p className="lyx-muted">检查词可能只在已移除的属性里，也可能出现了缩写、分段或其他写法。</p>
        </details>
      )}
      {findings.map((item) => (
        <Keyword
          key={item.key}
          draft={draft}
          raw={raw}
          item={item}
          checked={selected.has(item.key)}
          jump={jump}
          change={() => {
            const next = new Set(selected)
            if (next.has(item.key)) next.delete(item.key)
            else next.add(item.key)
            select(next)
          }}
        />
      ))}
      <ParagraphList values={manual} title="建议人工核对的文字" />
      <Pictures draft={draft} />
      {draft.warnings.length > 0 && (
        <details className="lysub-details">
          <summary>公式与脚注排版提示 · {draft.warnings.length} 处</summary>
          {draft.warnings.map((warning, i) => (
            <p key={i}>
              {warning.line ? `第 ${warning.line} 行 · ` : ''}
              {warning.reason}
            </p>
          ))}
        </details>
      )}
    </>
  )
}
