import { useState } from 'react'
import { ChevronDown, FilePlus2 } from 'lucide-react'
import { useCode } from '../core/workspace'
import { scope } from '../core/app'
import { maxTargets, projectPaths } from './checklist'

export default function ProjectTargets({
  id,
  text,
  set,
  disabled,
}: {
  id: string
  text: string
  set: (value: string) => void
  disabled: boolean
}) {
  const [open, change] = useState(false)
  const [recent] = useState(() => {
    const state = useCode.getState()
    if (!state.workspace || state.owner !== scope() || state.workspace.project?.id !== id) return []
    const active = state.workspace.getContext().currentFile
    return [...new Set([active, ...state.workspace.getState().tabs.map((t) => t.path)])]
      .filter((path): path is string => !!path && projectPaths(path).names[0] === path)
      .slice(0, 5)
  })
  const { names, error } = projectPaths(text)
  const candidates = recent.filter((path) => !names.includes(path))
  return (
    <div className="ly-project-targets">
      <button type="button" disabled={disabled} aria-expanded={open} onClick={() => change(!open)}>
        <span>限定写入文件</span>
        <small>{error ? '请核对' : names.length ? '已选 ' + names.length + ' 份' : '可选'}</small>
        <ChevronDown size={15} aria-hidden />
      </button>
      {open && (
        <div>
          <label className="field">
            <span>项目相对路径，每行一个，最多 {maxTargets} 个</span>
            <textarea
              className="input"
              rows={3}
              aria-label="限定写入文件"
              value={text}
              maxLength={2400}
              disabled={disabled}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => set(e.currentTarget.value)}
            />
          </label>
          {candidates.length > 0 && names.length < maxTargets && !error && (
            <div className="ly-pick-project-files">
              {candidates.map((path) => (
                <button
                  key={path}
                  className="text-btn"
                  type="button"
                  disabled={disabled}
                  title={path}
                  onClick={() => set([...names, path].join('\n'))}
                >
                  <FilePlus2 size={14} />
                  <bdi dir="ltr">{path}</bdi>
                </button>
              ))}
            </div>
          )}
          <p className="footnote">
            路径随任务发给模型。读文件沿用原权限，写入只限清单中的文件。留空时按项目权限处理。
          </p>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
