import { useMemo, useState } from 'react'
import { BookOpenCheck, Columns2, Download, FileSpreadsheet, FileType2, Library } from 'lucide-react'
import { Button, Dialog, useStudio } from '../../shared'
import { useTask } from '../../reading/useTask'
import { groupsOf, type Project, type Round } from './model'
import { totals } from './counts'
import { diagram, type Drawing } from './diagram'
import { studyLibrary } from './material'
import { Notice, Progress } from './pieces'
import { StudyGroups } from './StudyGroups'
import type { Session } from './archive'

export type Destination = { kind: 'reading' | 'library'; id: string; keys: string[] }
interface Props {
  p: Project
  session: Session
  read: (round: Round, code?: string) => void
  leave: (next: Destination) => void
}
function Flow({ drawing: g }: { drawing: Drawing }) {
  return (
    <svg viewBox={`0 0 ${g.w} ${g.h}`} role="img" aria-label="本轮筛选流程图" className="lysc-flow">
      <rect width={g.w} height={g.h} fill="white" />
      {g.items.map((i, n) =>
        i.type === 'rect' ? (
          <rect key={n} x={i.x} y={i.y} width={i.w} height={i.h} fill={i.color} />
        ) : (
          <text
            key={n}
            x={i.right ? i.x + i.w : i.x}
            y={i.y + i.size * 0.88}
            textAnchor={i.right ? 'end' : 'start'}
            fontSize={i.size}
            fontWeight={i.bold ? 650 : 400}
            fill={i.color}
          >
            {i.value}
          </text>
        ),
      )}
    </svg>
  )
}
type Format = 'excel' | 'flow' | 'library'
const actions = { excel: '导出筛选 Excel', flow: '导出流程图 PDF', library: '另建纳入文献库' }
export function Results({ p, read, leave, session }: Props) {
  const { save, scope } = useStudio()
  const task = useTask()
  const [mode, ask] = useState<Format>()
  const [notes, attach] = useState(false)
  const [abstract, share] = useState(false)
  const [created, keep] = useState<Awaited<ReturnType<typeof studyLibrary>>>()
  const [status, report] = useState('')
  const [zoom, scale] = useState(false)
  const [groups, openGroups] = useState(false)
  const t = useMemo(() => totals(p), [p])
  const g = useMemo(() => diagram(p, t), [p, t])
  const detail = [
    ['题摘初筛排除', t.first],
    ['未获取全文', t.lost],
    ['全文排除', t.last],
  ] as const
  const title = (p.pool.demo && !p.pool.name.startsWith('演练 · ') ? '演练 · ' : '') + p.pool.name
  const subset = t.b.pass.filter((r) => !groupsOf(p.work.rows[r.code]?.study).length)
  function select(next: Format) {
    ask(next)
    attach(false)
    share(false)
    report('')
    task.fail('')
    keep(undefined)
  }
  function output() {
    if (!mode || task.busy) return
    void task.run('核对当前筛选记录', async (signal, step) => {
      signal.throwIfAborted()
      if (mode === 'library') {
        const result = await studyLibrary(p, scope, signal, step)
        signal.throwIfAborted()
        keep(result)
        return
      }
      if (mode === 'excel') {
        const bytes = await (await import('./excel')).writeExcel(p, { abstract, notes }, signal, step)
        signal.throwIfAborted()
        await save(title + ' · 筛选核对', 'xlsx', bytes)
        if (!signal.aborted) report('筛选工作簿已交给系统保存。')
      } else {
        const file = await (await import('./flow-pdf')).flowPdf(g, signal, step)
        signal.throwIfAborted()
        await save(title + ' · 筛选流程', 'pdf', file.bytes)
        if (!signal.aborted) report(['流程图已交给系统保存。', ...file.warnings].join(' '))
      }
      if (!signal.aborted) ask(undefined)
    })
  }
  return (
    <div className="lysc-content">
      <div className="lysc-stack lysc-results">
        <div className="lysc-between">
          <div className="lysc-line">
            <strong>筛选核对表</strong>
            <small>
              {t.complete ? '筛选已记录' : '当前进度'} · {t.balanced ? '合计相符' : '数字待核实'}
            </small>
          </div>
          <div className="lysc-line">
            <Button icon={FileType2} tone="outline" onClick={() => select('flow')}>
              流程图 PDF
            </Button>
            <Button icon={FileSpreadsheet} tone="outline" onClick={() => select('excel')}>
              筛选 Excel
            </Button>
            <Button
              icon={Library}
              tone="primary"
              disabled={p.pool.demo || !t.b.pass.length}
              onClick={() => select('library')}
            >
              另建纳入库
            </Button>
          </div>
        </div>
        {status && <Notice>{status}</Notice>}
        {!!session.drafts.size && (
          <p className="lysc-warn">
            有 {session.drafts.size} 张未确认的卡片。汇总和导出只使用已确认的判断。
          </p>
        )}
        {!!t.b.pass.length && (
          <div className="lysc-between lysc-assign">
            <span>
              纳入 <strong>{t.b.pass.length}</strong> 份报告 ·{' '}
              {t.unmapped ? `${t.unmapped} 份未归组` : `对应 ${t.studies} 项研究`}
            </span>
            <Button tone="soft" icon={Library} onClick={() => openGroups(true)}>
              研究归组
            </Button>
          </div>
        )}
        {p.pool.demo && (
          <Notice>演练数据不写入文献库。正式项目可将纳入报告另存为独立题录库后继续研读。</Notice>
        )}
        <div className="lysc-report">
          <div className="lysc-diagram">
            <button
              aria-label={zoom ? '缩小流程图' : '放大流程图'}
              aria-pressed={zoom}
              onClick={() => scale(!zoom)}
            >
              <Flow drawing={g} />
            </button>
          </div>
          <div className="lysc-stack">
            <div className="lysc-numbers">
              <div>
                <strong>{p.pool.records.length}</strong>选入题录
              </div>
              <div>
                <strong>{t.b.pass.length}</strong>纳入报告
              </div>
              <div>
                <strong>{t.studies ?? '待归组'}</strong>关联研究
              </div>
            </div>
            {!t.complete && (
              <p className="lysc-warn">
                还有 {t.suspects} 组重复候选、{t.pending} 条待处理判断。未决分歧单列，导出仅反映当前进度。
              </p>
            )}
            {t.unmapped > 0 && (
              <div className="lysc-batch">
                <strong>{t.unmapped} 份纳入报告尚未填写研究标识</strong>
                <small>
                  多份报告可以对应同一研究。研究数按人工填写的不同标识计算，此处不将报告数直接当作研究数。
                </small>
                <Button tone="soft" onClick={() => read('full', subset[0]?.code)}>
                  为 {subset[0]?.code} 核对研究标识
                </Button>
              </div>
            )}
            <section className="lysc-batch">
              <strong>各环节数量</strong>
              {t.checks.map((c) => (
                <div className="lysc-balance" key={c.name}>
                  <span>
                    {c.name}
                    <small>{c.parts}</small>
                  </span>
                  <b>
                    {c.actual} {c.actual === c.total ? '=' : '≠'} {c.total}
                  </b>
                </div>
              ))}
            </section>
            <section className="lysc-batch">
              <strong>主要理由</strong>
              {detail.map(([name, rows]) => (
                <details key={name} className="lysc-expand" open={rows.length > 0 && rows.length < 6}>
                  <summary>
                    {name}　{rows.reduce((n, pair) => n + pair[1], 0)} 条
                  </summary>
                  {rows.map(([text, n]) => (
                    <div className="lysc-balance" key={text}>
                      <span>{text}</span>
                      <b>{n}</b>
                    </div>
                  ))}
                  {!rows.length && <small>暂无记录</small>}
                </details>
              ))}
            </section>
            <small>
              以实际选入的题录为起点。每条通过初筛的题录暂按一份报告计。请核对多份报告对应的研究、入库前处理、检索范围和筛选方法。本表不能证明综述已符合完整报告规范。
            </small>
          </div>
        </div>
      </div>
      {groups && <StudyGroups session={session} p={p} totals={t} close={() => openGroups(false)} />}
      {mode && (
        <Dialog
          title={created ? '已另建纳入文献库' : actions[mode]}
          onClose={() => {
            if (!task.busy) ask(undefined)
          }}
          footer={
            <>
              <Progress task={task} cancel={mode !== 'library'} />
              {!task.busy && (
                <>
                  <Button onClick={() => ask(undefined)}>{created ? '留在项目' : '取消'}</Button>
                  {created ? (
                    <>
                      <Button
                        icon={BookOpenCheck}
                        tone="outline"
                        onClick={() => leave({ kind: 'library', ...created })}
                      >
                        打开文献库
                      </Button>
                      <Button
                        icon={Columns2}
                        tone="primary"
                        onClick={() => leave({ kind: 'reading', ...created })}
                      >
                        多篇研读
                      </Button>
                    </>
                  ) : (
                    <Button icon={mode === 'library' ? Library : Download} tone="primary" onClick={output}>
                      {actions[mode]}
                    </Button>
                  )}
                </>
              )}
            </>
          }
        >
          <div className="lysc-stack">
            <strong>{title}</strong>
            {created ? (
              <>
                <p>
                  独立题录 {created.keys.length} 条，沿用已关联且文件内容一致的 PDF 位置 {created.linked}{' '}
                  条。原库保持不变。
                </p>
                {!!created.missing && (
                  <p className="lysc-warn">
                    有 {created.missing} 处 PDF 已移除或内容变化，仅保留题录，需重新选择原件。
                  </p>
                )}
                {!!created.anchors && (
                  <small>其中 {created.anchors} 处文字位置已核对文件和页面文字层。</small>
                )}
                {!!created.detached && (
                  <p className="lysc-warn">{created.detached} 处文字层发生变化或无法核实，只保留页码。</p>
                )}
                <small>多篇研读需要另行确认加入哪些 PDF。未关联的报告可在研读中手动补充。</small>
              </>
            ) : (
              <>
                {!t.complete && (
                  <p className="lysc-warn">项目还有待处理项。仅按当前已经确认的有效判断统计。</p>
                )}
                {mode === 'flow' ? (
                  <>
                    <p>
                      生成单页矢量流程图。全文排除列出数量最多的四类主要理由，其余合并计数。完整理由可在筛选
                      Excel 中查看。
                    </p>
                    <small>图中包含项目名称和手工填写的排除理由，请检查个人信息后再分享。</small>
                  </>
                ) : mode === 'excel' ? (
                  <>
                    <p>
                      工作簿包含标准与来源说明、合计核对、题录、已确认的重复关系、主要理由、研究归组和复核结果。请核对代号与检索式是否适合公开。
                    </p>
                    <label className="lyx-check">
                      <input type="checkbox" checked={abstract} onChange={(e) => share(e.target.checked)} />
                      附题录摘要
                    </label>
                    <label className="lyx-check">
                      <input type="checkbox" checked={notes} onChange={(e) => attach(e.target.checked)} />
                      附判断说明与商定依据
                    </label>
                    <small>
                      已关联原件会列出页码和文字位置，不带 PDF
                      文件、文件名、原句或本机路径。说明与理由中的个人信息需人工核查。
                    </small>
                  </>
                ) : (
                  <>
                    <p>
                      将 {t.b.pass.length} 份明确纳入的报告另建为独立文献库，保留题录、摘要和已核对的本机
                      PDF 位置。已排除、待核实和未决分歧均不会带入。
                    </p>
                    <small>不附筛选说明或私人笔记。每次都会生成新副本。</small>
                  </>
                )}
              </>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}
