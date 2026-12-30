import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Trash2 } from 'lucide-react'
import { safeError, scope, useData, useStoreStatus, useUI } from '../core/app'
import { useAccount } from '../core/models'
import type { ChatEntry, Thread } from '../core/types'
import { Confirm, IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import type { TeamCard, TeamRecord } from '../team/contracts'
import type { Proposal } from '../team/plans'
import { ConfirmRequests } from '../team/Review'
import { team } from '../team/session'
import { canReviewAnswer, capture, initialText, partsOf, sameTarget } from './source'
import { defaultReviewer, launchReview, prepareReview, type Reviewer } from './actions'
import { Setup } from './Setup'
import { Results } from './Results'
import '../team/team.css'
import './review.css'

export { canReviewAnswer } from './source'
export type AnswerReviewProps = { thread: Thread; entry: ChatEntry; close: () => void }

function History({
  cards,
  close,
  choose,
  remove,
}: {
  cards: TeamCard[]
  close: () => void
  choose: (id: string) => void
  remove: (id: string) => Promise<void>
}) {
  const [deleting, ask] = useState<TeamCard>()
  return (
    <Modal
      title="交叉复核记录"
      close={close}
      extra="lyar"
      hint="仅列这条本机回答的复核记录。重新查看不调用模型。删除原对话不会删除独立协作记录，可在「协作团队 → 记录」管理。"
    >
      <div className="lyar-history">
        {cards.map((card) => (
          <div key={card.id}>
            <button type="button" className="lyar-open" onClick={() => choose(card.id)}>
              <span>
                <b>{card.title}</b>
                <small>
                  {new Date(card.updated).toLocaleString('zh-CN', { hour12: false })} ·{' '}
                  {card.running
                    ? card.running + ' 路进行中'
                    : card.answers
                      ? card.answers + ' 份完整回复'
                      : '未完成'}
                </small>
              </span>
              <ArrowRight size={14} />
            </button>
            <IconButton
              icon={Trash2}
              label={'删除复核记录 ' + card.title}
              onClick={() => ask(card)}
              disabled={card.running > 0}
            />
          </div>
        ))}
      </div>
      {deleting && (
        <Confirm
          title="删除本机复核记录？"
          action="删除记录"
          danger
          close={() => ask(undefined)}
          confirm={() => remove(deleting.id)}
        >
          将删除这次摘录、全部意见和这份记录里的后续协作内容。原问答、已追加的草稿和用量回执保留。此操作无法恢复。
        </Confirm>
      )}
    </Modal>
  )
}

function Session({ thread, entry, owner, close }: AnswerReviewProps & { owner: string }) {
  const [source] = useState(() => capture(thread, entry.id))
  const [desk] = useState(() => team(owner))
  const [ready, loaded] = useState(false)
  const [bootError, loadError] = useState('')
  const [pass, refresh] = useState(0)
  const [id, select] = useState<string>()
  const [values, adjust] = useState(() => initialText(source))
  const [people, choose] = useState<Reviewer[]>(() => [defaultReviewer(source)])
  const [confirmation, confirm] = useState<Proposal>()
  const [problem, report] = useState('')
  const [history, list] = useState(false)
  const [doc, setDoc] = useState<TeamRecord>()
  const auth = useAccount((s) => !!s.authBusy || !!s.signingOut)
  const session = useSyncExternalStore(desk.listen, desk.get)
  const mine = useRef<string[]>([])
  const used = useRef<string | undefined>(undefined)
  const own = (row: TeamCard) => sameTarget(row.forAnswer, source.target)
  const cards = session.cards.filter(own)
  const card = cards.find((c) => c.id === id)
  useEffect(() => {
    let live = true
    loadError('')
    void desk
      .listReviews()
      .then(() => {
        if (!live) return
        if (!ready) select(desk.get().cards.find(own)?.id)
        loaded(true)
      })
      .catch((e) => {
        if (live) loadError(safeError(e))
      })
    return () => {
      live = false
    }
  }, [desk, pass])
  useEffect(() => {
    let live = true
    if (card)
      void desk
        .review(card.id)
        .then((record) => {
          if (!live) return
          if (!sameTarget(record.answerReview?.target, source.target))
            throw Error('这份记录已不属于原回答。')
          setDoc(record)
        })
        .catch((e) => {
          if (live) report(safeError(e))
        })
    return () => {
      live = false
    }
  }, [card, desk, pass, source])
  useLayoutEffect(
    () => () => {
      // Do not stop a normal team request, the primary answer or a later
      // follow-up that is open in the team desk.
      for (const attempt of mine.current) desk.stop(attempt)
      mine.current = []
    },
    [desk],
  )
  function prepare() {
    try {
      report('')
      confirm(prepareReview(owner, source, values, people))
    } catch (e) {
      report(safeError(e))
    }
  }
  function submit() {
    const proposal = confirmation
    if (!proposal || used.current === proposal.doc.id) return
    launchReview(owner, desk, source, proposal, values, people)
    used.current = proposal.doc.id
    mine.current = proposal.items.map((p) => p.attempt.id)
    select(proposal.doc.id)
    confirm(undefined)
  }
  function open(key: string) {
    select(key)
    report('')
    list(false)
  }
  function again() {
    // Re-use only the submitted text; never undo the user's previous redactions.
    const parts = doc && partsOf(doc)
    if (parts?.length) {
      const question = parts
        .filter((p) => p.side === 'Q')
        .map((p) => p.text)
        .join('\n')
      const answer = parts
        .filter((p) => p.side === 'A')
        .map((p) => p.text)
        .join('\n')
      adjust({ question, answer, includeQuestion: !!question })
    }
    choose([defaultReviewer(source)])
    report('')
    select(undefined)
    setDoc(undefined)
  }
  async function remove(key: string) {
    if (!desk.get().cards.some((c) => c.id === key && own(c))) throw Error('记录已变化，请重新打开。')
    await desk.remove(key)
    if (owner !== scope()) return
    const next = desk.get().cards.filter(own)
    if (!next.length) list(false)
    if (id === key) {
      select(next[0]?.id)
      setDoc(undefined)
    }
  }
  const current = id && card && doc?.id === card.id ? doc : undefined
  const dismiss = () => confirm(undefined)
  return (
    <>
      {!ready || (id && !current) ? (
        <Modal title="交叉复核" close={close} extra="lyar">
          <div className="lyar-stack">
            {bootError || problem || (ready && !card) ? (
              <>
                {errorCaption(bootError || problem || '这份复核记录已移除。')}
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    report('')
                    if (ready && !card) select(undefined)
                    else refresh(pass + 1)
                  }}
                >
                  重新查看
                </button>
              </>
            ) : (
              <p className="lyar-context">
                <Spinner /> 正在读取本机复核记录…
              </p>
            )}
          </div>
        </Modal>
      ) : current ? (
        <Results
          key={current.id}
          owner={owner}
          subject={source}
          doc={current}
          desk={desk}
          again={again}
          close={close}
          history={() => list(true)}
        />
      ) : (
        <Setup
          source={source}
          values={values}
          people={people}
          close={close}
          next={prepare}
          change={(next) => {
            adjust(next)
            report('')
          }}
          choose={(next) => {
            choose(next)
            report('')
          }}
          disabled={auth || session.busy}
          problem={problem}
          history={cards.length ? () => list(true) : undefined}
        />
      )}
      {confirmation && (
        <ConfirmRequests proposal={confirmation} back={dismiss} close={dismiss} launch={submit} />
      )}
      {history && <History cards={cards} close={() => list(false)} choose={open} remove={remove} />}
    </>
  )
}

export default function AnswerReview({ thread, entry, close }: AnswerReviewProps) {
  const [owner] = useState(() => scope())
  const here = useUI((s) => s.page === 'thread' && s.thread === thread.id)
  const ready = useStoreStatus((s) => s.ready && s.scope === owner)
  const live = useData((s) => s.threads.find((t) => t.id === thread.id))
  const current = ready && here && live && !thread.origin && canReviewAnswer(live, entry)
  return createPortal(
    current ? (
      <Session key={thread.id + '/' + entry.id} thread={live} entry={entry} owner={owner} close={close} />
    ) : (
      <Modal title="交叉复核" close={close} small>
        <p>本机原问答已变化，请重新选择一条已完成的回答。</p>
      </Modal>
    ),
    document.body,
  )
}
