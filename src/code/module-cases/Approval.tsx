import { useState } from 'react'
import { ListChecks } from 'lucide-react'
import type { Approval } from '../../core/types'
import { waitingCase, confirmCase } from './tool'
import { boundText } from './cases'
import { Examples, Files } from './Review'

type Props = { request: Approval; thread: string; resolve: (allow: boolean, note?: string) => void }

export default function ModuleApproval({ request, thread, resolve }: Props) {
  const [note, feedback] = useState('')
  const gate = waitingCase(request, thread)
  const { checks, bundle } = gate?.action ?? {}
  if (!gate || !bundle || !checks)
    return (
      <section className="approval">
        <p>本机用例快照已失效，请重新核对项目。</p>
        <button className="btn" onClick={() => resolve(false)}>
          结束本次申请
        </button>
      </section>
    )
  const spec = checks.spec
  return (
    <section className="approval ly-mc-approval">
      <div className="row">
        <ListChecks size={17} />
        <strong>确认运行本机模块用例</strong>
      </div>
      <div className="ly-mc-review">
        <strong>
          <bdi>{bundle.entry}</bdi> · <bdi>{spec.exportName}</bdi>
        </strong>
        <p>
          只向模型返回每例是否通过或异常类别。不回传实际返回值、错误原文和控制台输出。已有的项目文件访问权限不变。
        </p>
        <Examples spec={spec} />
        <p>{boundText} 单批最多 8 秒。超时将停止后续用例。</p>
        <Files bundle={bundle} />
      </div>
      <input
        className="input"
        aria-label="附加反馈（可选）"
        placeholder="附加反馈（可选）"
        value={note}
        maxLength={500}
        onChange={(e) => feedback(e.target.value)}
      />
      <div className="row wrap end">
        <button type="button" className="btn" onClick={() => resolve(false, note)}>
          拒绝
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={(e) => {
            if (!e.nativeEvent.isTrusted || document.visibilityState !== 'visible') return
            resolve(confirmCase(gate), note)
          }}
        >
          批准运行 {spec.cases.length} 例
        </button>
      </div>
    </section>
  )
}
