import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowUpRight, ChartColumn, Trash2 } from 'lucide-react'
import { safeError } from '../../core/app'
import { Confirm, IconButton, Modal, Spinner } from '../../ui/primitives'
import { analysisRun, removeAnalysis, type AnalysisRun } from './archive'
import type { AnalysisResultProps } from './contracts'
import './agent.css'

const Content = lazy(() => import('./Content'))

export function AnalysisResult(props: AnalysisResultProps) {
  const [open, show] = useState(false)
  const [removed, mark] = useState(false)
  return (
    <>
      <button
        className="artifact-link lya-open"
        data-analysis-result=""
        disabled={removed}
        onClick={() => show(true)}
      >
        <ChartColumn size={20} />
        <span className="row-data">
          <strong>{removed ? '本机分析项目已移除' : '分析图表与结果'}</strong>
          {!removed && <small>查看本机结果、可编辑表和复跑项目</small>}
        </span>
        <ArrowUpRight size={15} />
      </button>
      {open && <ResultDialog {...props} close={() => show(false)} removed={() => mark(true)} />}
    </>
  )
}

export function ResultDialog({
  scope,
  reference,
  close,
  removed,
  navigate,
}: AnalysisResultProps & { close: () => void; removed: () => void; navigate?: () => void }) {
  const [item, set] = useState<AnalysisRun>()
  const [error, issue] = useState('')
  const [deleting, confirm] = useState(false)
  useEffect(() => {
    let live = true
    void analysisRun(scope, reference)
      .then((value) => {
        if (live) set(value)
      })
      .catch((e) => {
        if (live) issue(safeError(e))
      })
    return () => {
      live = false
    }
  }, [scope, reference])
  return (
    <Modal
      title={item?.title || '本机分析结果'}
      close={close}
      wide
      extra="lya-modal"
      hint={
        item
          ? new Date(item.at).toLocaleString('zh-CN', { hour12: false }) +
            ' · ' +
            (item.shared ? '已允许回传汇总' : '结果仅保存在本机')
          : undefined
      }
    >
      {error ? (
        <p role="alert" className="alert-panel">
          {error}
        </p>
      ) : item ? (
        <Suspense fallback={<Spinner />}>
          <Content item={item} owner={scope} navigate={navigate ?? close} />
          <div className="lya-record-footer">
            <span>原始数据和逐行诊断可能含隐私。请核对后再导出。</span>
            <IconButton label="移除本机分析项目" icon={Trash2} size={15} onClick={() => confirm(true)} />
          </div>
        </Suspense>
      ) : (
        <div className="lya-busy">
          <Spinner />
          正在打开本机结果
        </div>
      )}
      {deleting && (
        <Confirm
          title="移除本机分析项目？"
          danger
          action="移除"
          close={() => confirm(false)}
          confirm={async () => {
            await removeAnalysis(scope, reference)
            removed()
            close()
          }}
        >
          将移除此项目的输入副本、脚本和结果。不会删除原始文件、对话附件、已回传的汇总或另存的工作室副本。
        </Confirm>
      )}
    </Modal>
  )
}
