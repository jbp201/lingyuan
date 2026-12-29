import { useEffect, useRef, useState } from 'react'
import { Archive, Copy, Download, FileText } from 'lucide-react'
import { copyText } from '../../core/clipboard'
import { Confirm, Modal, Spinner } from '../../ui/primitives'
import { baseName, errorText } from '../data'
import type { PythonStudioProps, RunSummary } from '../contracts'
import { Figure } from '../Figure'
import { Interval, type Snapshot } from './Summary'
import { isSurvey } from '../survey/model'
import {
  archive,
  concise,
  fingerprint,
  htmlBytes,
  markdown,
  sourceOf,
  tablesFor,
  type Provenance,
} from './records'

type Props = Pick<PythonStudioProps, 'saveFile' | 'openReport'> & {
  snapshot: Snapshot
  result: RunSummary
  stale: boolean
  close: () => void
}

export function ReportDialog({ snapshot, result, stale, close, openReport, saveFile }: Props) {
  const content = useRef<HTMLDivElement>(null)
  const [busy, working] = useState(false)
  const [packing, pack] = useState(false)
  const [error, warn] = useState('')
  const [audit, set] = useState<Provenance>()
  const [done, show] = useState('')
  const meta = sourceOf(snapshot)
  const { report: r } = snapshot
  useEffect(() => {
    let mounted = true
    void fingerprint(snapshot)
      .then((value) => {
        if (mounted) set(value)
      })
      .catch((reason) => {
        if (mounted) warn(errorText(reason))
      })
    return () => {
      mounted = false
    }
  }, [snapshot])
  async function write(kind: 'html' | 'doc' | 'bundle') {
    if (!audit || !content.current || busy) return
    working(true)
    warn('')
    show('')
    try {
      if (kind === 'doc') {
        openReport?.(meta.title, markdown(snapshot, result, audit))
        close()
        return
      }
      const html = htmlBytes(content.current)
      const name = baseName(meta.title)
      if (kind === 'html') await saveFile(name + '.html', 'text/html;charset=utf-8', html)
      else
        await saveFile(
          name + ' · 复现包.zip',
          'application/zip',
          await archive(snapshot, result, audit, html),
        )
      show(kind === 'html' ? '已保存独立图文报告。' : '已保存复现包，包含本次运行时的数据与脚本。')
    } catch (reason) {
      warn(errorText(reason))
    } finally {
      working(false)
    }
  }
  return (
    <Modal
      title="分析报告"
      wide
      extra="lyp-modal lyp-report-dialog"
      close={() => {
        if (!busy) close()
      }}
      hint={
        stale
          ? '脚本或数据在运行后已更改。以下报告和复现包使用上一次运行的快照。'
          : '本机生成。报告含结果和观测图，复现包还包含数据表原文。请核对后再分享。'
      }
      foot={
        <>
          {busy && <Spinner />}
          <button className="btn sm" disabled={!audit || busy} onClick={() => pack(true)}>
            <Archive size={15} />
            复现包
          </button>
          {openReport && (
            <button
              className="btn sm"
              title="将摘要、结果表和资料来源转为可编辑的办公文档"
              disabled={!audit || busy}
              onClick={() => void write('doc')}
            >
              <FileText size={15} />
              转到文档
            </button>
          )}
          <button className="btn primary sm" disabled={!audit || busy} onClick={() => void write('html')}>
            <Download size={15} />
            图文报告
          </button>
        </>
      }
    >
      {error && (
        <p role="alert" className="alert-panel">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="lyp-method-note">
          {done}
        </p>
      )}
      <div className="lyp-copy-section">
        <button
          className="text-btn"
          onClick={() =>
            void copyText(
              [
                meta.title,
                meta.demo ? '合成课堂示例，不能用于真实研究结论。' : '',
                r.direction + '。输入 ' + r.total + ' 行，纳入 ' + r.used + ' 行。',
                ...r.excluded,
                ...r.assumptions,
                ...r.findings,
                ...r.limitations,
              ]
                .filter(Boolean)
                .join('\n\n'),
            )
              .then(() => show('已复制方法、结果和局限说明。'))
              .catch((e) => warn(errorText(e)))
          }
        >
          <Copy size={14} />
          复制方法与结果
        </button>
      </div>
      <div className="lyp-study-paper" ref={content}>
        <small>灵元 · 科研分析　{meta.date}</small>
        <h2>{meta.title}</h2>
        {meta.demo && (
          <p className="lyp-method-note">合成课堂示例，仅用于学习与复核算法，不能当作真实研究发现。</p>
        )}
        {!meta.template && (
          <p className="lyp-method-note">
            这份报告来自已修改或早期版本的脚本，请核对计算过程与文稿是否一致。
          </p>
        )}
        <h3>方法与样本</h3>
        {isSurvey(r.kind) && meta.template && (
          <p className="lyp-method-note">
            本报告使用汇总数据。逐人得分和排除明细仅在本机结果表与复现包中提供。分享前请检查题目、类别名称和小样本格。
          </p>
        )}
        <p>
          {r.direction}。分析表共 {r.total} 行，纳入 {r.used} 行，排除 {r.total - r.used} 行。
        </p>
        {r.excluded.map((text, i) => (
          <p key={i}>排除 · {text}</p>
        ))}
        {r.assumptions.map((text, i) => (
          <p key={i}>{text}</p>
        ))}
        <h3>分析结果</h3>
        {r.findings.map((text, i) => (
          <p key={i}>{text}</p>
        ))}
        <Interval report={r} />
        {tablesFor(result, r.kind).map((table, i) => (
          <article key={i}>
            <h4>{table.title}</h4>
            <div className="lyp-grid">
              <table>
                <thead>
                  <tr>
                    {table.columns.map((column, j) => (
                      <th key={j}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, n) => (
                    <tr key={n}>
                      {row.map((cell, k) => (
                        <td key={k}>{concise(cell)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {table.total > table.rows.length && (
              <small>预览前 {table.rows.length} 行，完整清单请查看复现包。</small>
            )}
          </article>
        ))}
        <h3>图形与解释</h3>
        {result.output
          .filter((item) => item.type === 'figure')
          .map((item, i) => (
            <Figure
              key={i}
              figure={item}
              saveFile={saveFile}
              printable
              warn={(error) => warn(errorText(error))}
            />
          ))}
        <p>{r.chartNote}</p>
        {r.limitations.map((text, i) => (
          <p key={i}>{text}</p>
        ))}
        <h3>复现信息</h3>
        <p>
          使用 {snapshot.input.datasets[0].name} 的规范化 CSV 内容。{meta.versions}
        </p>
        <code>{meta.signature}</code>
        {audit && (
          <>
            <code>主表 SHA-256　{audit.table}</code>
            <code>脚本 SHA-256　{audit.script}</code>
            <code>运行参数 SHA-256　{audit.parameters}</code>
          </>
        )}
        <h3>方法资料</h3>
        {meta.references.map(([name, url]) => (
          <p key={url}>
            {name}
            <br />
            <small>{url}</small>
          </p>
        ))}
      </div>
      {packing && (
        <Confirm
          title="导出可复跑的分析包"
          action="保存复现包"
          close={() => pack(false)}
          confirm={() => write('bundle')}
        >
          ZIP 包含本次运行时的 {snapshot.input.datasets.length}{' '}
          张输入表、脚本、参数、标准输入、结果表和图文报告，未加密。请先确认数据有权分享，并选择可信的保存位置。
        </Confirm>
      )}
    </Modal>
  )
}
