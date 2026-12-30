import { StylePick } from './CitationDialog'
import { Captions, CheckCircle2, Copy, PanelsTopLeft, Quote } from 'lucide-react'
import type { Paper, PaperLayout, PaperStyle } from '../model'
import { Button, Dialog, Empty, useCopy, Tabs } from '../shared'
import { coverOf, inspectPaper, layoutOf } from './layout'

export function PageSetup({
  paper,
  update,
}: {
  paper: Paper
  update: (layout: PaperLayout, group?: string) => void
}) {
  const layout = layoutOf(paper)
  const patch = (delta: Partial<PaperLayout>, group?: string) => update({ ...layout, ...delta }, group)
  const fields = [
    ['school', '学校或单位'],
    ['category', '论文或报告类型'],
    ['major', '专业'],
    ['student', '学号'],
    ['supervisor', '指导教师'],
    ['date', '提交日期'],
  ] as const
  return (
    <>
      <div className="lyx-fields">
        <label className="lyx-field">
          中文正文字体
          <select
            value={layout.font}
            onChange={(e) => patch({ font: e.target.value as PaperLayout['font'] })}
          >
            {['宋体', '仿宋', '楷体', '微软雅黑'].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label className="lyx-field">
          正文字号
          <select value={layout.points} onChange={(e) => patch({ points: +e.target.value })}>
            {![10.5, 12, 14, 15, 16].includes(layout.points) && (
              <option value={layout.points}>{layout.points} pt</option>
            )}
            {[
              [10.5, '五号'],
              [12, '小四'],
              [14, '四号'],
              [15, '小三'],
              [16, '三号'],
            ].map(([n, name]) => (
              <option key={n} value={n}>
                {name} · {n} pt
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="lyx-field">
        Word 页边距
        <select
          value={layout.thesis?.rules.margins ? 'custom' : layout.margins}
          disabled={!!layout.thesis?.rules.margins}
          onChange={(e) => patch({ margins: e.target.value as PaperLayout['margins'] })}
        >
          {layout.thesis?.rules.margins && <option value="custom">已在论文排版方案中自定义</option>}
          <option value="normal">标准 · 四边 2.5 cm</option>
          <option value="binding">装订 · 左 3 cm，其余 2.5 cm</option>
          <option value="compact">紧凑 · 四边 1.7 cm</option>
        </select>
      </label>
      <label className="lyx-check">
        <input
          type="checkbox"
          checked={layout.contents}
          onChange={(e) => patch({ contents: e.target.checked })}
        />
        按分级标题生成 Word 自动目录
      </label>
      {layout.contents && !layout.thesis && (
        <p className="lyx-muted">将 ##、### 和 #### 设为一至三级标题。在 Word 中更新域后可刷新页码。</p>
      )}
      <label className="lyx-check">
        <input
          type="checkbox"
          checked={layout.cover}
          onChange={(e) => patch({ cover: e.target.checked })}
        />
        生成独立封面
      </label>
      {layout.cover && (
        <>
          <div className="lyx-fields">
            {fields.map(([key, label]) => (
              <label className="lyx-field" key={key}>
                {label}
                <input
                  value={layout[key]}
                  onChange={(e) => patch({ [key]: e.target.value }, 'layout:' + key)}
                />
              </label>
            ))}
          </div>
          <p className="lyx-muted">封面读取正文首个一级标题与署名，未填写的字段留空。</p>
        </>
      )}
    </>
  )
}

export function CoverPage({ paper, title }: { paper: Paper; title: string }) {
  const info = coverOf(title, paper)
  return (
    <article className="lyx-paper lyx-doc-cover">
      {info.school && <strong>{info.school}</strong>}
      {info.category && <div>{info.category}</div>}
      <h1>{info.title}</h1>
      {info.fields.map(([label, text]) => (
        <p key={label}>
          <span>{label}</span>
          {text}
        </p>
      ))}
      {info.date && <footer>{info.date}</footer>}
    </article>
  )
}

export function PaperCheck({
  paper,
  close,
  focus,
  references,
  proof,
}: {
  paper: Paper
  close: () => void
  focus: (at: number, end: number, scroll: boolean) => void
  references: () => void
  proof: () => void
}) {
  const copy = useCopy()
  const issues = inspectPaper(paper)
  return (
    <Dialog
      title="文稿自查"
      wide
      onClose={close}
      footer={
        <>
          <Button
            icon={Copy}
            disabled={!issues.length}
            onClick={() =>
              void copy(issues.map((issue, i) => i + 1 + '. ' + issue.title + '　' + issue.hint).join('\n'))
            }
          >
            复制清单
          </Button>
          <Button tone="primary" onClick={close}>
            完成
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <p className="lyx-muted">
          常规自查包括标题层级、重复段落、占位文字、标点和引文来源。图表编号和参考文献可单独核对。结果供人工复核，不涉及查重或学术真实性鉴定。
        </p>
        <div className="lyx-wrap">
          <Button tone="outline" icon={Captions} onClick={references}>
            核对图表引用
          </Button>
          <Button tone="outline" icon={Quote} onClick={proof}>
            核对引文
          </Button>
        </div>
        {!issues.length ? (
          <Empty icon={CheckCircle2} title="常规自查未发现异常" />
        ) : (
          <>
            <strong>共 {issues.length} 项需要核对 · 点击跳转</strong>
            <div className="lyx-outline">
              {issues.slice(0, 250).map((issue, i) => (
                <button
                  key={i}
                  onClick={() => {
                    close()
                    focus(issue.at, issue.at + issue.length, true)
                  }}
                >
                  {i + 1}. {issue.title}
                  <small>{issue.hint}</small>
                </button>
              ))}
            </div>
            {issues.length > 250 && <small>这里显示前 250 项，复制清单可查看全部。</small>}
          </>
        )}
      </div>
    </Dialog>
  )
}

export function PaperFormat({
  value,
  patch,
  close,
  thesis,
}: {
  value: Paper
  patch: (item: Partial<Paper>, group?: string) => void
  close: () => void
  thesis?: () => void
}) {
  const { citationStyle } = value
  const rules = value.layout?.thesis?.rules
  return (
    <Dialog
      title="文稿排版"
      onClose={close}
      footer={
        <Button tone="primary" onClick={close}>
          完成
        </Button>
      }
    >
      <div className="lyx-stack">
        {thesis && (
          <div className="lyth-entry">
            <Button tone="soft" icon={PanelsTopLeft} onClick={thesis}>
              论文排版方案
            </Button>
            <small>
              {rules
                ? '已启用专用排版。切换到报告或简报将移除专用分节与标题规则。'
                : '分节页码、自动目录、分章、三线表和校方样式。支持读取 Word 范例。'}
            </small>
          </div>
        )}
        <label className="lyx-field">
          样式
          <Tabs<PaperStyle>
            label="文档样式"
            value={value.style}
            options={[
              ['paper', '学位论文'],
              ['report', '正式报告'],
              ['memo', '简报'],
            ]}
            onChange={(style) =>
              patch({
                style,
                indent: style === 'paper',
                lineSpacing: style === 'paper' ? 1.5 : 1.4,
                ...(rules && style !== 'paper' ? { layout: { ...value.layout!, thesis: undefined } } : {}),
              })
            }
          />
        </label>
        <label className="lyx-field">
          署名与页眉
          <input
            placeholder="作者或单位"
            value={value.author}
            onChange={(e) => patch({ author: e.target.value }, 'author')}
          />
        </label>
        <label className="lyx-field">
          行距
          <select
            value={rules?.fixedLine ? 'fixed' : value.lineSpacing}
            disabled={!!rules?.fixedLine}
            onChange={(e) => patch({ lineSpacing: Number(e.target.value) })}
          >
            {rules?.fixedLine && <option value="fixed">论文方案 · 固定 {rules.fixedLine} 磅</option>}
            {![1, 1.25, 1.4, 1.5, 1.75, 2].includes(value.lineSpacing) && (
              <option value={value.lineSpacing}>{value.lineSpacing} 倍</option>
            )}
            {[1, 1.25, 1.4, 1.5, 1.75, 2].map((n) => (
              <option key={n} value={n}>
                {n} 倍
              </option>
            ))}
          </select>
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={value.indent}
            onChange={(e) => patch({ indent: e.target.checked })}
          />
          正文首行缩进 2 字符
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={value.pageNumbers}
            onChange={(e) => patch({ pageNumbers: e.target.checked })}
          />
          Word 文档底部添加页码
        </label>
        <PageSetup paper={value} update={(layout, group) => patch({ layout }, group)} />
        <StylePick style={citationStyle} onSelect={(next) => patch({ citationStyle: next })} />
        <p className="lyx-muted">
          Word 使用 A4 纸张、分级标题和原生脚注。常见公式可在 Word
          中继续编辑，不能转换的公式会保留源码并在导出前列出。请按学校要求复核版式和字体。
        </p>
      </div>
    </Dialog>
  )
}
