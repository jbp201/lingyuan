import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, FilePlus2, LoaderCircle } from 'lucide-react'
import { createWork } from '../library'
import { errorText } from '../model'
import { Button, Dialog, useStudio } from '../shared'
import { deliveryInfo, makesCopy, products, type Product } from './match-output'
import { selectedWrites, type Report } from './match-engine'
import { runMatch } from './match-job'
import type { MatchInput } from './match-model'

export function MatchDelivery({
  title,
  input,
  report,
  skip,
  verify,
  close,
  finish,
}: {
  title: string
  input: MatchInput
  report: Report
  skip: Set<number>
  verify: (signal: AbortSignal) => Promise<void>
  close: () => void
  finish: () => void
}) {
  const { scope, open, save, notify } = useStudio()
  const [product, set] = useState<Product>('book')
  const [name, edit] = useState((title.slice(0, 86) || '明细') + ' · 核对结果')
  const [approved, approve] = useState(false)
  const [busy, wait] = useState<'compute' | 'save'>()
  const [error, warn] = useState('')
  const [created, complete] = useState<{ id: string; title: string }>()
  const job = useRef<AbortController | null>(null)
  const info = useMemo(() => deliveryInfo(input, report, product), [input, report, product])
  const chosen = useMemo(() => selectedWrites(report, skip), [report, skip])
  const copy = makesCopy(product)
  const confirm = copy && chosen.replaced > 0
  const possible = !info.issue && !!name.trim() && (!confirm || approved)
  useEffect(() => () => job.current?.abort(), [])
  function dismiss() {
    if (created) {
      finish()
      return
    }
    if (!busy) close()
  }
  async function deliver() {
    if (!possible || job.current) return
    const controller = new AbortController()
    const { signal } = controller
    job.current = controller
    wait('compute')
    warn('')
    try {
      await verify(signal)
      const result = await runMatch({ kind: 'deliver', product, input, report, skip: [...skip] }, signal)
      signal.throwIfAborted()
      if (copy) {
        await verify(signal)
        wait('save')
        const work = await createWork(name.trim(), result, scope)
        if (!signal.aborted) complete({ title: work.title, id: work.id })
      } else {
        const { writeWorkbook } = await import('./excel')
        const bytes = await writeWorkbook(result)
        await verify(signal)
        wait('save')
        await save(name.trim(), 'xlsx', bytes)
        if (!signal.aborted) {
          notify('已生成' + products[product] + '。')
          close()
        }
      }
    } catch (reason) {
      if (!signal.aborted) warn(errorText(reason))
    } finally {
      if (job.current === controller) {
        job.current = null
        wait(undefined)
      }
    }
  }
  if (created)
    return (
      <Dialog
        title="已新建核对工作簿"
        onClose={finish}
        footer={
          <>
            <Button onClick={finish}>留在原表</Button>
            <Button
              tone="primary"
              onClick={() => {
                finish()
                open(created.id)
              }}
            >
              打开副本
            </Button>
          </>
        }
      >
        <div className="lym-dialog">
          <h4>{created.title}</h4>
          <p>
            已在本机作品库创建 {info.pages} 张工作表，写入 {chosen.cells} 格。原件未改动。需要完整 Excel
            时打开副本再导出。
          </p>
        </div>
      </Dialog>
    )
  return (
    <Dialog
      title="确认生成范围"
      onClose={dismiss}
      footer={
        <>
          {busy === 'compute' ? (
            <Button onClick={() => job.current?.abort()}>停止生成</Button>
          ) : (
            <Button disabled={!!busy} onClick={close}>
              返回核对
            </Button>
          )}
          <Button
            tone="primary"
            icon={busy ? LoaderCircle : copy ? FilePlus2 : Download}
            disabled={!!busy || !possible}
            onClick={() => void deliver()}
          >
            {busy
              ? busy === 'compute'
                ? '正在整理…'
                : '正在保存…'
              : copy
                ? '新建结果工作簿'
                : '导出 Excel'}
          </Button>
        </>
      }
    >
      <div className="lym-dialog">
        <div className="lym-products">
          {(Object.keys(products) as Product[]).map((key) => (
            <button
              key={key}
              disabled={!!busy}
              type="button"
              aria-pressed={product === key}
              onClick={() => {
                set(key)
                approve(false)
                warn('')
                edit(
                  makesCopy(key)
                    ? title.slice(0, 86) + ' · 核对结果'
                    : key === 'summary'
                      ? '核对汇总'
                      : '核对差异',
                )
              }}
            >
              {product === key && <Check size={14} />}
              {products[key]}
            </button>
          ))}
        </div>
        <label>
          {copy ? '新作品名称' : 'Excel 名称'}
          <input
            aria-label="结果名称"
            disabled={!!busy}
            maxLength={100}
            value={name}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <p className="lym-note">
          {copy
            ? '主表所选区域将单独生成一份可编辑的静态值副本。公式保留计算结果，错误保留错误值。其他页面、公式和报表关联不复制。'
            : product === 'summary'
              ? '只有统计数量，不含明细、编号、工作簿名、字段名、规则或公式。'
              : '含原行号、匹配键和字段差异值。交付前请检查接收范围。'}
        </p>
        {copy && (
          <p>
            拟为 {chosen.rows} 行回填 {chosen.cells} 格，已手动跳过 {report.stats.writeRows - chosen.rows}{' '}
            行。不会写回原件。
          </p>
        )}
        {confirm && (
          <label className="lym-approve">
            <input
              disabled={!!busy}
              type="checkbox"
              checked={approved}
              onChange={(e) => approve(e.target.checked)}
            />
            我已核对，同意在副本中更新 {chosen.replaced} 个已有值
          </label>
        )}
        {(info.issue || error) && (
          <p className="lyx-error" role="alert">
            {info.issue || error}
          </p>
        )}
        <div className="lym-manifest">
          {info.tables.map((t) => (
            <div key={t.name}>
              <b>{t.name}</b>
              <small>
                {t.lines.toLocaleString()} 行数据 · {t.width} 列
              </small>
            </div>
          ))}
        </div>
        <small>
          含表头共 {info.cells.toLocaleString()} 格 · {info.pages}{' '}
          张表。超过单页行数会自动分表。按全部核对记录生成，筛选只影响查看。
        </small>
      </div>
    </Dialog>
  )
}
