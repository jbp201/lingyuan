import { effortNames } from '../engine/effort'
import { useState } from 'react'
import { AlertCircle, ArrowRight, ChevronDown, Send } from 'lucide-react'
import { account, getBinding } from '../core/models'
import { safeError } from '../core/app'
import { Modal } from '../ui/primitives'
import type { Attempt, TeamRecord } from './contracts'
import type { Intent, Proposal } from './plans'
import { Badge, BindingPicker } from './inputs'
import { letters } from './presets'
import { completed, forSeat, label, latest, markNames, version } from './records'
import TaskField from './consult/TaskField'

type Close = { close: () => void }
type Make = { doc: TeamRecord; review: (intent: Intent) => void }
export type Action =
  { type: 'retry'; source: Attempt } | { type: 'merge' } | { type: 'follow'; member?: string }

export function ConfirmRequests({
  proposal,
  close,
  launch,
  back,
}: Close & { proposal: Proposal; launch: () => void; back?: () => void }) {
  const { doc, items } = proposal
  const [error, warn] = useState('')
  const retry = proposal.intent.type === 'retry'
  const assignedRetry = retry && items[0].attempt.consult
  const synthesis = items[0].attempt.action === 'merge'
  const shared = items[0].attempt.includeMaterials
  const files = shared ? doc.attachments : []
  const images = files.filter((row) => row.image).length
  const chars = files.reduce((sum, item) => sum + (item.text?.length ?? 0), 0)
  const duplicateNames =
    (doc.mode === 'models' || !!doc.answerReview) &&
    new Set(items.map((row) => row.attempt.model)).size < items.length
  const cross = !!doc.answerReview && proposal.intent.type === 'initial'
  return (
    <Modal
      title={cross ? '确认交叉复核' : synthesis ? '核对合稿请求' : retry ? '核对重试请求' : '核对请求'}
      hint={'确认后发起 ' + items.length + ' 次模型请求。每路只调用一次，不访问本机项目或执行工具。'}
      close={close}
      extra={cross ? 'lyt-modal lyar-confirm' : 'lyt-modal'}
      foot={
        <>
          <button className="btn" onClick={back ?? close}>
            {back ? '返回调整' : '取消'}
          </button>
          <button
            className="btn primary"
            data-team-launch=""
            onClick={() => {
              try {
                launch()
              } catch (reason) {
                warn(safeError(reason))
              }
            }}
          >
            <Send size={15} />
            确认调用 {items.length} 次
          </button>
        </>
      }
    >
      <div className="lyt-billing">
        {cross &&
          items.map(({ attempt }, i) => (
            <div key={attempt.id}>
              <span>评审 {letters[i]}</span>
              <strong>
                {getBinding(attempt.binding)?.name || '原方案已移除'} · {attempt.channel} · {attempt.model}
              </strong>
            </div>
          ))}
        <div>
          <span>本轮输入</span>
          <strong>
            {(assignedRetry ? items[0].preview.messages[0].content : doc.prompt).length.toLocaleString()}
            {cross ? ' 个字符摘录' : assignedRetry ? ' 字符正文' : ' 字问题'}
            {files.length ? ' + ' + files.length + ' 份材料' : ''}
          </strong>
        </div>
        {!!files.length && (
          <div>
            <span>共同材料</span>
            <strong>
              {chars.toLocaleString()} 字{images ? '，' + images + ' 张图片' : ''}
            </strong>
          </div>
        )}
        {synthesis && (
          <div>
            <span>综合依据</span>
            <strong>
              {items[0].attempt.inputs?.length ?? 0} 份回答 · {items[0].attempt.notes?.length ?? 0} 条摘录
            </strong>
          </div>
        )}
        <div>
          <span>输出上限</span>
          <strong>每路 {doc.maxTokens.toLocaleString()} Token</strong>
        </div>
      </div>
      {cross && (
        <>
          <p className="footnote">
            每名评审仅收到下方文字和相应的基础、角色提示。不会附带附件、其他对话或项目权限，不自动联网查证。确认后将摘录和意见独立保存在本机「协作团队
            → 记录」，可单独删除。
          </p>
          <div className="lyt-payload">
            <strong>共同发送的文字</strong>
            <pre>{items[0].preview.messages[0].content}</pre>
          </div>
        </>
      )}
      {files.length > 0 && <p className="lyt-file-list">{files.map((file) => file.name).join('、')}</p>}
      {assignedRetry && (
        <div className="lyt-payload">
          <strong>共同问题</strong>
          <pre>{doc.prompt}</pre>
          <strong>本次分工 · {items[0].attempt.role}</strong>
          <p className="lyt-follow-up">{items[0].attempt.instruction || '仅回答共同问题'}</p>
        </div>
      )}
      {duplicateNames && (
        <p className="lyt-caution">
          <AlertCircle size={15} />
          部分方案使用相同模型名称。各通道会独立调用和计费。
        </p>
      )}
      {items.map(({ attempt, preview, billing, request }) => {
        const index = doc.members.findIndex((row) => row.id === attempt.member)
        const amount = preview.messages.reduce((n, item) => n + item.content.length, preview.system.length)
        const route = request.route
        const token =
          route.kind === 'station'
            ? account().snapshot?.tokens.find((item) => item.id === route.tokenId)
            : undefined
        return (
          <details className="lyt-review-lane" key={attempt.id}>
            <summary>
              <Badge index={index} />
              <div>
                <strong>
                  {attempt.role}
                  {doc.mode !== 'models' || synthesis ? ' · ' + attempt.model : ''}
                </strong>
                <span>
                  {attempt.channel} · {request.route.protocol} · {effortNames[request.thinking ?? 'auto']}
                  {attempt.previous ? ' · 含该成员上一版' : ''}
                </span>
                <span>
                  方案 · {getBinding(attempt.binding)?.name ?? '已移除'}
                  {token ? ' / 令牌 ' + token.name : ''}
                </span>
                <span>{billing}</span>
                <small>{amount.toLocaleString()} 字输入 · 展开发送预览</small>
              </div>
              <ChevronDown size={16} />
            </summary>
            <div className="lyt-payload">
              <strong>系统指令</strong>
              <pre>{preview.system}</pre>
              {preview.messages.map((message, i) => (
                <div key={i}>
                  <strong>{message.role === 'assistant' ? '上一版回答' : '用户输入'}</strong>
                  <pre>{message.content}</pre>
                  {message.images?.map((url, index) => (
                    <img key={index} src={url} alt={'图片 ' + (index + 1)} />
                  ))}
                </div>
              ))}
            </div>
          </details>
        )
      })}
      {items.some((item) => item.attempt.warning) && (
        <p className="lyt-caution">
          <AlertCircle size={15} />
          输入过长，已按上下文长度截取。请展开核对实际发送的内容。
        </p>
      )}
      <p className="footnote">
        字符数不等于 Token 数。各路按实际输入、输出和服务商规则分别计费。中途停止或断线仍可能产生费用。
      </p>
      {retry && (
        <p className="lyt-caution">
          <AlertCircle size={15} />
          重试会产生新请求，上一版将保留。重试前可先核对用量。
        </p>
      )}
      {error && (
        <p
          className="alert-panel"
          role="alert"
          ref={
            cross
              ? (node) => {
                  node?.scrollIntoView({ block: 'nearest' })
                }
              : undefined
          }
        >
          {error}
        </p>
      )}
    </Modal>
  )
}

