import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ClipboardCheck,
  LoaderCircle,
  Presentation,
  StickyNote,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { Button, Dialog, useStudio } from '../../shared'
import { FileDown } from 'lucide-react'
import { ScriptPreview } from './ScriptPreview'
import { evenly, type Timing } from './timing'
import { Canvas } from '../Canvas'
import { layouts, themes } from '../outline'
import type { Paper, SlideTheme } from '../../model'
import type { Output } from './compose'
import type { Project } from './model'
import { isData, parseData } from '../data'
import { Numbers } from './PlotFields'

export function Settings({
  project,
  paper,
  close,
  change,
}: {
  project: Project
  paper: Paper
  close: () => void
  change: (p: Project) => void
}) {
  const [draft, edit] = useState(project)
  const patch = (next: Partial<Project>) => edit({ ...draft, ...next })
  const valid =
    draft.title.trim() && Number.isFinite(draft.minutes) && draft.minutes >= 0.1 && draft.minutes <= 180
  return (
    <Dialog
      title="封面与交付设置"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button tone="primary" disabled={!valid} onClick={() => change(draft)}>
            应用设置
          </Button>
        </>
      }
    >
      <div className="lydf-stack">
        <label className="lyx-field">
          封面标题
          <input maxLength={180} value={draft.title} onChange={(e) => patch({ title: e.target.value })} />
        </label>
        <div className="lydf-fields">
          <label className="lyx-field">
            整套配色
            <select value={draft.theme} onChange={(e) => patch({ theme: e.target.value as SlideTheme })}>
              {Object.entries(themes).map(([key, t]) => (
                <option value={key} key={key}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="lyx-field">
            演练目标（分钟）
            <input
              type="number"
              inputMode="decimal"
              min="0.1"
              max="180"
              step="0.1"
              value={Number.isFinite(draft.minutes) ? draft.minutes : ''}
              onChange={(e) => patch({ minutes: e.currentTarget.valueAsNumber })}
            />
          </label>
        </div>
        <div className="lyx-wrap">
          {[5, 8, 10, 15, 20].map((n) => (
            <Button
              key={n}
              onClick={() => patch({ minutes: n })}
              tone={draft.minutes === n ? 'soft' : 'plain'}
            >
              {n} 分
            </Button>
          ))}
        </div>
        {!!paper.author.trim() && (
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={draft.coverAuthor}
              onChange={(e) => patch({ coverAuthor: e.target.checked })}
            />
            封面带入文稿署名 · {paper.author}
          </label>
        )}
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={draft.includeSources}
            onChange={(e) => patch({ includeSources: e.target.checked })}
          />
          附来源索引，保留章节、范围与数据列
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={draft.includeNames}
            onChange={(e) => patch({ includeNames: e.target.checked })}
          />
          在出处中列明文稿、工作簿与工作表名称
        </label>
        <p className="lydf-tip">
          每页保留证据编号与位置。关闭名称后，工作簿和工作表改用编号。封面标题、图表中的文字、自拟内容、正式著录和讲稿仍需自己检查。
        </p>
        {!valid && (
          <p className="lyx-error" role="alert">
            请填写标题，目标时长应在 0.1 到 180 分钟之间。
          </p>
        )}
      </div>
    </Dialog>
  )
}

export function Projection({
  output,
  page,
  go,
  details = true,
}: {
  output: Output
  page: number
  go: (n: number) => void
  details?: boolean
}) {
  const { deck } = output
  const end = deck.slides.length - 1
  const n = Math.min(end, Math.max(0, page))
  const slide = deck.slides[n]
  const [zoom, scale] = useState(1)
  const grid = useMemo(
    () => (isData(slide.layout) ? parseData(slide.body, slide.layout).grid : undefined),
    [slide],
  )
  const group = output.groups.find((g) => g.start <= n && g.end >= n)
  const issues = output.issues.filter((i) => i.page === n)
  return (
    <section className="lydf-stack lydf-projection">
      <div className="lydf-viewport" data-expanded={zoom > 1} key={n} tabIndex={zoom > 1 ? 0 : -1}>
        <div className="lydf-canvas" style={{ width: zoom * 100 + '%', maxWidth: 'none' }}>
          <Canvas deck={deck} page={n} />
        </div>
      </div>
      <div className="lyx-line">
        <Button icon={ArrowLeft} label="预览上一页" disabled={!n} onClick={() => go(n - 1)} />
        <label className="lydf-jump">
          <select aria-label="选择演示预览页" value={n} onChange={(e) => go(+e.target.value)}>
            {deck.slides.map((item, i) => (
              <option key={i} value={i}>
                {i + 1} / {end + 1} · {item.title}
              </option>
            ))}
          </select>
        </label>
        <Button icon={ArrowRight} label="预览下一页" disabled={n === end} onClick={() => go(n + 1)} />
        <Button
          icon={zoom === 1 ? ZoomIn : ZoomOut}
          label={zoom === 1 ? '放大预览' : '适应预览宽度'}
          onClick={() => scale(zoom === 1 ? 2.5 : 1)}
        />
      </div>
      {grid && (
        <details className="lyx-details" key={'grid' + n}>
          <summary>核对本页数据 · {grid.rows.length} 行</summary>
          <Numbers grid={grid} />
          <small>{slide.source}</small>
        </details>
      )}
      {details && (
        <>
          <small>
            {n === 0 ? '封面' : n < output.main ? '答辩正文' : '答辩备查'} · {layouts[slide.layout]}
          </small>
          {group && <p className="lydf-locator">{group.location}</p>}
          {!!slide.notes && (
            <details className="lyx-details">
              <summary>查看本页讲者备注</summary>
              <p className="lydf-note">{slide.notes}</p>
            </details>
          )}
          {issues.map((item, i) => (
            <p key={i} className={item.blocking ? 'lyx-error' : 'lydf-warn'}>
              {item.text}
            </p>
          ))}
        </>
      )}
    </section>
  )
}

interface Task {
  progress: string
  busy: boolean
  error: string
  stop: () => void
  fail: (message: string) => void
  run: (
    label: string,
    action: (signal: AbortSignal, step: (s: string) => void) => Promise<void>,
  ) => Promise<void>
}
export function Review({
  project,
  output,
  task,
  close,
  generate,
  verify,
  repair,
  fix,
}: {
  project: Project
  output: Output
  task: Task
  close: () => void
  generate: () => void
  verify: (signal: AbortSignal, step: (s: string) => void) => Promise<void>
  repair?: { label: string; run: () => void }
  fix: (card: number) => void
}) {
  const [page, go] = useState(0)
  const [agreed, confirm] = useState(false)
  const [writing, compose] = useState(false)
  const [planned, change] = useState<Timing>(() => ({
    seconds: evenly(output),
    notes: false,
    appendix: false,
  }))
  const [waiting, protect] = useState(false)
  const [printed, done] = useState(false)
  const { save } = useStudio()
  const { main, deck, issues } = output
  const blocked = issues.some((i) => i.blocking)
  const toc = deck.slides.length - main
  const leave = () => {
    task.stop()
    close()
  }
  function back() {
    task.fail('')
    change({ ...planned, notes: false })
    compose(false)
  }
  function write() {
    void task.run('编排逐页讲稿', async (signal, step) => {
      const { handout } = await import('./handout')
      signal.throwIfAborted()
      const bytes = await handout(output, planned)
      signal.throwIfAborted()
      await verify(signal, step)
      signal.throwIfAborted()
      step('等待系统保存')
      protect(true)
      try {
        await save(project.title.trim() + ' · 逐页讲稿', 'docx', bytes)
      } finally {
        protect(false)
      }
      if (!signal.aborted) {
        done(true)
        back()
      }
    })
  }
  if (writing)
    return (
      <ScriptPreview
        output={output}
        plan={planned}
        change={change}
        close={back}
        save={write}
        progress={task.progress}
        error={task.error}
        repair={repair}
        waiting={waiting}
        stop={task.stop}
      />
    )
  return (
    <Dialog
      wide
      title="核对答辩演示"
      onClose={leave}
      footer={
        <>
          {task.error && (
            <p className="lydf-error lyx-error" role="alert">
              {task.error}
              {repair && (
                <Button tone="soft" onClick={repair.run}>
                  {repair.label}
                </Button>
              )}
            </p>
          )}
          {task.busy ? (
            <>
              <span className="lydf-busy" role="status">
                <LoaderCircle size={15} className="lyx-spin" />
                {task.progress}
              </span>
              <Button onClick={leave}>停止</Button>
            </>
          ) : (
            <>
              <Button onClick={leave}>返回编排</Button>
              <Button tone="primary" icon={Presentation} disabled={blocked || !agreed} onClick={generate}>
                生成可编辑演示
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="lydf-stack" inert={task.busy}>
        <div className="lydf-review-top">
          <ClipboardCheck size={21} />
          <div>
            <strong>{project.title}</strong>
            <p>
              共 {deck.slides.length} 页 · 正文含封面 {main} 页 · 备查 {toc} 页
            </p>
            <small>
              {output.references} 条题录 · {output.footnotes} 条脚注 · {output.notes} 页含备注
            </small>
          </div>
        </div>
        <p className="lydf-tip">
          演练目标 {project.minutes} 分钟。若不计备查页，正文每页平均约{' '}
          {Math.round((project.minutes * 60) / main)} 秒。实际节奏请用「演练」核对。
        </p>
        <div className="lyx-line lydf-wrap">
          <Button
            icon={FileDown}
            tone="outline"
            disabled={blocked}
            onClick={() => {
              task.fail('')
              compose(true)
            }}
          >
            另存逐页讲稿
          </Button>
          <small role="status">
            {printed ? '已保存 Word，演示仍可继续核对。' : '按页配时，预览后另存 Word。'}
          </small>
        </div>
        <Projection output={output} page={page} go={go} details={false} />
        <details className="lyx-details" open={!!issues.length}>
          <summary>投影与来源提示 · {issues.length} 项</summary>
          {!issues.length && <p>未发现常见的投影问题，请继续人工核对。</p>}
          <div className="lydf-checks">
            {issues.map((row, i) => (
              <div key={i} data-blocked={row.blocking}>
                <p>
                  {row.page !== undefined ? '第 ' + (row.page + 1) + ' 页 · ' : ''}
                  {row.text}
                </p>
                {row.card !== undefined ? (
                  <Button onClick={() => fix(row.card!)}>去调整</Button>
                ) : (
                  row.page !== undefined && <Button onClick={() => go(row.page!)}>查看</Button>
                )}
              </div>
            ))}
          </div>
        </details>
        <details className="lyx-details">
          <summary>按页核对来源与口径</summary>
          <div className="lydf-checks">
            {output.groups.map((group) => (
              <div key={group.card}>
                <p>
                  第 {group.start + 1}
                  {group.start === group.end ? '' : '–' + (group.end + 1)} 页　{group.location}
                </p>
                <Button onClick={() => fix(group.card)}>去调整</Button>
              </div>
            ))}
          </div>
        </details>
        {!!output.notes && (
          <details className="lyx-details" open>
            <summary>
              <StickyNote size={14} /> 核对讲稿与选入的原文
            </summary>
            <div className="lydf-checks">
              {deck.slides.map(
                (slide, n) =>
                  slide.notes && (
                    <div key={n}>
                      <div>
                        <strong>
                          第 {n + 1} 页 · {slide.title}
                        </strong>
                        <p className="lydf-note">{slide.notes}</p>
                      </div>
                    </div>
                  ),
              )}
            </div>
          </details>
        )}
        <p className="lydf-warn">
          生成前会重新比对本机材料。仅核对来源是否发生变动，不验证结论。成果是独立副本，不随原稿变化。
          {project.includeSources && '生成后若改动数据或页序，请复查索引。'}
          {project.includeNames && '出处会显示作品和工作表名称。'}
          {project.coverAuthor && '封面含署名。'}
          {output.notes > 0 && '如果 PPTX 勾选了包含备注，接收人可以看到讲稿。'}
        </p>
        <label className="lyx-check">
          <input
            type="checkbox"
            disabled={blocked}
            checked={agreed}
            onChange={(e) => confirm(e.target.checked)}
          />
          我已核对公开内容、数据口径、出处和随附备注
        </label>
        {blocked && (
          <p className="lyx-error" role="alert">
            请先处理超出页面范围的内容或无效设置。
          </p>
        )}
      </div>
    </Dialog>
  )
}
