import { useRef, useState } from 'react'
import { ChevronDown, Target as TargetIcon } from 'lucide-react'
import { safeError, scope } from '../core/app'
import { fileAccess, fileAccessName } from '../core/file-access'
import { taskHint } from '../core/task-mode'
import type { Thread } from '../core/types'
import { Modal, Row, Toggle, Spinner } from '../ui/primitives'
import { budgets, goalCommand, goals, goalNames, validFilename, type Goal, type Target } from './model'
import { projectPaths } from './checklist'
import ProjectTargets from './ProjectTargets'
import './goal.css'

type Props = {
  draft: string
  selected: string
  destination: string
  model: string
  files?: number
  folder?: Thread['workspace']
  code?: boolean
  start: (goal: Goal, text: string) => Promise<boolean>
  close: () => void
}

export default function GoalDialog({
  draft,
  selected,
  destination,
  model,
  files,
  folder,
  code,
  start,
  close,
}: Props) {
  const [base] = useState(() => ({ owner: scope(), draft, selected, destination, access: folder?.access }))
  const [text, edit] = useState(() => draft.trim().replace(goalCommand, ''))
  const [kind, pick] = useState<Target>(() => {
    const hint = taskHint(text)
    if (hint.format && hint.format !== 'files') return hint.format
    if (
      folder &&
      fileAccess(folder.access) !== 'read' &&
      (code || /(?:修改|写入|更新|重构|项目)/u.test(text))
    )
      return 'project'
    return hint.format === 'files' || hint.code || code ? 'files' : 'document'
  })
  const [file, rename] = useState('')
  const [targets, chooseTargets] = useState('')
  const [limit, choose] = useState<Goal['limit']>(8)
  const [correct, change] = useState(true)
  const [error, warn] = useState('')
  const [pending, wait] = useState(false)
  const lock = useRef(false)
  const current =
    scope() === base.owner &&
    selected === base.selected &&
    draft === base.draft &&
    base.destination === destination &&
    base.access === folder?.access
  const expected = kind === 'files' ? file.trim() : ''
  const paths = projectPaths(kind === 'project' ? targets : '')
  const restricted = paths.names.length > 0
  const valid = !paths.error && (!expected || validFilename(expected))
  const readonly = folder && fileAccess(folder.access) === 'read'
  const ready =
    current &&
    text.trim() &&
    text.length <= 60_000 &&
    valid &&
    !(kind === 'project' && (!folder || readonly))
  const submit = async () => {
    if (!ready || lock.current) return
    lock.current = true
    wait(true)
    warn('')
    try {
      const ok = await start(
        {
          target: kind,
          limit,
          correct,
          ...(expected ? { file: expected } : {}),
          ...(restricted ? { paths: paths.names } : {}),
        },
        text.trim(),
      )
      if (ok) close()
      else warn('当前任务或模型已变化，请返回输入框核对。')
    } catch (e) {
      warn(safeError(e))
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <Modal
      title="交付目标"
      extra="ly-goal-dialog"
      close={() => {
        if (!lock.current) close()
      }}
      foot={
        <>
          <button className="btn" type="button" disabled={pending} onClick={close}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!ready || pending}
            onClick={() => void submit()}
          >
            {pending ? <Spinner /> : <TargetIcon size={16} />}开始任务
          </button>
        </>
      }
    >
      {current ? (
        <div className="ly-goal-setup">
          <label className="field">
            <span>任务要求</span>
            <textarea
              className="input"
              aria-label="交付任务要求"
              rows={4}
              value={text}
              placeholder="需要完成什么？"
              autoFocus
              maxLength={60000}
              disabled={pending}
              onChange={(e) => {
                edit(e.target.value)
                warn('')
              }}
            />
          </label>
          <div className="ly-goal-bind" aria-label="当前模型与材料">
            <span>{model}</span>
            {folder && (
              <span>
                {folder.name} · {fileAccessName(folder.access)}
              </span>
            )}
            {!!files && <span>{files} 份附件</span>}
          </div>
          <div className="ly-goal-columns">
            <label className="field">
              <span>要拿到的成果</span>
              <span className="ly-goal-select">
                <select
                  className="input"
                  aria-label="交付类型"
                  disabled={pending}
                  value={kind}
                  onChange={(e) => pick(e.target.value as Target)}
                >
                  {goals
                    .filter((k) => k !== 'project' || !!folder)
                    .map((k) => (
                      <option key={k} value={k}>
                        {goalNames[k]}
                      </option>
                    ))}
                </select>
                <ChevronDown size={15} />
              </span>
            </label>
            <label className="field">
              <span>模型请求上限</span>
              <span className="ly-goal-select">
                <select
                  className="input"
                  aria-label="模型请求上限"
                  disabled={pending}
                  value={limit}
                  onChange={(e) => choose(Number(e.target.value) as Goal['limit'])}
                >
                  {budgets.map((n) => (
                    <option key={n} value={n}>
                      {n} 次
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </span>
            </label>
          </div>
          {kind === 'files' && (
            <label className="field">
              <span>指定文件名（可选）</span>
              <input
                className="input"
                aria-label="指定文件名"
                maxLength={120}
                value={file}
                onChange={(e) => rename(e.target.value)}
                disabled={pending}
              />
              {!valid && <small role="alert">请填写一个文件名，不带目录。</small>}
            </label>
          )}
          {kind === 'project' && readonly && <p role="alert">项目当前只读。请先在输入框切换项目权限。</p>}
          {kind === 'files' && !folder && (/\.svg$/iu.test(expected) || /\bsvg\b/iu.test(text)) && (
            <p className="footnote">
              制作独立 SVG 动画时，可以分层绘制。每次模型调用都计入上限，未完成的图层可从草稿接续。
            </p>
          )}
          {kind === 'project' && folder && !readonly && (
            <ProjectTargets id={folder.id} text={targets} set={chooseTargets} disabled={pending} />
          )}
          <Row
            title={restricted ? '补齐缺少的文件' : '缺少成果时再试一次'}
            note={
              restricted
                ? '在原上限内补做一次。只写清单中还没有回执的文件，出错或拒绝后不补做。'
                : '补做也计入上限。已有写入、遇到错误或被拒绝后不补做。'
            }
          >
            <Toggle
              label={restricted ? '补齐缺少的文件' : '缺少成果时再试一次'}
              value={correct}
              onChange={(v) => {
                if (!pending) change(v)
              }}
            />
          </Row>
          <p className="footnote">
            按实际请求计费。核对
            {kind === 'project'
              ? '本轮项目写入回执，仍按原权限处理'
              : '本轮生成的文件或作品，新建内容不覆盖原件'}
            。不自动执行项目命令、Git 变更或电脑操作。
          </p>
          {error && (
            <p className="footnote" role="alert">
              {error}
            </p>
          )}
        </div>
      ) : (
        <p role="alert">对话、草稿或模型已变化。请关闭后再打开。</p>
      )}
    </Modal>
  )
}
