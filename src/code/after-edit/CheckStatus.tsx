import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, FileSearch, MapPin } from 'lucide-react'
import type { Thread, ChatEntry } from '../../core/types'
import { safeError, scope } from '../../core/app'
import { useCode } from '../../core/workspace'
import type { Checkpoint } from '../contracts'
import { recorded, type CheckedFile } from './record'
import { reasons } from './receipt'
import type { Position } from './visibility'
import { CheckSetting } from './Setting'
import './inspection.css'

type Props = { entry: ChatEntry; thread: Thread; rows: Checkpoint[] }
export function CheckStatus({ entry, thread, rows }: Props) {
  const bound = useCode(
    (s) => s.owner === scope() && !!thread.workspace && s.workspace?.project?.id === thread.workspace.id,
  )
  const data = useMemo(() => recorded(entry, rows), [entry, rows])
  const [locked, lock] = useState(false)
  const [error, warn] = useState('')
  if (!bound || thread.origin || !data) return null
  const { issues, checked, files, notes, skipped } = data
  const limited = notes.length > 0 || !!skipped
  const Icon = issues ? AlertTriangle : limited ? FileSearch : CheckCircle2
  const title = issues
    ? '已写入 · ' + issues + ' 处语法提示'
    : checked
      ? '写入时已检查 ' + checked + ' 个文件' + (limited ? ' · 部分结果' : ' · 未发现语法提示')
      : notes.includes('off')
        ? '已写入 · 自动检查已关闭'
        : notes.includes('stopped')
          ? '已写入 · 检查未完成'
          : notes.includes('timeout')
            ? '已写入 · 语法检查超时'
            : '已写入 · 检查范围有限'
  async function locate(file: CheckedFile, position: Position) {
    if (locked) return
    lock(true)
    warn('')
    try {
      const { openIssue } = await import('./open')
      await openIssue(thread, entry.id, file, position)
    } catch (e) {
      warn(safeError(e))
    } finally {
      lock(false)
    }
  }
  return (
    <details className="lyc-after" open={!!issues} data-warning={!!issues}>
      <summary>
        <Icon size={15} />
        <span>{title}</span>
        <ChevronDown size={15} />
      </summary>
      <div>
        <ul>
          {files.map((file) => (
            <li key={file.path}>
              <div>
                <bdi dir="ltr">{file.path}</bdi>
                <small>{file.category}</small>
              </div>
              {!!file.positions.length && (
                <div className="lyc-after-points">
                  {file.positions.map((p, i) => (
                    <button
                      type="button"
                      key={i}
                      disabled={locked}
                      onClick={() => void locate(file, p)}
                      title="核对保存版本并在编程台定位"
                      aria-label={
                        '在编程台定位 ' + file.path + ' 第 ' + p.line + ' 行第 ' + p.column + ' 列'
                      }
                    >
                      <MapPin size={13} />第 {p.line} 行 · {p.column} 列
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
        {error && (
          <p className="lyc-after-error" role="alert">
            {error}
          </p>
        )}
        {limited && (
          <p>
            {skipped ? skipped + ' 个文件未检查。' : ''}
            {notes.map((note) => reasons[note]).join('，')}
          </p>
        )}
        <p>按本轮各文件最后一次写入统计。语法提示可能原先就存在，未执行代码或检查类型。</p>
        <CheckSetting compact />
      </div>
    </details>
  )
}
