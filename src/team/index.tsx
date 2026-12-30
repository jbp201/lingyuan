import { useEffect, useState, useSyncExternalStore } from 'react'
import { Check, Copy, Download, History, Plus, Search, Trash2, UsersRound, X } from 'lucide-react'
import { when } from '../core/app'
import type { Attachment } from '../core/types'
import { Confirm, IconButton, Modal, Spinner } from '../ui/primitives'
import type { TeamCard, TeamProps, TeamRecord } from './contracts'
import { Compare } from './Compare'
import { Share } from './Delivery'
import { SourceView } from './inputs'
import { propose, type Intent, type Proposal } from './plans'
import { presets } from './presets'
import { caption } from './records'
import { Configure, ConfirmRequests, type Action } from './Review'
import { team, type Desk } from './session'
import { Setup } from './Setup'
import { useTeamStatus } from './status'
import './team.css'

export type { TeamProps, TeamRequest, TeamMode, TeamPreset } from './contracts'
export { useTeamStatus } from './status'

function HistoryDrawer({
  desk,
  close,
  cards,
  current,
}: {
  desk: Desk
  close: () => void
  cards: TeamCard[]
  current: string
}) {
  const [filter, edit] = useState('')
  const [removing, remove] = useState<TeamCard>()
  const matches = cards.filter((row) => row.title.toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <Modal
      title="协作记录"
      hint="只显示当前账号在本机保存的问题和回复。重新打开不会发起新请求。"
      close={close}
      extra="lyt-modal"
    >
      <div className="search-box">
        <Search size={15} />
        <input
          type="search"
          value={filter}
          onChange={(event) => edit(event.target.value)}
          placeholder="查找问题"
        />
      </div>
      <div className="lyt-history">
        {matches.map((row) => (
          <div key={row.id} data-active={row.id === current}>
            <button
              onClick={() => {
                if (row.id !== current) void desk.open(row.id).catch(desk.warn)
                close()
              }}
            >
              <span>
                {row.running ? (
                  <Spinner />
                ) : row.id === current ? (
                  <Check size={16} />
                ) : (
                  <History size={15} />
                )}
              </span>
              <div>
                <strong>{row.title}</strong>
                <small>
                  {row.forAnswer
                    ? '交叉复核'
                    : row.mode === 'models'
                      ? '模型对比'
                      : presets[row.preset].title}{' '}
                  ·{' '}
                  {row.running
                    ? row.running + ' 路进行中'
                    : row.hasDelivery
                      ? '有文稿'
                      : row.answers
                        ? row.answers + ' 份回复'
                        : '草稿'}{' '}
                  · {when(row.updated)}
                </small>
              </div>
            </button>
            <IconButton
              label={'删除 ' + row.title}
              icon={Trash2}
              size={15}
              disabled={row.running > 0}
              onClick={() => remove(row)}
            />
          </div>
        ))}
        {!matches.length && <p className="footnote">暂时没有匹配的记录。</p>}
      </div>
      {removing && (
        <Confirm
          danger
          title="删除本机协作记录"
          action="删除"
          close={() => remove(undefined)}
          confirm={async () => {
            await desk.remove(removing.id)
            if (current === removing.id) close()
          }}
        >
          将移除《{removing.title}》的本机材料、全部回答、摘录和编辑稿。删除后无法撤销。
        </Confirm>
      )}
    </Modal>
  )
}
type Workspace = Pick<TeamProps, 'ask' | 'openOffice' | 'saveFile'> & {
  doc: TeamRecord
  desk: Desk
  cards: TeamCard[]
}

function Room({ doc, desk, cards, ...actions }: Workspace) {
  const [view, source] = useState<Attachment>()
  const [history, list] = useState(false)
  const [sharing, share] = useState(false)
  const [pending, stage] = useState<Action>()
  const [review, confirm] = useState<Proposal>()
  const locked = !!doc.calls.length
  const status = useTeamStatus()
  const previous =
    status.running && status.sessionId && status.sessionId !== doc.id ? status.sessionId : undefined
  const shared = { doc, desk, ...actions }
  function prepare(intent: Intent) {
    desk.warn()
    confirm(propose(doc, intent))
  }
  function launch() {
    if (!review) return
    desk.launch(review)
    confirm(undefined)
    stage(undefined)
  }
  return (
    <>
      <header className="lyt-head">
        <span className="lyt-symbol">
          <UsersRound size={19} />
        </span>
        <h2>协作团队</h2>
        {locked && <small>{caption(doc)}</small>}
        <div>
          {previous && (
            <button
              className="lyt-pulse"
              title="返回运行中的问题"
              onClick={() => void desk.open(previous).catch(desk.warn)}
            >
              <Spinner />
              {status.running} 路
            </button>
          )}
          <button onClick={() => list(true)} title="协作记录" aria-label="协作记录">
            <History size={16} />
            <span>记录</span>
          </button>
          {locked && (
            <>
              <button onClick={() => share(true)} title="导出对照" aria-label="导出对照">
                <Download size={16} />
                <span>导出对照</span>
              </button>
              <button
                onClick={() => desk.create(true)}
                title="以当前问题和配置另建草稿"
                aria-label="复制问题"
              >
                <Copy size={16} />
                <span>复制问题</span>
              </button>
            </>
          )}
          <button className="lyt-new" onClick={() => desk.create()} title="新建协作" aria-label="新建协作">
            <Plus size={16} />
            <span>新建</span>
          </button>
        </div>
      </header>
      {locked ? (
        <Compare {...shared} act={stage} view={source} />
      ) : (
        <Setup
          desk={desk}
          doc={doc}
          view={source}
          review={() => {
            try {
              prepare({ type: 'initial' })
            } catch (reason) {
              desk.warn(reason)
            }
          }}
        />
      )}
      {view && <SourceView file={view} close={() => source(undefined)} />}
      {history && <HistoryDrawer current={doc.id} cards={cards} desk={desk} close={() => list(false)} />}
      {sharing && <Share {...shared} close={() => share(false)} />}
      {pending && <Configure action={pending} doc={doc} review={prepare} close={() => stage(undefined)} />}
      {review && (
        <ConfirmRequests
          proposal={review}
          close={() => confirm(undefined)}
          launch={launch}
          back={pending ? () => confirm(undefined) : undefined}
        />
      )}
    </>
  )
}

function TeamPanel({ scope, request, onConsumed, ...actions }: TeamProps) {
  const [desk] = useState(() => team(scope))
  const snapshot = useSyncExternalStore(desk.listen, desk.get)
  const { current, ready, busy, warning, cards } = snapshot
  useEffect(() => {
    let mounted = true
    void desk
      .start(request)
      .then(() => {
        if (mounted && request) onConsumed?.()
      })
      .catch(desk.warn)
    return () => {
      mounted = false
    }
  }, [request?.id, desk])
  return (
    <div className="lyt-root" data-team-panel="">
      {warning && (
        <p className="lyt-warning" role="alert">
          <span>{warning}</span>
          <IconButton label="关闭提示" icon={X} size={15} onClick={() => desk.warn()} />
        </p>
      )}
      {current && <Room key={current.id} doc={current} desk={desk} cards={cards} {...actions} />}
      {(!ready || busy) && (
        <div className="lyt-loading" role="status">
          <Spinner />
          正在读取本机记录…
        </div>
      )}
    </div>
  )
}

export default function Team(props: TeamProps) {
  return <TeamPanel key={props.scope} {...props} />
}
