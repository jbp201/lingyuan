import { useRef, useState } from 'react'
import { Copy, FileArchive, Pencil, Trash2 } from 'lucide-react'
import { safeError, scope, toast, renamedFolder } from '../core/app'
import { refreshPinName } from '../folders/state'
import { Modal, Spinner, errorCaption } from '../ui/primitives'
import type { LocalCard } from './sandbox'
import type { CodeWorkspace } from './workspace'

type Props = { card: LocalCard; workspace: CodeWorkspace; close: () => void; remove: () => void }
type Mode = 'rename' | 'copy'
export default function ManageLocal({ card, workspace, close, remove }: Props) {
  const [owner] = useState(scope)
  const [mode, pick] = useState<Mode>()
  const [name, edit] = useState(card.name)
  const [issue, report] = useState('')
  const [busy, wait] = useState(false)
  const working = useRef(false)
  const choose = (m?: Mode) => {
    report('')
    pick(m)
    edit(m === 'copy' ? card.name.slice(0, 115) + ' 副本' : card.name)
  }
  const valid = () => {
    if (scope() !== owner) throw Error('资料空间已切换。')
  }
  const apply = async (action: Mode | 'zip') => {
    if (working.current) return
    working.current = true
    wait(true)
    report('')
    try {
      valid()
      if (action === 'zip') {
        await workspace.exportSavedZip(card.id)
        valid()
        close()
      } else {
        const label = name.trim()
        if (!label || label.length > 120 || /[\\/\p{Cc}]/u.test(label))
          throw Error('请填写不含路径分隔符的项目名。')
        if (action === 'copy') {
          await workspace.copySavedProject(card.id, label)
          valid()
          close()
        } else {
          await workspace.renameSavedProject(card.id, label)
          valid()
          renamedFolder(card.id, label)
          try {
            await refreshPinName(owner, card.id, label)
          } catch {
            valid()
            toast('项目名称已更新。固定项暂未同步，请稍后重新固定。', 'alert')
          }
          close()
        }
      }
    } catch (e) {
      report(safeError(e))
    } finally {
      working.current = false
      wait(false)
    }
  }
  return (
    <Modal
      title={mode === 'rename' ? '重命名项目' : mode === 'copy' ? '复制项目' : '项目选项'}
      hint={card.name + ' · ' + card.count + ' 个文件'}
      small
      extra="lyc-manage-local"
      close={() => {
        if (!busy) close()
      }}
      foot={
        mode ? (
          <>
            <button className="btn" disabled={busy} onClick={() => choose()}>
              返回
            </button>
            <button
              className="btn primary"
              type="submit"
              form="lyc-local-name"
              disabled={busy || !name.trim() || (mode === 'rename' && name.trim() === card.name)}
            >
              {busy && <Spinner />}
              {mode === 'rename' ? '保存名称' : '复制并打开'}
            </button>
          </>
        ) : undefined
      }
    >
      {mode ? (
        <form
          id="lyc-local-name"
          onSubmit={(e) => {
            e.preventDefault()
            void apply(mode)
          }}
        >
          <label className="field">
            <span>项目名称</span>
            <input
              className="input"
              value={name}
              maxLength={120}
              disabled={busy}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => edit(e.currentTarget.value)}
            />
          </label>
          <p className="footnote">
            {mode === 'rename'
              ? '保留已有文件、对话和修改历史。'
              : '只复制已保存的文件，原项目和草稿保持不变。'}
          </p>
        </form>
      ) : (
        <>
          <div className="group-list">
            <button disabled={busy} onClick={() => choose('rename')}>
              <Pencil size={16} />
              重命名
            </button>
            <button disabled={busy} onClick={() => choose('copy')}>
              <Copy size={16} />
              复制项目
            </button>
            <button disabled={busy} onClick={() => void apply('zip')}>
              {busy ? <Spinner /> : <FileArchive size={16} />}导出 ZIP
            </button>
          </div>
          <p className="footnote">复制和导出只包含已保存的项目文件。</p>
          <button className="lyc-remove-local" disabled={busy} onClick={remove}>
            <Trash2 size={16} />
            删除本机项目
          </button>
        </>
      )}
      {errorCaption(issue)}
    </Modal>
  )
}
