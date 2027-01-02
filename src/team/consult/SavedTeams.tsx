import { useState } from 'react'
import { BookmarkPlus, Check, ChevronRight, RotateCw, Trash2, Undo2 } from 'lucide-react'
import { data, id, safeError, scope, toast, update, useData, useStoreStatus } from '../../core/app'
import { IconButton } from '../../ui/primitives'
import { presets } from '../presets'
import { recallTeam, seatsFor, summary, type TeamRecipe } from './recipes'
import type { Choices, LocalProposal } from './ticket'

type Props = {
  draft: Choices
  ticket: Pick<LocalProposal, 'membersFor'>
  apply: (patch: Partial<Choices>) => void
  close: () => void
}
export default function SavedTeams({ draft, ticket, apply, close }: Props) {
  const stored = useData((s) => s.teamRecipes)
  const [base] = useState(useStoreStatus.getState)
  const [removed, keep] = useState<{ row: TeamRecipe; at: number }>()
  const [editing, set] = useState<TeamRecipe | 'new' | undefined>(stored?.length ? undefined : 'new')
  const [name, rename] = useState('')
  const [error, warn] = useState('')
  const list = stored ?? []
  const ensure = () => {
    const status = useStoreStatus.getState()
    if (!base.ready || base !== status || status.scope !== scope() || data().teamRecipes !== stored)
      throw Error('资料空间或分工已变化，请重新打开。')
  }
  const guard = (work: () => void) => {
    try {
      ensure()
      warn('')
      work()
    } catch (e) {
      warn(safeError(e))
    }
  }
  const save = () =>
    guard(() => {
      const title = name.trim()
      if (!title || title.length > 30 || /[\p{Cc}]/u.test(title)) throw Error('名称为 1 至 30 个字符。')
      const old = editing === 'new' ? undefined : editing
      if (!editing || (old && !list.includes(old))) throw Error('该分工已变化。')
      if (!old && list.length >= 24) throw Error('最多保留 24 套分工。请先移除不再使用的组合。')
      if (
        list.some(
          (x) =>
            x !== old && x.name.normalize('NFKC').toLowerCase() === title.normalize('NFKC').toLowerCase(),
        )
      )
        throw Error('已有同名分工，请换一个名称。')
      const row: TeamRecipe = {
        id: old?.id ?? id(),
        name: title,
        preset: draft.preset,
        seats: seatsFor(draft),
      }
      update({ teamRecipes: [row, ...list.filter((r) => r !== old)] })
      toast(old ? '已按当前成员更新分工' : '已保存常用分工')
      close()
    })
  const remove = (row: TeamRecipe) =>
    guard(() => {
      const at = list.indexOf(row)
      if (at < 0) return
      keep({ row, at })
      update({ teamRecipes: list.filter((r) => r !== row) })
    })
  const undo = () =>
    guard(() => {
      if (
        !removed ||
        list.length >= 24 ||
        list.some((r) => r.id === removed.row.id || r.name === removed.row.name)
      )
        throw Error('已有同名分工或数量已达上限。')
      const next = list.slice()
      next.splice(removed.at, 0, removed.row)
      update({ teamRecipes: next })
      keep(undefined)
    })
  const choose = (row: TeamRecipe) =>
    guard(() => {
      if (!list.includes(row)) throw Error('已保存的分工已变化。')
      const { choices, missing } = recallTeam(row, ticket)
      apply(choices)
      close()
      toast(
        missing.length
          ? '请为' + missing.join('、') + '重选模型，再确认本轮分工。'
          : '已套用「' + row.name + '」，请核对后再开始。',
        missing.length ? 'alert' : 'ok',
      )
    })
  return (
    <div className="ly-team-recipes" role="group" aria-label="常用分工">
      {editing ? (
        <div>
          <label className="ly-team-title">
            {editing === 'new' ? '保存当前分工' : '用当前成员更新分工'}
            <input
              className="input"
              value={name}
              aria-label="分工名称"
              maxLength={30}
              placeholder="分工名称"
              autoFocus
              onChange={(e) => {
                rename(e.target.value)
                warn('')
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  save()
                }
              }}
            />
          </label>
          <small>
            {presets[draft.preset].title} ·{' '}
            {draft.members
              .filter((m) => draft.selected.has(m.id))
              .map((m) => m.name)
              .join('、') || '未选成员'}
          </small>
          <p>只保存角色、模型方案和思考档位。共同问题和本次任务不存入常用分工。</p>
          <div className="ly-team-edit">
            <button
              className="text-btn"
              type="button"
              onClick={() => {
                warn('')
                list.length ? set(undefined) : close()
              }}
            >
              返回
            </button>
            <button className="btn sm" type="button" disabled={!name.trim()} onClick={save}>
              <Check size={14} />
              {editing === 'new' ? '保存分工' : '确认更新'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="ly-team-edit">
            {removed && (
              <button className="text-btn" type="button" onClick={undo} title={'恢复 ' + removed.row.name}>
                <Undo2 size={14} />
                撤销移除
              </button>
            )}
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                set('new')
                rename('')
                warn('')
              }}
            >
              <BookmarkPlus size={15} />
              保存当前分工
            </button>
          </div>
          <div className="ly-team-options">
            {list.map((row) => {
              const info = summary(row)
              const issue =
                info.problem || (info.missing.length ? info.missing.join('、') + '需重选模型' : '')
              return (
                <div className="ly-team-option" key={row.id}>
                  <button
                    type="button"
                    className="ly-team-apply"
                    aria-label={'套用分工 ' + row.name}
                    onClick={() => choose(row)}
                  >
                    <span>
                      <b>{row.name}</b>
                      <small>{info.labels.join(' · ')}</small>
                      {issue && <small className="ly-team-missing">{issue}</small>}
                    </span>
                    <ChevronRight size={15} />
                  </button>
                  <IconButton
                    icon={RotateCw}
                    size={15}
                    label={'按当前成员更新 ' + row.name}
                    onClick={() => {
                      set(row)
                      rename(row.name)
                      warn('')
                    }}
                  />
                  <IconButton
                    icon={Trash2}
                    size={15}
                    label={'移除分工 ' + row.name}
                    onClick={() => remove(row)}
                  />
                </div>
              )
            })}
          </div>
          {!list.length && <p>还没有保存的分工。</p>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
