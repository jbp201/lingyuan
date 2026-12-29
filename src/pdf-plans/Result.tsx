import { useState } from 'react'
import {
  BookOpen,
  Download,
  Eye,
  FileArchive,
  FileText,
  LibraryBig,
  MessageSquareText,
  Send,
  Share2,
} from 'lucide-react'
import { Confirm, Modal, Spinner } from '../ui/primitives'
import { openStudio, openThread, threadById } from '../core/app'
import { platform } from '../platform'
import { maxFile, type Source } from '../assemble/pages'
import { parsePages } from '../scan/ranges'
import { describeSize, previewOutput, type Bundle } from './files'
import { describePart } from './plan'
import { tooLarge, type Choice, type Proposal, type Saved } from './retain'
import { PageZoom, PartPicker, OrderList } from './Review'
import { ReceiptInfo } from './Consent'
import { assertOwner, type Job } from './work'

export function Progress({ job, cancel }: { job: Job; cancel: () => void }) {
  return (
    <div className="pdpl-progress" role="status">
      <Spinner />
      <span>
        {job.label}
        {job.total ? ' · ' + job.current + ' / ' + job.total : ''}
      </span>
      {job.canCancel && (
        <button className="btn" onClick={cancel}>
          停止
        </button>
      )}
    </div>
  )
}

export function KeepDialog({
  proposal,
  bundle,
  index,
  save,
  close,
  job,
  cancel,
  problem,
  notice,
}: {
  proposal: Proposal
  bundle: Bundle
  index: number
  save: (choice: Choice) => void
  close: () => void
  job?: Job
  cancel: () => void
  problem: string
  notice: string
}) {
  const count = bundle.sizes.length
  const [selection, setSelection] = useState(count > 12 ? String(index + 1) : '1-' + count)
  const [thread, setThread] = useState(true)
  const [request, setRequest] = useState(false)
  const { pages, error } = parsePages(selection, count, count)
  const positions = pages.map((n) => n - 1)
  const tooBig = positions.some((i) => bundle.sizes[i] > maxFile)
  return (
    <Modal
      title="保留到本机"
      extra="pdpl-modal"
      hint="另存为科研办公里的新 PDF 作品。原件不变。"
      close={job ? cancel : close}
      foot={
        job ? (
          <Progress job={job} cancel={cancel} />
        ) : (
          <>
            {(problem || notice) && (
              <p role={problem ? 'alert' : 'status'} className="pdpl-feedback">
                {problem || notice}
              </p>
            )}
            <button className="btn" onClick={close}>
              返回
            </button>
            <button
              className="btn primary"
              disabled={!!error || !positions.length || tooBig}
              onClick={() => save({ positions, thread, request: thread && request })}
            >
              另存 {positions.length} 份
            </button>
          </>
        )
      }
    >
      <fieldset className="pdpl-body" disabled={!!job}>
        {count > 1 && (
          <>
            <div className="pdpl-heading">
              <b>选择份号</b>
              <div className="pdpl-buttons">
                <button className="text-btn" onClick={() => setSelection(String(index + 1))}>
                  只选第 {index + 1} 份
                </button>
                <button className="text-btn" onClick={() => setSelection('1-' + count)}>
                  选全部
                </button>
              </div>
            </div>
            <input
              className="pdpl-field"
              aria-label="另存的份号"
              value={selection}
              onChange={(e) => setSelection(e.target.value)}
              maxLength={2200}
              placeholder="例如 1,3-5"
            />
            <p className="pdpl-hint">请填拆分后的份号，按输入顺序保存。相同份号只处理一次。</p>
          </>
        )}
        {error && (
          <p className="pdpl-warn" role="alert">
            {error}
          </p>
        )}
        {tooBig && <p className="pdpl-warn">{tooLarge}</p>}
        <ul className="pdpl-keep-list">
          {positions.map((i) => (
            <li key={i}>
              <FileText size={15} />
              <span>{bundle.titles[i]}</span>
              <small>{describeSize(bundle.sizes[i])}</small>
            </li>
          ))}
        </ul>
        {positions.length > 20 && (
          <p className="pdpl-warn">
            会在作品库新增 {positions.length} 个独立条目。若只想一次性备份，建议返回另存 ZIP。
          </p>
        )}
        <label className="pdpl-checkbox">
          <input type="checkbox" checked={thread} onChange={(e) => setThread(e.target.checked)} />
          另建一条仅本机对话，保留成品卡、页序和本次排页回执
        </label>
        {thread && (
          <>
            <p className="pdpl-hint">
              不附原件或聊天附件，原对话和草稿不变。以后若继续提问，该记录的文字可能作为历史发给模型。
            </p>
            <label className="pdpl-checkbox">
              <input type="checkbox" checked={request} onChange={(e) => setRequest(e.target.checked)} />
              同时保留本次输入的文字要求
            </label>
            {request && <pre className="pdpl-payload">{proposal.request}</pre>}
          </>
        )}
      </fieldset>
    </Modal>
  )
}

