import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  FileDown,
  FolderOpen,
  PenLine,
  Trash2,
} from 'lucide-react'
import { safeError, scope, when } from '../core/app'
import { builtin } from '../core/skills'
import { unpackPattern, type Pattern } from '../guides/forms/model'
import Designer from '../guides/forms/Designer'
import type { Paper, Work } from '../studio/model'
import { Confirm, IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import type { Launch } from './host'
import { openPacket, type Packet } from './packet'
import { list, obtain, forget, type Link, type Summary } from './records'
import { manuscript, current } from './work'
import SendPaper from './SendPaper'
import ReviewFile from './ReviewFile'
import './exchange.css'

type Screen =
  | { mode: 'template'; item: Pattern }
  | { mode: 'inbox'; packet: Packet }
  | { mode: 'home' | 'send'; work: Work<Paper>; links: Summary[]; link?: Link }

export default function Panel({ request, close }: { request: Launch; close: () => void }) {
  const [screen, show] = useState<Screen>()
  const [issue, fail] = useState('')
  const [loading, wait] = useState(false)
  const [remove, ask] = useState<Summary>()
  const input = useRef<HTMLInputElement>(null)
  const owner = request.owner
  const open = async (file: File) => {
    if (/\.lytask\.json$/i.test(file.name)) {
      if (file.size > 120 * 1024) throw Error('请选择 120 KB 以内的灵元任务模板。')
      const raw = unpackPattern(await file.text())
      current(owner)
      show({
        mode: 'template',
        item: {
          ...raw,
          id: '',
          pinned: false,
          role: builtin.some((s) => s.id === raw.role) ? raw.role : '',
        },
      })
    } else {
      const packet = await openPacket(file)
      current(owner)
      show({ mode: 'inbox', packet })
    }
  }
  const run = async (operation: () => Promise<void>) => {
    if (loading) return
    wait(true)
    fail('')
    try {
      await operation()
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const home = async (work: string) => {
    const [sheet, links] = await Promise.all([manuscript(owner, work), list(owner, work)])
    current(owner)
    show({ mode: 'home', work: sheet, links })
  }
  useEffect(() => {
    void run(async () => {
      if ('file' in request) await open(request.file)
      else await home(request.work)
    })
  }, [request])
  if (!screen)
    return (
      <Modal title="打开本机资料" small close={close}>
        {issue ? errorCaption(issue) : <Spinner />}
      </Modal>
    )
  if (screen.mode === 'template') return <Designer original={screen.item} imported close={close} />
  if (screen.mode === 'inbox') return <ReviewFile owner={owner} packet={screen.packet} close={close} />
  const { work, links, link } = screen
  const again = async (row: Summary) => {
    const stored = await obtain(owner, row.side, row.ticket)
    if (!stored || stored.work !== work.id) throw Error('这张返修单已解除关联。')
    current(owner)
    show({ ...screen, mode: 'send', link: stored })
  }
  if (screen.mode === 'send')
    return (
      <SendPaper
        owner={owner}
        work={work}
        link={link}
        close={close}
        back={() => {
          fail('')
          show({ ...screen, mode: 'home', link: undefined })
          void run(() => home(work.id))
        }}
      />
    )
  const pending = links.filter((item) => item.side === 'away')
  const primary = pending[0]
  return (
    <Modal title="跨设备返修" hint={'当前文稿 · ' + work.title} extra="ly-proof" close={close}>
      <div className="ly-proof-stack">
        {primary && (
          <button
            className="ly-proof-route"
            data-strong="true"
            disabled={loading}
            onClick={() => void run(() => again(primary))}
          >
            <span>
              <BookOpenCheck size={20} />
            </span>
            <span>
              <b>把修改发回原设备</b>
              <small>{primary.title} · 先检查相对于原选段的变化</small>
            </span>
            <ArrowRight size={17} />
          </button>
        )}
        <button
          className="ly-proof-route"
          disabled={loading || !work.content.text.trim()}
          onClick={() => show({ ...screen, mode: 'send', link: undefined })}
        >
          <span>
            <PenLine size={19} />
          </span>
          <span>
            <b>发起返修</b>
            <small>选择章节、划选文字或使用全文。可发给配对设备，也可导出文件。</small>
          </span>
          <ArrowRight size={17} />
        </button>
        <button className="ly-proof-route" disabled={loading} onClick={() => input.current?.click()}>
          <span>
            <FolderOpen size={19} />
          </span>
          <span>
            <b>打开返修单或回稿</b>
            <small>选择 .lyproof.json 文件，按关联编号匹配原稿。</small>
          </span>
          <ArrowRight size={17} />
        </button>
        <input
          type="file"
          accept=".json,application/json"
          hidden
          ref={input}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void run(() => open(file))
          }}
        />
        {loading && <Spinner />}
        {!work.content.text.trim() && <p className="footnote">写入正文后才可以发起返修。</p>}
        {errorCaption(issue)}
        {links.length > 0 ? (
          <section className="ly-proof-list">
            <h3>这份文稿的返修记录</h3>
            {links.map((row) => (
              <div key={row.side + row.ticket} className="ly-proof-log">
                <button disabled={loading} onClick={() => void run(() => again(row))}>
                  <FileDown size={17} />
                  <span>
                    <b>{row.title}</b>
                    <small>
                      {row.side === 'home' ? '原稿' : '返修稿'} · {row.ticket.slice(0, 6)} ·{' '}
                      {when(row.issued)}
                    </small>
                    {row.last && (
                      <small>
                        {when(row.last.at)} ·{' '}
                        {row.side === 'home' ? '曾合入 ' + row.last.count + ' 项' : '已准备回稿'}
                      </small>
                    )}
                  </span>
                </button>
                <IconButton icon={Trash2} label="解除返修关联" onClick={() => ask(row)} size={16} />
              </div>
            ))}
            <p className="footnote">
              记录从准备下载或选择设备起保留。这里能再次导出原选段，发送状态请在「设备接力」查看。
            </p>
          </section>
        ) : (
          <p className="ly-proof-info">
            <AlertTriangle size={16} />
            关联保存在原设备当前账号中。请保留文稿和本机记录，收到回稿后才能逐处合并。
          </p>
        )}
      </div>
      {remove && (
        <Confirm
          title="解除这条返修关联？"
          action="解除关联"
          danger
          close={() => ask(undefined)}
          confirm={async () => {
            await forget(owner, work.id, remove)
            if (scope() === owner) await home(work.id)
          }}
        >
          本机会删除原选段的关联记录。文稿和已发送文件保留，旧回稿无法再与原稿逐处合并。
        </Confirm>
      )}
    </Modal>
  )
}
