import { useState } from 'react'
import { ArrowUpRight, Download, FileSpreadsheet, ReceiptText, Search } from 'lucide-react'
import { data, openThread, safeError, scope, toast } from '../core/app'
import { formatQuota, type StationSnapshot } from '../engine'
import { platform } from '../platform'
import { Field, Modal, Spinner, Toggle, errorCaption } from '../ui/primitives'
import type { ReportChoices } from './export'
import { charged, type Analysis, type Filter, type Row } from './analysis'

type Props = { site: StationSnapshot; rows: Row[]; close: () => void }
export function Details({
  site,
  rows,
  close,
  lookup,
}: { lookup: (key: string, at: number) => void } & Props) {
  const [limit, more] = useState(50)
  const [q, search] = useState('')
  const [active, pick] = useState<Row>()
  const matches = q.trim()
    ? rows.filter((r) =>
        [r.group, r.model, r.actualModel, r.token, r.project.title, r.requestId].some((v) =>
          v?.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
        ),
      )
    : rows
  return (
    <Modal
      title="分析明细"
      hint={
        '本次筛选命中 ' + rows.length.toLocaleString() + ' 条消费记录。点击一条核对项目归属和调用信息。'
      }
      close={close}
      wide
      extra="ly-usage-popover"
    >
      <div className="ly-usage-find">
        <Search size={15} />
        <input
          type="search"
          placeholder="搜索模型、分组、令牌、项目或请求 ID"
          value={q}
          onChange={(e) => {
            search(e.target.value)
            more(50)
          }}
        />
      </div>
      <div className="ly-usage-results">
        {matches.slice(0, limit).map((r, i) => (
          <div key={r.id + '-' + i}>
            <button onClick={() => pick(active === r ? undefined : r)} aria-expanded={active === r}>
              <span>
                <b>{r.model || '未提供模型'}</b>
                <small>
                  {r.group || '未提供分组'} · {r.token || '未提供令牌'}
                </small>
              </span>
              <span>
                <b>{charged(r) ? formatQuota(site, r.quota) : '未提供'}</b>
                <small>{new Date(r.at * 1000).toLocaleString('zh-CN', { hour12: false })}</small>
              </span>
            </button>
            {active === r && (
              <div className="ly-usage-log">
                <div>
                  <span>项目</span>
                  <b>{r.project.title}</b>
                </div>
                <div>
                  <span>返回模型</span>
                  <b>{r.actualModel || '未提供'}</b>
                </div>
                <div>
                  <span>输入 / 输出</span>
                  <b>
                    {r.input.toLocaleString()} / {r.output.toLocaleString()} tokens
                  </b>
                </div>
                <div>
                  <span>命中缓存</span>
                  <b>{r.cached.toLocaleString()} tokens</b>
                </div>
                <div>
                  <span>耗时</span>
                  <b>{r.seconds} 秒</b>
                </div>
                <div>
                  <span>请求 ID</span>
                  <b>{r.requestId || '未提供'}</b>
                </div>
                <div className="row wrap">
                  {r.project.thread && (
                    <button
                      className="text-btn"
                      onClick={() => {
                        if (data().threads.some((t) => t.id === r.project.thread))
                          openThread(r.project.thread!, r.project.entry)
                        else toast('该对话已移除。', 'alert')
                      }}
                    >
                      查看原任务
                      <ArrowUpRight size={14} />
                    </button>
                  )}
                  {r.requestId && (
                    <button className="text-btn" onClick={() => lookup(r.requestId, r.at * 1000)}>
                      <ReceiptText size={14} />
                      按请求编号查账
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
        {!matches.length && <p className="footnote">没有找到匹配项。</p>}
        {matches.length > limit && (
          <button className="text-btn" onClick={() => more(limit + 50)}>
            继续显示
          </button>
        )}
      </div>
    </Modal>
  )
}
export function ExportReport({
  site,
  report,
  filters,
  rows,
  close,
}: Props & { report: Analysis; filters: Filter }) {
  const [options, choose] = useState<ReportChoices>({ names: false, details: false, ids: false })
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const change = (v: Partial<ReportChoices>) => choose({ ...options, ...v })
  const save = async () => {
    if (busy) return
    const owner = scope()
    fail('')
    wait(true)
    try {
      const { buildAccountWorkbook } = await import('./export')
      const bytes = await buildAccountWorkbook(site, report, filters, options)
      if (owner !== scope()) return
      await platform.saveFile(
        '灵元使用分析-' + report.range.first + '-' + report.range.last + '.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        bytes,
      )
      if (owner === scope()) {
        toast('已保存用量分析工作簿。')
        close()
      }
    } catch (e) {
      if (owner === scope()) fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="导出用量分析"
      close={() => {
        if (!busy) close()
      }}
      hint={'仅导出当前筛选的 ' + rows.length.toLocaleString() + ' 条消费记录的汇总。'}
      small
      extra="ly-usage-popover"
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? <Spinner /> : <Download size={16} />}保存 Excel
          </button>
        </>
      }
    >
      <p className="ly-usage-note">
        <FileSpreadsheet size={19} />
        含统计口径和分组、模型、令牌、项目、日期五张汇总表，金额为可计算的数值。
      </p>
      <Field label="导出内容">
        <span>分组和模型名称会保留，项目名和令牌名称默认用代号替代。导出文件没有加密。</span>
      </Field>
      <div className="ly-usage-options">
        <div>
          包含令牌名称和项目名
          <Toggle
            disabled={busy}
            label="包含令牌名称和项目名"
            value={options.names}
            onChange={(names) => change({ names })}
          />
        </div>
        <div>
          另附消费明细
          <Toggle
            disabled={busy}
            label="另附消费明细"
            value={options.details}
            onChange={(details) => change({ details, ids: false })}
          />
        </div>
        {options.details && (
          <div>
            明细包含请求编号
            <Toggle
              disabled={busy}
              label="明细包含请求编号"
              value={options.ids}
              onChange={(ids) => change({ ids })}
            />
          </div>
        )}
      </div>
      <p className="footnote">
        不导出密钥、对话正文、任务标题或站点日志的内容字段。分享前请检查是否还有可识别的信息。
      </p>
      {errorCaption(issue)}
    </Modal>
  )
}
