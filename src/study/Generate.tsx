import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Send, Square } from 'lucide-react'
import { data, useData, safeError, scope, show } from '../core/app'
import { bindingProblem, getBinding, engine, useAccount } from '../core/models'
import { routeOption } from '../plans/actors'
import { Field, Modal, Spinner, errorCaption } from '../ui/primitives'
import type { StudyClip } from './types'
import type { Batch } from './Review'
import { instructions, modelInput, generated } from './make'

type Props = { clips: StudyClip[]; back: () => void; done: (value: Batch) => void }
export default function Generate({ clips, back, done }: Props) {
  const [owner] = useState(scope)
  const all = useData((s) => s.bindings)
  const [route, pick] = useState(() => data().activeBinding || all[0]?.id || '')
  const account = useAccount((s) => s.snapshot)
  const binding = all.find((item) => item.id === route)
  const problem = binding ? bindingProblem(binding, account) : '请先配置能用的模型方案。'
  const control = useRef<AbortController | undefined>(undefined)
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const [max, change] = useState(5)
  useEffect(() => {
    const stop = () => control.current?.abort()
    window.addEventListener('lingyuan:scope-leave', stop)
    return () => {
      stop()
      window.removeEventListener('lingyuan:scope-leave', stop)
    }
  }, [])
  const go = async () => {
    if (!binding || busy || problem || scope() !== owner) return
    const ctrl = new AbortController()
    control.current = ctrl
    wait(true)
    fail('')
    try {
      if (JSON.stringify(getBinding(binding.id)?.route) !== JSON.stringify(binding.route))
        throw Error('模型或分组已变动，请重新选择。')
      const content = modelInput(clips, max)
      const result = await engine.run(
        {
          route: binding.route,
          mode: 'chat',
          web: 'off',
          thinking: data().thinking,
          instructions,
          messages: [{ role: 'user', content }],
          maxRounds: 1,
          maxToolCalls: 0,
        },
        { signal: ctrl.signal, tools: [] },
      )
      ctrl.signal.throwIfAborted()
      if (scope() !== owner) return
      if (result.status !== 'completed') throw Error(result.error || '本次生成没有完成。')
      const usage = result.rounds.some((t) => t.usage)
        ? result.usage.total.toLocaleString() + ' tokens'
        : '未提供用量'
      done({
        ...generated(result.text, clips, max),
        receipt: routeOption(binding, account) + ' · ' + usage,
      })
    } catch (error) {
      fail(ctrl.signal.aborted ? '已停止。服务端处理过的请求仍可能计费。' : safeError(error))
    } finally {
      control.current = undefined
      wait(false)
    }
  }
  const exit = () => (busy ? control.current?.abort() : back())
  return (
    <Modal
      title="核对制卡请求"
      close={exit}
      extra="ly-learn-modal"
      wide
      hint="将下列编号和文字交给模型提问。请先检查正文里的敏感信息。题目上限和制卡要求会一并发送，不附文件、标题、已有卡片或过往对话。"
      foot={
        <>
          <button className="btn" onClick={exit}>
            {busy ? <Square size={14} /> : <ArrowLeft size={15} />}
            {busy ? '停止' : '返回选段'}
          </button>
          {!binding || problem ? (
            <button
              className="btn primary"
              onClick={() => {
                back()
                show({ activeDialog: account?.profile || all.length ? 'route' : 'login' })
              }}
            >
              选择模型
            </button>
          ) : (
            <button className="btn primary" disabled={busy} onClick={() => void go()}>
              {busy ? <Spinner /> : <Send size={15} />}发送选段制卡
            </button>
          )}
        </>
      }
    >
      <div className="form-stack">
        <div className="lys-ai-head">
          <Field label="本次模型方案">
            <select
              aria-label="制卡模型"
              value={binding?.id || ''}
              disabled={busy}
              onChange={(e) => pick(e.target.value)}
            >
              {!binding && <option value="">请选择</option>}
              {all.map((item) => (
                <option key={item.id} value={item.id}>
                  {routeOption(item, account)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="最多出题">
            <select
              aria-label="题目上限"
              value={max}
              disabled={busy}
              onChange={(e) => change(+e.target.value)}
            >
              {[1, 3, 5, 8, 10].map((n) => (
                <option value={n} key={n}>
                  {n} 张
                </option>
              ))}
            </select>
          </Field>
        </div>
        {problem && <p className="footnote">{problem}</p>}
        <b>
          本次发送 · {clips.length} 段 · {clips.reduce((t, c) => t + c.text.length, 0).toLocaleString()}{' '}
          字符
        </b>
        <section aria-label="即将提交的文字" className="lys-request">
          {clips.map((item, i) => (
            <div key={i}>
              <span>{i + 1}</span>
              <p>{item.text}</p>
            </div>
          ))}
        </section>
        <p className="footnote">
          本次请求按模型方案计费，不调用工具。模型只根据这些文字出题，没有可靠答案的片段可能被跳过。生成后需手动核对并添加。
        </p>
        {errorCaption(issue)}
      </div>
    </Modal>
  )
}
