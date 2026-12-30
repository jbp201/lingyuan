import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { ShieldCheck } from 'lucide-react'
import type { Approval } from '../../../core/types'
import { Spinner } from '../../../ui/primitives'
import { pythonProjectRun } from './names'
import { currentGate, approveSnapshot, approveExcerpt } from './tool'
import { Output, statusOf } from './Output'
import './agent.css'

const ProjectDialog = lazy(() => import('../ProjectDialog'))

export default function PythonApproval({
  request,
  thread,
  resolve,
}: {
  request: Approval
  thread: string
  resolve: (allow: boolean) => void
}) {
  const [opened, view] = useState(false)
  const gate = currentGate(request, thread)
  const close = () => view(false)
  const finish = (allow: boolean) => {
    close()
    resolve(allow)
  }
  if (!gate)
    return (
      <section className="approval lyc-python-card">
        <strong>本机项目或申请已变化</strong>
        <p>无法沿用此前的清单或输出。请在当前项目重新发起。</p>
        <button type="button" className="btn" onClick={() => finish(false)}>
          结束申请
        </button>
      </section>
    )
  const initial = gate.name === pythonProjectRun
  return (
    <>
      <section className="approval lyc-python-card">
        <div className="row">
          <ShieldCheck size={17} />
          <strong>{initial ? '核对本机 Python 项目' : '本机 Python 项目' + statusOf(gate.row)}</strong>
        </div>
        <small>
          {gate.workspace.project?.kind === 'sandbox' ? '内置沙盒' : '本机文件夹'} ·{' '}
          {gate.workspace.project?.name}
        </small>
        {initial ? (
          <>
            <bdi>{gate.entry}</bdi>
            <p>先选择模块和可选数据，再核对文件快照。只在本机运行，输出另行确认。</p>
            <small>
              此处只确认本次运行。助手已有的项目读取授权仍有效，敏感资料建议在独立沙盒手动运行。
            </small>
            {!!(gate.args.length || gate.stdin) && (
              <small>
                模型建议了 {gate.args.length} 个参数和 {gate.stdin.length}{' '}
                个字符的标准输入，可在「输入」中修改。
              </small>
            )}
          </>
        ) : (
          <p>可以只告诉模型运行状态。控制台文字默认不回传，可核对后另选片段。</p>
        )}
        <div className="row end">
          <button type="button" className="btn" onClick={() => finish(false)}>
            {initial ? '拒绝运行' : '仅回传状态'}
          </button>
          <button type="button" className="btn primary" onClick={() => view(true)}>
            {initial ? '选择文件并核对' : '查看本机输出'}
          </button>
        </div>
      </section>
      {opened &&
        (initial ? (
          createPortal(
            <Suspense fallback={<Spinner />}>
              <ProjectDialog
                entry={gate.entry}
                workspace={gate.workspace}
                proposal={gate}
                close={close}
                run={(plan) => {
                  approveSnapshot(gate, plan)
                  finish(true)
                }}
              />
            </Suspense>,
            document.body,
          )
        ) : (
          <Output
            row={gate.row}
            close={close}
            reply={{
              keep: () => finish(false),
              send: (text) => {
                approveExcerpt(gate, text)
                finish(true)
              },
            }}
          />
        ))}
    </>
  )
}
