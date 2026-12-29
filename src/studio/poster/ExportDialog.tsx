import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileJson,
  FileType2,
  LoaderCircle,
  Presentation,
  Square,
} from 'lucide-react'
import { Button, Dialog, useStudio } from '../shared'
import { useTask } from '../reading/useTask'
import { pack } from './archive'
import { numberOf, pageName, type Poster } from './model'
import type { Plan } from './drawing'
import { Stage } from './Preview'
import { compose } from './layout'

interface Props {
  poster: Poster
  plan: Plan
  close: () => void
  jump: (id: string) => void
  fit: (size: number) => void
  done: (message: string) => void
}
type Proof = { bytes: Uint8Array; warnings: string[] }
function PrintPreview({ proof, plan }: { proof: Proof; plan: Plan }) {
  const holder = useRef<HTMLDivElement>(null)
  const [status, report] = useState('正在读取实际 PDF 页面…')
  useEffect(() => {
    let live = true
    const target = holder.current!
    const canvas = document.createElement('canvas')
    let dispose: (() => void) | undefined
    void (async () => {
      const { openPdf } = await import('../pdf/pdf')
      if (!live) return
      const job = openPdf(proof.bytes)
      let done = false
      dispose = () => {
        if (!done) {
          done = true
          void job.destroy().catch(() => {})
        }
      }
      try {
        const doc = await job.promise
        if (!live) return
        const page = await doc.getPage(1)
        if (!live) return
        const viewport = page.getViewport({ scale: Math.min(1.6, 2380 / Math.max(plan.w, plan.h)) })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await page.render({ canvas, viewport }).promise
        if (!live) return
        target.append(canvas)
        report('')
      } finally {
        dispose()
      }
    })().catch(() => {
      if (live) report('此设备未能显示校样。请先保存 PDF，再使用阅读器核对。')
    })
    return () => {
      live = false
      dispose?.()
      canvas.remove()
      canvas.width = canvas.height = 0
    }
  }, [proof, plan])
  return (
    <>
      {status && <small role="status">{status}</small>}
      <div className="lypo-proof">
        <Stage plan={plan}>
          <div className="lypo-paper" ref={holder} />
        </Stage>
      </div>
    </>
  )
}

