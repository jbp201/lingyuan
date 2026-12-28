import { CheckCircle2, Copy } from 'lucide-react'
import type { Paper, PaperLayout } from '../model'
import { Button, Dialog, Empty, useCopy } from '../shared'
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
          value={layout.margins}
          onChange={(e) => patch({ margins: e.target.value as PaperLayout['margins'] })}
        >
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
      {layout.contents && (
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
}: {
  paper: Paper
  close: () => void
  focus: (at: number, end: number, scroll: boolean) => void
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
          本机检查标题层级、重复段落、占位文字、标点和引用来源。结果供人工复核，不涉及查重或学术真实性鉴定。
        </p>
        {!issues.length ? (
          <Empty icon={CheckCircle2} title="未发现上述格式问题" />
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