type Target = { kind: 'thread' | 'office'; id: string }
export function Result({
  owner,
  proposal,
  bundle,
  index,
  select,
  saved,
  deliver,
  fail,
  close,
  durable,
}: {
  owner: string
  proposal: Proposal
  bundle: Bundle
  index: number
  select: (i: number) => void
  saved?: Saved
  deliver: (share: boolean, index?: number) => void
  fail: (message: string) => void
  close: () => void
  durable: boolean
}) {
  const [reader, show] = useState<Source>()
  const [pending, ask] = useState<Target>()
  const { plan, receipt } = proposal
  const part = plan.parts[index]
  const many = plan.parts.length > 1
  const Icon = many ? FileArchive : FileText
  const Share = platform.shareFile ? Share2 : Send
  function read() {
    try {
      assertOwner(owner)
      show(previewOutput(bundle, index, part.length))
    } catch {
      fail('成品未能打开，请重新生成。')
    }
  }
  function visit(target: Target, confirmed = false) {
    if (!durable && !confirmed) {
      ask(target)
      return
    }
    try {
      assertOwner(owner)
      if (target.kind === 'thread' && !threadById(target.id)) throw Error()
      close()
      if (target.kind === 'office') openStudio({ kind: 'pdf', itemId: target.id })
      else openThread(target.id)
    } catch {
      fail('工作区已切换，或本机记录已移除。')
    }
  }
  return (
    <>
      <div className="pdpl-delivered">
        <Icon size={28} />
        <div>
          <b>{bundle.name}</b>
          <p>
            {plan.parts.length} 份 PDF · {plan.count} 页 · {describeSize(bundle.bytes.byteLength)}
          </p>
        </div>
      </div>
      <p className="pdpl-hint">
        结果已在本机生成。关闭面板会清除临时文件，请先另存。另存时请选择新文件名或新位置。
      </p>
      <div className="pdpl-buttons pdpl-result-actions">
        <button className="btn" onClick={() => deliver(true)}>
          <Share size={16} />
          {platform.shareFile ? '系统分享' : '发送到设备'}
          {many ? ' ZIP' : ''}
        </button>
        {!many && (
          <button className="btn" onClick={read}>
            <Eye size={16} />
            浏览成品
          </button>
        )}
      </div>
      {saved && (
        <section className="pdpl-highlight">
          <h3>
            <LibraryBig size={16} />
            已保留 {saved.items.length} 份新作品
          </h3>
          {!durable && <p className="pdpl-warn">其余份号仍是临时文件。离开前可先另存完整 ZIP。</p>}
          {saved.thread && (
            <button className="text-btn" onClick={() => visit({ kind: 'thread', id: saved.thread! })}>
              <MessageSquareText size={15} />
              打开本机对话
            </button>
          )}
          <div className="pdpl-open-works">
            {saved.items.map(({ position, work }) => (
              <button
                className="text-btn"
                key={work.id}
                onClick={() => visit({ kind: 'office', id: work.id })}
              >
                <BookOpen size={14} />
                {many ? '打开第 ' + (position + 1) + ' 份' : '打开科研办工作品'}
              </button>
            ))}
          </div>
        </section>
      )}
      {many && (
        <>
          <div className="pdpl-heading">
            <h3>逐份检查</h3>
          </div>
          <PartPicker plan={plan} index={index} select={select} />
          <div className="pdpl-part-result">
            <div className="pdpl-heading">
              <b>{bundle.titles[index]}</b>
              <small>{describeSize(bundle.sizes[index])}</small>
            </div>
            <p>{describePart(part)}</p>
            <div className="pdpl-buttons">
              <button className="text-btn" onClick={read}>
                <Eye size={15} />
                浏览本份
              </button>
              <button className="text-btn" onClick={() => deliver(false, index)}>
                <Download size={15} />
                另存本份
              </button>
              <button className="text-btn" onClick={() => deliver(true, index)}>
                <Share size={15} />
                {platform.shareFile ? '分享本份' : '发送本份到设备'}
              </button>
            </div>
          </div>
          <OrderList plan={plan} select={select} />
        </>
      )}
      {receipt && <ReceiptInfo receipt={receipt} />}
      {reader && (
        <PageZoom rendered={reader} pages={part} sources={proposal.sources} close={() => show(undefined)} />
      )}
      {pending && (
        <Confirm
          title="离开本机成品？"
          action="继续打开"
          close={() => ask(undefined)}
          confirm={() => visit(pending, true)}
        >
          只保留了其中一部分作品。离开后未另存的临时结果会清除，可先取消并另存完整 ZIP。
        </Confirm>
      )}
    </>
  )
}
