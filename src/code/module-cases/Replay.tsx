import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CodeWorkspace } from '../workspace'
import { Modal, Spinner } from '../../ui/primitives'
import { boundText, type CaseReport } from './cases'
import { prepareAgain } from './repeat'
import Results from './Results'
import { Examples, Files } from './Review'

export type ReplayRequest = { work: CodeWorkspace; prior: CaseReport; active: () => boolean }
type Ready = Awaited<ReturnType<typeof prepareAgain>>
type Props = { request: ReplayRequest; close: () => void }
export default function Replay({ request, close }: Props) {
  const { work, prior, active } = request
  const [plan, show] = useState<Ready>()
  const [busy, run] = useState(false)
  const [result, publish] = useState<CaseReport>()
  const [issue, problem] = useState('')
  const control = useRef<AbortController | null>(null)
  const once = useRef(false)
  useEffect(() => {
    const ctrl = new AbortController()
    control.current = ctrl
    void prepareAgain(work, prior, ctrl.signal, active)
      .then((snapshot) => {
        if (!ctrl.signal.aborted) show(snapshot)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) problem('无法准备当前版本。请检查原项目、入口和依赖是否仍可用。')
      })
    return () => ctrl.abort()
  }, [request])
  function dismiss() {
    control.current?.abort()
    close()
  }
  async function start() {
    const signal = control.current?.signal
    if (!plan || !signal || signal.aborted || once.current) return
    once.current = true
    if (!active()) {
      problem('本次运行权限已失效，未运行。')
      return
    }
    run(true)
    try {
      const receipt = await work.run(plan, signal)
      if (signal.aborted) return
      const row = work.getState().runs.find((item) => item.id === receipt.requestId)
      if (!active() || !row?.checks || row.checks.lease !== prior.lease) throw Error()
      publish(row.checks)
    } catch {
      if (!signal.aborted) problem('未取得可用的复测记录，请在原项目核对。')
    } finally {
      if (!signal.aborted) {
        run(false)
        show(undefined)
      }
    }
  }
  return createPortal(
    <Modal
      title={result ? '本机复测结果' : '核对当前版本'}
      hint="只在本机运行，不回复模型，不改原回执。可在编程台的输出记录中复查。"
      close={dismiss}
      wide
      extra="ly-mc-modal"
      foot={
        <>
          <button type="button" className="btn" onClick={dismiss}>
            {busy ? '停止复测' : result || issue ? '关闭' : '取消'}
          </button>
          {plan && !issue && !busy && (
            <button
              type="button"
              className="btn primary"
              onClick={(e) => {
                if (e.nativeEvent.isTrusted && document.visibilityState === 'visible') void start()
              }}
            >
              仅在本机复测 {prior.spec.cases.length} 例
            </button>
          )}
        </>
      }
    >
      <div className="ly-mc-review">
        <strong>
          <bdi>{prior.path}</bdi> · <bdi>{prior.spec.exportName}</bdi>
        </strong>
        <p>
          上次核对 · {prior.outcomes.filter((v) => v.status === 'match').length} / {prior.outcomes.length}{' '}
          通过
        </p>
        {issue ? (
          <span role="alert" className="ly-mc-warning">
            {issue}
          </span>
        ) : result ? (
          <Results report={result} />
        ) : busy || !plan ? (
          <div role="status" className="row">
            <Spinner />
            {busy ? '正在核对本机用例…' : '正在准备当前入口和本地依赖…'}
          </div>
        ) : (
          <>
            <Examples spec={prior.spec} />
            <p>{boundText} 单批最多 8 秒。请核对是否使用未保存的草稿。</p>
            <Files bundle={plan.bundle!} />
          </>
        )}
      </div>
    </Modal>,
    document.body,
  )
}
