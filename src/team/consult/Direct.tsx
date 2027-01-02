import { useEffect, useRef, useState } from 'react'
import { safeError, scope } from '../../core/app'
import { Modal, Spinner } from '../../ui/primitives'
import { team } from '../session'
import type { Proposal } from '../plans'
import type { TeamPreset } from '../contracts'
import { createReview } from './ticket'
import { runBatch, type DirectConsult } from './batch'
import { Prepare } from './Panel'
import { teamCommand } from './contract'

function defaultTeam(text: string, code: boolean, skill?: string): TeamPreset {
  if (/翻译|双语|对译|校译|译文/.test(text) || skill === 'translate') return 'bilingual'
  if (/交互|视觉|设计稿|配色|易用|用户体验|UI|图标/i.test(text) || skill === 'ui') return 'design'
  if (/论文|文献|样本|实验|科研|选题|研究|证据|因果/.test(text) || skill === 'research-team')
    return 'research'
  if (code || /代码|接口|实现|开发|编程|仓库/.test(text) || skill === 'full-stack') return 'delivery'
  return 'office'
}

type DirectProps = {
  binding: string
  text: string
  thread?: string
  target?: string
  skill?: string
  code?: boolean
  start: (batch: DirectConsult) => Promise<void>
  close: () => void
}
export default function Direct({ binding, text, thread, target, skill, code, start, close }: DirectProps) {
  const [base] = useState(() => {
    const question = text.trim().replace(teamCommand, '').trim()
    return {
      owner: scope(),
      thread,
      target,
      text,
      binding,
      setup: createReview(defaultTeam(question, !!code, skill), binding, question),
    }
  })
  const [draft, edit] = useState(base.setup.draft)
  const [pending, wait] = useState(true)
  const [reason, explain] = useState('')
  const locked = useRef(false)
  const current =
    base.owner === scope() &&
    base.thread === thread &&
    base.target === target &&
    base.text === text &&
    base.binding === binding
  useEffect(() => {
    if (base.owner !== scope()) return
    let live = true
    void team(base.owner)
      .listReviews()
      .then(() => {
        if (live) wait(false)
      })
      .catch((e) => {
        if (live) explain(safeError(e))
      })
    return () => {
      live = false
    }
  }, [base])
  const confirm = async (preview: Proposal) => {
    if (locked.current || !current || base.owner !== scope())
      throw Error('原对话或模型已变化，请重新打开。')
    const plan = base.setup.validate(preview, draft)
    const desk = team(base.owner)
    desk.checkConsult(plan)
    locked.current = true
    try {
      await start({
        owner: base.owner,
        question: plan.doc.prompt,
        run: (threadId, run, signal, link) => runBatch(desk, plan, threadId, run, signal, link),
      })
      close()
    } catch (e) {
      locked.current = false
      throw e
    }
  }
  return (
    <Modal title="团队分工" close={close} extra="ly-direct-team">
      {!current ? (
        <p className="footnote" role="alert">
          原对话、草稿或模型已变化，请重新打开。
        </p>
      ) : reason ? (
        <p role="alert">{reason}</p>
      ) : pending ? (
        <Spinner />
      ) : (
        <Prepare
          direct
          ticket={base.setup}
          draft={draft}
          update={(patch) => edit((old) => ({ ...old, ...patch }))}
          approve={confirm}
          cancel={close}
        />
      )}
    </Modal>
  )
}
