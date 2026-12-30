import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, Check, ChevronRight, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { data, id, saveLocal, safeError, toast, update, useData } from '../core/app'
import type { Thread, ComposerMode, ModelSet } from '../core/types'
import { useAccount } from '../core/models'
import {
  modelTarget,
  pinModelSet,
  savedOptions,
  isModelTarget,
  modelSetProblem,
  type SetRecipe as Recipe,
} from '../core/quick-binding'
import { useConversationModel } from '../core/conversation-model'
import { builtin } from '../core/skills'
import { composerNames, requestRoute } from '../core/task-mode'
import type { Thinking } from '../engine'
import { effortNames, effectiveThinking } from '../engine/effort'
import { IconButton, Modal, errorCaption } from './primitives'
import './model-sets.css'

type Props = {
  thread?: Thread
  project?: string
  draft?: string
  code?: boolean
  mode: ComposerMode
  skill?: string
  effort: Thinking
  pick: (config: ModelSet) => void
  close: () => void
}
type Edit = { original?: ModelSet; name: string; replace: boolean; removing?: boolean }

const same = (a: Recipe, b: Recipe) =>
  a.bindingId === b.bindingId && a.mode === b.mode && a.skill === b.skill && a.effort === b.effort
const normalize = (s: string) => s.trim().normalize('NFKC').toLocaleLowerCase()

