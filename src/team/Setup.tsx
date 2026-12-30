import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Braces,
  ChevronDown,
  Languages,
  Layers3,
  Microscope,
  Palette,
  Plus,
  Scale,
  SlidersHorizontal,
  UsersRound,
  X,
} from 'lucide-react'
import { id, show, useData } from '../core/app'
import { skillById } from '../core/skills'
import type { Attachment, Binding } from '../core/types'
import MemberEffort from './MemberEffort'
import type { Thinking } from '../engine'
import { IconButton, Modal } from '../ui/primitives'
import { Badge, BindingPicker, Materials, SkillPicker } from './inputs'
import { letters, presets, roster } from './presets'
import { destination } from './plans'
import type { TeamMember, TeamMode, TeamPreset, TeamRecord } from './contracts'
import type { Desk } from './session'

const icons = {
  research: Microscope,
  design: Palette,
  delivery: Braces,
  office: Layers3,
  bilingual: Languages,
}
const thoughts: Record<Thinking, string> = {
  auto: '跟随模型',
  off: '关闭',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '更高',
  max: '最高',
}
type Props = { doc: TeamRecord; desk: Desk; view: (file: Attachment) => void; review: () => void }
function RoleDialog({
  member,
  save,
  close,
}: {
  member: TeamMember
  save: (value: TeamMember) => void
  close: () => void
}) {
  const [draft, set] = useState(member)
  const skill = skillById(draft.skill)
  return (
    <Modal
      title="调整角色"
      hint="每位成员只能看到自己的分工与本次共享的材料。"
      close={close}
      extra="lyt-modal"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!draft.name.trim()}
            onClick={() => {
              save(draft)
              close()
            }}
          >
            应用分工
          </button>
        </>
      }
    >
      <div className="form-stack">
        <label className="field">
          <span>角色名称</span>
          <input
            value={draft.name}
            maxLength={38}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
        </label>
        <div className="field">
          <span>关联技能</span>
          <SkillPicker
            label="成员技能"
            value={draft.skill}
            change={(value) => set({ ...draft, skill: value })}
          />
          {skill && <small>{skill.description}</small>}
        </div>
        <label className="field">
          <span>本轮侧重点</span>
          <textarea
            rows={4}
            value={draft.focus}
            maxLength={2000}
            placeholder="说明这个角色要解决的问题和交付格式"
            onChange={(e) => set({ ...draft, focus: e.target.value })}
          />
        </label>
        {skill && (
          <details>
            <summary>查看技能原文</summary>
            <pre className="lyt-source">{skill.system}</pre>
          </details>
        )}
      </div>
    </Modal>
  )
}
function Preferences({ doc, desk, close }: Pick<Props, 'doc' | 'desk'> & { close: () => void }) {
  const [maxTokens, limit] = useState(doc.maxTokens)
  const [thinking, choose] = useState(doc.thinking)
  return (
    <Modal
      title="生成设置"
      extra="lyt-modal"
      close={close}
      small
      hint="同一问题下的成员、追问与综合使用一致的参数。"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            onClick={() => {
              desk.edit({ maxTokens, thinking })
              close()
            }}
          >
            应用设置
          </button>
        </>
      }
    >
      <div className="form-stack">
        <label className="field">
          <span>每次请求输出上限</span>
          <select value={maxTokens} onChange={(e) => limit(Number(e.target.value))}>
            {[2048, 4096, 8192, 16384].map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString()} Token
              </option>
            ))}
          </select>
          <small>推理模型可能将思考计入输出，实际限制由服务商决定。</small>
        </label>
        <label className="field">
          <span>思考强度</span>
          <select value={thinking} onChange={(event) => choose(event.target.value as Thinking)}>
            {Object.entries(thoughts).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <small>不同模型支持的强度不同。不确定时建议跟随模型。</small>
        </label>
      </div>
    </Modal>
  )
}
function Channel({ binding }: { binding?: Binding }) {
  if (!binding) return <small>请选择可用的方案</small>
  return (
    <small title={binding.route.model}>
      {destination(binding.route)} · {binding.route.protocol}
    </small>
  )
}