export function ExportDialog({ poster, plan, close, jump, done, fit }: Props) {
  const task = useTask()
  const { save } = useStudio()
  const [proof, set] = useState<Proof>()
  const [mode, choose] = useState<'pdf' | 'pptx' | 'json'>('pdf')
  const [saving, mark] = useState(false)
  const [confirmed, confirm] = useState(false)
  const [candidate, suggest] = useState<{ size: number; points: number; usage: number } | null>()
  const title =
    Array.from(poster.title.trim() || '学术海报')
      .slice(0, 48)
      .join('') +
    ' · ' +
    poster.format +
    (poster.direction === 'portrait' ? '竖版' : '横版')
  const errors = plan.issues.filter((i) => i.stop)
  function trySmaller() {
    void task.run('试排正文与图注', async (signal) => {
      for (let size = poster.size - 1; size >= 20; size--) {
        signal.throwIfAborted()
        const trial = compose({ ...poster, size })
        if (!trial.issues.some((i) => i.stop)) {
          suggest({ size, points: trial.body, usage: trial.usage })
          return
        }
        if ((poster.size - size) % 3 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
      if (!signal.aborted) suggest(null)
    })
  }
  const name = (id: string) =>
    id === 'header'
      ? '标题区'
      : id === 'footer'
        ? '页脚'
        : '区块 ' + numberOf(poster.blocks.findIndex((b) => b.id === id))
  function run() {
    void task.run('准备输出', async (signal, step) => {
      if (mode === 'pdf' && !proof) {
        const { printPoster } = await import('./pdf')
        const result = await printPoster(poster.title, plan, signal, step)
        if (!signal.aborted) set(result)
        return
      }
      const data =
        mode === 'json'
          ? JSON.stringify(pack(poster))
          : mode === 'pdf'
            ? proof!.bytes
            : await (await import('./pptx')).editablePoster(poster.title, plan, signal, step)
      signal.throwIfAborted()
      mark(true)
      step('请在系统中选择保存位置')
      try {
        await save(mode === 'json' ? title + ' · 海报源文件' : title, mode, data)
        if (!signal.aborted)
          done(
            mode === 'json' ? '已交给系统保存海报源文件。' : '已交给系统保存 ' + mode.toUpperCase() + '。',
          )
      } finally {
        mark(false)
      }
    })
  }
  return (
    <Dialog
      wide
      title={proof ? '单页 PDF 校样' : '校对与导出'}
      onClose={() => {
        if (!task.busy) close()
      }}
      footer={
        <>
          {task.error && (
            <p className="lydf-error lyx-error" role="alert">
              {task.error}
            </p>
          )}
          {task.busy ? (
            <>
              <LoaderCircle size={17} className="lyx-spin" />
              <span className="lyx-flex" role="status">
                {task.progress}
              </span>
              {!saving && (
                <Button icon={Square} onClick={task.stop}>
                  停止
                </Button>
              )}
            </>
          ) : (
            <>
              {proof ? (
                <Button
                  icon={ArrowLeft}
                  onClick={() => {
                    set(undefined)
                    task.fail('')
                  }}
                >
                  返回校对
                </Button>
              ) : (
                <Button onClick={close}>继续编辑</Button>
              )}
              <Button
                tone="primary"
                icon={proof || mode !== 'pdf' ? Download : ClipboardCheck}
                onClick={run}
                disabled={mode === 'json' ? !confirmed : !!errors.length}
              >
                {proof
                  ? '导出此 PDF'
                  : mode === 'pdf'
                    ? '生成 PDF 校样'
                    : mode === 'pptx'
                      ? '导出 PPTX'
                      : '导出源文件'}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="lydf-stack">
        <strong>
          {pageName(poster)} · 单页 · 正文基准 {plan.body.toFixed(1)} pt
        </strong>
        {proof ? (
          <>
            {proof.warnings.map((text) => (
              <p className="lydf-warn" key={text}>
                {text}
              </p>
            ))}
            <PrintPreview proof={proof} plan={plan} />
            <small>
              本页由刚生成的 PDF 渲染，可放大检查中文、数据和图注。交印前选「实际大小」或
              100%，先与印厂确认边距、颜色和分辨率。
            </small>
          </>
        ) : (
          <>
            <div className="lypo-formats" role="group" aria-label="输出格式">
              {(
                [
                  ['pdf', FileType2, 'PDF', '印刷校样'],
                  ['pptx', Presentation, 'PPTX', '可编辑展板'],
                  ['json', FileJson, 'JSON', '海报源文件'],
                ] as const
              ).map(([id, Icon, label, subtitle]) => (
                <button
                  key={id}
                  aria-pressed={id === mode}
                  disabled={task.busy}
                  onClick={() => {
                    choose(id)
                    task.fail('')
                    confirm(false)
                  }}
                >
                  <Icon size={20} />
                  <strong>{label}</strong>
                  <small>{subtitle}</small>
                </button>
              ))}
            </div>
            {mode === 'json' ? (
              <>
                <p className="lydf-tip">
                  可在另一台安装灵元的设备上，从任一文稿的「学术海报」导入。即使版面溢出也可备份。
                </p>
                <label className="lyx-check">
                  <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
                  我了解源文件未加密，含所有区块、图片、数据、取材位置和二维码内容。
                </label>
              </>
            ) : (
              <>
                <p className="lydf-tip">
                  {mode === 'pdf'
                    ? '单页 RGB，无额外出血。常用中文嵌入字体，图表为矢量。先生成实际校样，确认后保存。'
                    : '单页自定义尺寸。字号、图例和表格行高在其他设备可能变化。图表内嵌展示数据，分享前请复核。'}
                </p>
                {!!plan.issues.length ? (
                  <div className="lypo-checks">
                    <strong>
                      {errors.length ? '请先修正 ' + errors.length + ' 处问题' : '交付前请核对'}
                    </strong>
                    {[...errors, ...plan.issues.filter((i) => !i.stop)].map((issue, i) => (
                      <button
                        disabled={task.busy}
                        data-stop={issue.stop}
                        key={i}
                        onClick={() => jump(issue.id)}
                      >
                        <span>
                          <b>
                            {name(issue.id)} · {issue.stop ? '需修正' : '提醒'}
                          </b>
                          {issue.message}
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <small>未发现版面溢出。请人工核对图表数值、单位、署名和发表权限。</small>
                )}
                {poster.size > 20 &&
                  plan.groups.some((g) => g.overflow) &&
                  (candidate === undefined ? (
                    <Button disabled={task.busy} tone="soft" onClick={trySmaller}>
                      试排较小字号
                    </Button>
                  ) : candidate ? (
                    <div className="lydf-stack lydf-selection">
                      <strong>正文基准 {candidate.points.toFixed(1)} pt 可排入单页</strong>
                      <small>
                        试排占用正文高度的 {candidate.usage}
                        %。会同步调整区块标题和图注。建议先确认远处是否看得清，采用后仍可撤销。
                      </small>
                      <Button disabled={task.busy} tone="soft" onClick={() => fit(candidate.size)}>
                        采用试排字号
                      </Button>
                    </div>
                  ) : (
                    <small>仅调整正文基准仍无法排入一页。请缩小主图、精简内容或先修正其他问题。</small>
                  ))}
                {!!plan.photos.length && (
                  <div className="lypo-checks">
                    <strong>图片 · 按实际宽度估算</strong>
                    {plan.photos.map((photo) => (
                      <button disabled={task.busy} key={photo.id} onClick={() => jump(photo.id)}>
                        <span>
                          {name(photo.id)} · {photo.pixels} px
                          <br />
                          {photo.millimetres} mm · {photo.density} ppi
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </div>
                )}
                {poster.qr.trim() && (
                  <p className="lydf-tip">
                    二维码会公开此地址，交印前请用手机试扫。
                    <br />
                    {poster.qr.trim()}
                  </p>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