export default function ModelSets({
  thread,
  project,
  draft,
  code = false,
  mode,
  skill,
  effort,
  pick,
  close,
}: Props) {
  const [target] = useState(() => modelTarget(thread, code))
  const current = useConversationModel(thread, project, draft)
  const stored = useData((s) => s.modelSets)
  const list = stored ?? []
  const bindings = useData((s) => s.bindings)
  const skills = useData((s) => s.skills)
  const account = useAccount((s) => s.snapshot)
  const reauth = useAccount((s) => s.reauth)
  const [edit, editing] = useState<Edit>()
  const [query, search] = useState('')
  const [error, showError] = useState('')
  const [working, busy] = useState(false)
  const choices = useMemo(
    () => new Map(savedOptions(bindings, account).map((o) => [o.id, o])),
    [bindings, account, reauth],
  )
  const names = useMemo(() => new Map([...builtin, ...skills].map((s) => [s.id, s.name])), [skills])
  useEffect(() => {
    window.addEventListener('lingyuan:scope-leave', close)
    return () => window.removeEventListener('lingyuan:scope-leave', close)
  }, [close])
  const describe = (s: Recipe) => {
    const binding = choices.get(s.bindingId)
    const role = s.skill ? names.get(s.skill) : undefined
    const route = binding?.stored?.route
    const problem = modelSetProblem(s, binding, role, account)
    const settings = [role || '通用', composerNames[s.mode], effortNames[s.effort]].join(' · ')
    const channel = route ? [route.model, binding?.source].filter(Boolean).join(' · ') : ''
    return { problem, settings, channel, role }
  }
  const route =
    current.binding && requestRoute(current.binding.route, mode === 'auto' ? 'execute' : mode, account)
  const recipe: Recipe = {
    bindingId: current.id || '',
    mode,
    skill,
    effort: effectiveThinking(route, effort),
  }
  const now = describe(recipe)
  const ready = !!route && !now.problem
  const matched = list.find((item) => same(item, recipe))
  const words = normalize(query).split(/\s+/).filter(Boolean)
  const rows = list
    .map((row) => ({ row, ...describe(row) }))
    .filter(({ row, settings, channel }) => {
      const value = normalize([row.name, settings, channel].join(' '))
      return words.every((word) => value.includes(word))
    })
  const change = (value?: Edit) => {
    showError('')
    editing(value)
  }
  const leave = () => {
    if (!working) {
      if (edit) change()
      else close()
    }
  }
  const select = (row: ModelSet) => {
    if (working) return
    try {
      pinModelSet(target, row)
      pick(row)
      close()
      toast('已切换到「' + row.name + '」')
    } catch (e) {
      showError(safeError(e))
    }
  }
  const save = async () => {
    if (!edit || working) return
    const name = edit.name.trim()
    const before = edit.original
    showError('')
    busy(true)
    try {
      if (!isModelTarget(target) || data().modelSets !== stored)
        throw Error('对话或组合已变化，请重新打开。')
      if (!edit.removing) {
        if (!name || name.length > 40) throw Error('请为组合填写不超过 40 个字符的名称。')
        if (list.some((row) => row !== before && normalize(row.name) === normalize(name)))
          throw Error('这个名称已使用。')
        if (edit.replace && !ready) throw Error('请先在对话里选好可用的模型和技能。')
      }
      const next = edit.removing
        ? list.filter((item) => item !== before)
        : before
          ? list.map((item) =>
              item !== before ? item : { ...before, ...(edit.replace ? recipe : {}), name },
            )
          : [{ id: id(), name, ...recipe }, ...list]
      update({ modelSets: next })
      await saveLocal()
      if (isModelTarget(target)) {
        search('')
        change()
        toast(edit.removing ? '已移除组合，原对话设置保留' : '组合已保存在本机')
      }
    } catch (e) {
      showError(safeError(e))
    } finally {
      busy(false)
    }
  }
  const add = () =>
    change({
      name: [now.role || composerNames[mode], route?.model]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 40)
        .replace(/[\uD800-\uDBFF]$/, ''),
      replace: true,
    })
  const preview = edit?.original && !edit.replace ? describe(edit.original) : now
  return createPortal(
    <Modal
      small
      extra="ly-modelsets"
      title={!edit ? '常用组合' : edit.removing ? '移除组合' : edit.original ? '编辑组合' : '保存当前组合'}
      close={leave}
      foot={
        edit ? (
          <>
            <button className="btn" onClick={leave} disabled={working}>
              取消
            </button>
            <button
              className={edit.removing ? 'btn negative' : 'btn primary'}
              onClick={() => void save()}
              disabled={working || (!edit.removing && (!edit.name.trim() || (edit.replace && !ready)))}
            >
              {edit.removing ? '确认移除' : '保存'}
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={close}>
              关闭
            </button>
            <button className="btn primary" disabled={!ready} onClick={add}>
              <Plus size={15} />
              保存当前组合
            </button>
          </>
        )
      }
    >
      {errorCaption(error)}
      {edit ? (
        <div className="ly-set-editor">
          {edit.removing ? (
            <p>移除「{edit.original?.name}」后，已选用它的对话、技能与模型方案都会保留。</p>
          ) : (
            <label>
              组合名称
              <input
                aria-label="组合名称"
                className="input"
                autoFocus
                maxLength={40}
                value={edit.name}
                onChange={(e) => change({ ...edit, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                    e.preventDefault()
                    void save()
                  }
                }}
              />
            </label>
          )}
          <section className="ly-set-summary">
            <strong>{preview.settings}</strong>
            {preview.channel && <span>{preview.channel}</span>}
            {preview.problem && <span>{preview.problem}</span>}
          </section>
          {edit.original && !edit.removing && (
            <label className="ly-set-replace">
              <input
                type="checkbox"
                disabled={!ready}
                checked={edit.replace}
                onChange={(e) => change({ ...edit, replace: e.target.checked })}
              />
              用当前设置替换这个组合
            </label>
          )}
          {edit.original && !edit.removing && (
            <button
              className="text-btn"
              type="button"
              onClick={() => change({ ...edit, removing: true, replace: false })}
            >
              <Trash2 size={14} />
              移除组合
            </button>
          )}
        </div>
      ) : (
        <>
          {!ready && <p className="footnote">先选好模型方案，再保存组合。</p>}
          {(list.length > 5 || query) && (
            <label className="ly-set-find">
              <Search size={15} />
              <input
                type="search"
                autoComplete="off"
                spellCheck={false}
                placeholder="名称、技能或模型"
                aria-label="查找常用组合"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          )}
          <div className="ly-set-library">
            {rows.map(({ row, problem, settings, channel }) => (
              <div key={row.id} className="ly-set-line">
                <button
                  className="ly-set-choice"
                  type="button"
                  aria-label={'使用组合 ' + row.name}
                  disabled={!!problem}
                  onClick={() => select(row)}
                >
                  <span>
                    <b>{row.name}</b>
                    <small>{settings}</small>
                    <small>{channel}</small>
                    {problem && <small className="ly-set-issue">{problem}</small>}
                  </span>
                  {matched?.id === row.id ? (
                    <Check size={16} aria-label="当前组合" />
                  ) : (
                    <ChevronRight size={15} />
                  )}
                </button>
                <IconButton
                  label={'编辑组合 ' + row.name}
                  icon={Pencil}
                  size={15}
                  onClick={() => change({ original: row, name: row.name, replace: false })}
                />
              </div>
            ))}
            {!rows.length &&
              (list.length ? (
                <p className="footnote">没有匹配的组合</p>
              ) : (
                <div className="ly-set-empty">
                  <Bookmark size={20} />
                  <strong>记住常用的模型与技能</strong>
                  {ready && (
                    <section className="ly-set-summary">
                      <b>{now.settings}</b>
                      <span>{now.channel}</span>
                    </section>
                  )}
                </div>
              ))}
          </div>
          <p className="footnote">输入 / 加组合名可快速切换。保留当前草稿和项目权限。</p>
        </>
      )}
    </Modal>,
    document.body,
  )
}