export function Setup({ doc, desk, view, review }: Props) {
  const bindings = useData((state) => state.bindings)
  const active = useData((state) => state.activeBinding)
  useData((state) => state.skills)
  const [role, adjust] = useState<TeamMember>()
  const [settings, configure] = useState(false)
  const models = doc.mode === 'models'
  const used = doc.members.map((member) => member.binding || active)
  const conflict = models && new Set(used).size !== doc.members.length
  const plan = (member: TeamMember) => bindings.find((item) => item.id === (member.binding || active))
  const ready = doc.members.every((row) => !!plan(row))
  function preset(id: TeamPreset, mode: TeamMode = 'roles') {
    if (id === doc.preset && mode === doc.mode) return
    desk.edit({ preset: id, mode, members: roster(id, mode) })
  }
  function edit(row: TeamMember) {
    desk.edit({ members: doc.members.map((item) => (item.id === row.id ? row : item)) })
  }
  function add() {
    const next: TeamMember = {
      id: id(),
      name: '独立评审',
      focus: '',
      skill: '',
      binding: models
        ? (bindings.find((row) => !used.includes(row.id))?.id ?? '')
        : (doc.members[0]?.binding ?? ''),
    }
    if (models) desk.edit({ members: [...doc.members, next] })
    else adjust(next)
  }
  const freshRole = role && !doc.members.some((row) => row.id === role.id)
  const choices = Object.keys(presets) as TeamPreset[]
  return (
    <section className="lyt-setup">
      <div className="lyt-setup-inner">
        <div className="lyt-intro">
          <div className="lyt-modes">
            <button aria-pressed={!models} onClick={() => preset(doc.preset)}>
              <UsersRound size={16} />
              按角色协作
            </button>
            <button aria-pressed={models} onClick={() => preset(doc.preset, 'models')}>
              <Scale size={16} />
              对比模型
            </button>
          </div>
          <button className="lyt-muted-btn" onClick={() => configure(true)} title="生成设置">
            <SlidersHorizontal size={15} />
            <span>{doc.maxTokens.toLocaleString()} Token / 路</span>
          </button>
        </div>
        <div className="lyt-composer">
          <textarea
            aria-label="共同问题"
            rows={4}
            maxLength={24000}
            data-team-prompt=""
            value={doc.prompt}
            onChange={(e) => desk.edit({ prompt: e.target.value })}
            placeholder={
              models
                ? '输入同一个问题，比较各个模型在相同条件下的回答…'
                : '写下要解决的问题、目标读者和你希望得到的交付物…'
            }
          />
          <div>
            <Materials doc={doc} edit={desk} view={view} />
            {!doc.prompt.trim() ? (
              <button
                className="text-btn"
                onClick={() => desk.edit({ prompt: presets[doc.preset].example })}
              >
                填入示例
              </button>
            ) : (
              <small>{doc.prompt.length.toLocaleString()} 字</small>
            )}
          </div>
        </div>
        <div className="lyt-section-heading">
          <h3>{models ? '选择模型' : '安排分工'}</h3>
          <span className="lyt-counter">{doc.members.length}/4</span>
          <button className="lyt-text" onClick={() => show({ activeDialog: 'route' })}>
            模型方案 <ArrowUpRight size={14} />
          </button>
        </div>
        {models ? (
          <div className="lyt-shared-skill">
            <SkillPicker
              label="统一使用技能"
              value={doc.sharedSkill}
              change={(value) => desk.edit({ sharedSkill: value })}
            />
            <span>各路使用相同问题、材料和技能。可不指定技能，直接对照回答。</span>
          </div>
        ) : (
          <div className="lyt-presets">
            {choices.map((key) => {
              const Icon = icons[key]
              return (
                <button
                  key={key}
                  data-team-preset={key}
                  aria-pressed={doc.preset === key}
                  onClick={() => preset(key)}
                >
                  <Icon size={15} />
                  {presets[key].title}
                </button>
              )
            })}
          </div>
        )}
        <div className="lyt-roster">
          {doc.members.map((member, index) => {
            const selected = plan(member)
            const skill = skillById(member.skill)
            return (
              <div className="lyt-person" key={member.id}>
                <Badge index={index} />
                {models ? (
                  <div className="lyt-role">
                    <strong>{selected?.route.model || '待选择'}</strong>
                    <Channel binding={selected} />
                  </div>
                ) : (
                  <button
                    className="lyt-role"
                    title="调整角色名称、技能和侧重点"
                    onClick={() => adjust(member)}
                  >
                    <strong>
                      {member.name}
                      <ChevronDown size={13} />
                    </strong>
                    <small>{member.focus || skill?.description || '调整角色与技能'}</small>
                  </button>
                )}
                <div className="lyt-pick">
                  <BindingPicker
                    label={letters[index] + ' 的模型方案'}
                    value={member.binding}
                    change={(value) => edit({ ...member, binding: value, effort: undefined })}
                    omit={models ? used.filter((_, i) => i !== index) : []}
                  />
                  {selected && (
                    <MemberEffort
                      label={letters[index]}
                      route={selected.route}
                      value={member.effort}
                      base={doc.thinking}
                      change={(effort) => edit({ ...member, effort })}
                    />
                  )}
                  {!models && selected && <Channel binding={selected} />}
                </div>
                <IconButton
                  icon={X}
                  label={'移除成员 ' + letters[index]}
                  size={14}
                  onClick={() => desk.edit({ members: doc.members.filter((row) => row.id !== member.id) })}
                  disabled={doc.members.length <= 2}
                />
              </div>
            )
          })}
          {doc.members.length < 4 && (
            <button
              className="lyt-more"
              onClick={add}
              disabled={models && bindings.length <= doc.members.length}
            >
              <Plus size={15} />
              {models ? '添加模型' : '添加角色'}
            </button>
          )}
        </div>
        {(conflict || !ready) && (
          <p className="lyt-need">
            {models && bindings.length < 2
              ? '模型对比需要至少两套方案。'
              : conflict
                ? '请为每一列选择不同的方案。'
                : '请先为每位成员选择可用的模型方案。'}
            <button className="text-btn" onClick={() => show({ activeDialog: 'route' })}>
              配置模型
            </button>
          </p>
        )}
        <div className="lyt-start">
          <div>
            <strong>{doc.members.length} 路独立回答</strong>
            <span>每路单独计费。仅接收上述材料，不自动合稿。</span>
          </div>
          <button
            className="btn primary"
            data-team-review=""
            disabled={!doc.prompt.trim() || !ready || conflict}
            onClick={review}
          >
            核对并开始 <ArrowRight size={16} />
          </button>
        </div>
      </div>
      {role && (
        <RoleDialog
          member={role}
          save={(member) => (freshRole ? desk.edit({ members: [...doc.members, member] }) : edit(member))}
          close={() => adjust(undefined)}
        />
      )}
      {settings && <Preferences doc={doc} desk={desk} close={() => configure(false)} />}
    </section>
  )
}