export function Configure({ doc, action, review, close }: Close & Make & { action: Action }) {
  const retry = action.type === 'retry' ? action.source : undefined
  const merge = action.type === 'merge'
  const initial = doc.members.flatMap((member) => {
    const answer = completed(doc, member.id)
    return answer ? [answer.id] : []
  })
  const [selected, pick] = useState(() =>
    merge
      ? initial
      : doc.members
          .filter(
            (member) =>
              latest(doc, member.id)?.state !== 'running' &&
              (action.type !== 'follow' || !action.member || member.id === action.member),
          )
          .map((member) => member.id),
  )
  const [notes, mark] = useState<string[]>([])
  const [binding, route] = useState(retry?.binding ?? '')
  const [instruction, edit] = useState(retry?.consult ? retry.instruction : '')
  const [history, prior] = useState(doc.mode === 'roles')
  const [materials, include] = useState(false)
  const [error, warn] = useState('')
  function next() {
    try {
      if (retry)
        review({
          type: 'retry',
          attempt: retry.id,
          binding,
          ...(retry.consult && { assignment: instruction }),
        })
      else if (merge)
        review({ type: 'merge', inputs: selected, marks: notes, binding, materials, instruction })
      else review({ type: 'follow', members: selected, instruction, history })
    } catch (reason) {
      warn(safeError(reason))
    }
  }
  function toggle(value: string) {
    pick((prev) => (prev.includes(value) ? prev.filter((id) => id !== value) : [...prev, value]))
  }
  const members = doc.members.map((row, i) => ({
    row,
    i,
    answer: completed(doc, row.id),
    active: latest(doc, row.id),
  }))
  const disabled = !retry && (!selected.length || (!merge && !instruction.trim()))
  return (
    <Modal
      title={retry ? '重试这一版' : merge ? '综合成稿' : '追加指令'}
      hint={
        retry
          ? '仅重新请求当前选中的版本，可在此改用其他模型方案。'
          : merge
            ? '只将勾选的回答交给一位主编。可以不调用模型，直接在意见旁点“采用”。'
            : '各路继续独立回答，其他成员不会收到本次回复。'
      }
      extra="lyt-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={next} disabled={disabled}>
            核对 {retry || merge ? 1 : selected.length} 次调用 <ArrowRight size={15} />
          </button>
        </>
      }
    >
      <div className="form-stack">
        {retry ? (
          <div className="lyt-retry">
            <strong>{label(doc, retry)}</strong>
            <span>
              {retry.channel} · {retry.model}
            </span>
            {retry.consult ? (
              <>
                <p>{doc.prompt}</p>
                <strong>本次分工</strong>
                <TaskField member={retry.role} value={instruction} change={edit} />
                <small>只改本次请求。留空时仅发送共同问题和原角色说明。</small>
              </>
            ) : (
              <p>{retry.instruction || doc.prompt}</p>
            )}
          </div>
        ) : (
          <>
            <div className="lyt-select-list">
              {members.map(({ row, i, answer, active }) => {
                const unavailable = merge ? !answer : active?.state === 'running'
                const choices = forSeat(doc, row.id).filter(
                  (item) => item.state === 'done' && item.text.trim(),
                )
                const selectedVersion = choices.find((item) => selected.includes(item.id))
                const value = merge ? (selectedVersion?.id ?? answer?.id ?? '') : row.id
                return (
                  <div key={row.id} data-selected={selected.includes(value)}>
                    <label>
                      <input
                        type="checkbox"
                        disabled={unavailable}
                        checked={selected.includes(value)}
                        onChange={() => toggle(value)}
                      />
                      <Badge index={i} />
                      <span>{active?.role || row.name || letters[i]}</span>
                    </label>
                    {unavailable ? (
                      <small>{merge ? '无完整回答' : '生成中'}</small>
                    ) : merge ? (
                      <select
                        value={value}
                        aria-label={'选择 ' + letters[i] + ' 的回答版本'}
                        onChange={(e) => pick([...selected.filter((id) => id !== value), e.target.value])}
                      >
                        {choices.map((item) => (
                          <option key={item.id} value={item.id}>
                            第 {version(doc, item)} 版 · {item.model}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <small>{active?.model}</small>
                    )}
                  </div>
                )
              })}
            </div>
            {merge && doc.marks.length > 0 && (
              <details>
                <summary>附加审阅摘录 · 已选 {notes.length} 条</summary>
                {doc.marks.map((entry) => (
                  <label key={entry.id} className="lyt-option">
                    <input
                      type="checkbox"
                      checked={notes.includes(entry.id)}
                      onChange={() =>
                        mark(
                          notes.includes(entry.id)
                            ? notes.filter((id) => id !== entry.id)
                            : [...notes, entry.id],
                        )
                      }
                    />
                    <span>
                      {markNames[entry.kind]} · {entry.excerpt.slice(0, 72)}
                    </span>
                  </label>
                ))}
              </details>
            )}
            {merge ? (
              doc.attachments.length > 0 && (
                <label className="lyt-option">
                  <input type="checkbox" checked={materials} onChange={(e) => include(e.target.checked)} />
                  同时提供 {doc.attachments.length} 份原始材料
                </label>
              )
            ) : (
              <label className="lyt-option">
                <input type="checkbox" checked={history} onChange={(e) => prior(e.target.checked)} />
                给每位成员附上自己最近一份完整回答
              </label>
            )}
          </>
        )}
        {(merge || retry) && (
          <div className="field">
            <span>{merge ? '合稿模型' : '重试模型'}</span>
            <BindingPicker value={binding} change={route} label={merge ? '合稿模型' : '重试模型'} />
          </div>
        )}
        {!retry && (
          <label className="field">
            <span>{merge ? '交付要求（选填）' : '给所选成员的指令'}</span>
            <textarea
              value={instruction}
              maxLength={6000}
              onChange={(e) => edit(e.target.value)}
              rows={4}
              placeholder={
                merge
                  ? '例如，写成一页决策建议，标明共识、未解决的分歧和可核查的依据。'
                  : '例如，只核对第 3 项的事实依据，列出需要补查的内容。'
              }
            />
          </label>
        )}
        {error && (
          <p className="alert-panel" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
