import { lazy, Suspense, useRef, useState, useEffect } from 'react'
import {
  ArrowRight,
  BookOpenCheck,
  ChevronRight,
  CloudDownload,
  Download,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Workflow,
} from 'lucide-react'
import { id, go, newChat, scope, toast, update, useData, useUI, warn } from '../core/app'
import { builtin, portableName, skillCommand, skillById, skillSearch } from '../core/skills'
import { outputFor } from '../guides/specialists'
import type { Skill } from '../core/types'
import { emptyPart, type WorkPlan } from '../plans/state'
import { platform } from '../platform'
import { useMedia } from './media'
import './skills-mobile.css'
import { SkillIcon, invokeSkill } from './Composer'
import { Confirm, Empty, Field, IconButton, Modal, Spinner, Row, errorCaption } from './primitives'
import { icons } from './navigation'
import { useMarket, install, loadCatalog } from '../catalog/market'
import { Bundles, bundleWords } from './SkillBundles'
import { PracticePanel, PracticeEditor, type PracticeAction, type PracticeForm } from './SkillPractice'
import TaskForm, { Shortcuts } from '../guides/TaskForm'
const FormLibrary = lazy(() => import('../guides/forms/Library'))

// A listing may have the same command as an independent personal skill.
// Resolve it to one installed record before offering destructive actions.
function installed(view: Skill, skills: Skill[]) {
  if (!view.source || builtin.some((item) => item.id === view.id)) return
  const matches = skills.filter((item) => item.id === view.id)
  if (matches.length !== 1) return
  const item = matches[0]
  if (item === view) return item
  if (view.source === 'catalog' && item.source === 'catalog' && view.version === item.version) return item
}

function personalCopy(skill: Skill): Skill {
  return {
    ...skill,
    id: portableName(skill).slice(0, 52) + '-' + id().slice(0, 6),
    name: skill.name + ' 副本',
    source: 'local',
    version: undefined,
  }
}

export function serializeSkill(s: Skill) {
  return [
    '---',
    'name: ' + portableName(s),
    'description: ' + JSON.stringify(s.description),
    'metadata:',
    '  lingyuan-title: ' + JSON.stringify(s.name),
    '  lingyuan-prompts: ' + JSON.stringify(s.examples),
    '  lingyuan-group: ' + JSON.stringify(s.group),
    '---',
    '',
    '# ' + s.name,
    '',
    s.system,
  ].join('\n')
}
async function parseSkill(file: File): Promise<Skill> {
  if (file.size > 400000) throw new Error('请选择小于 400 KB 的 Markdown 技能文件。')
  const { parse } = await import('yaml')
  const raw = (await file.text())
    .replace(/^\uFEFF/, '')
    .replaceAll('\r', '')
    .trim()
  const head = raw.match(/^---\s*\n([\s\S]*?)\n---[ \t]*\n/)
  const parsed = head ? parse(head[1], { maxAliasCount: 0, schema: 'core' }) : {}
  const meta = parsed?.metadata ?? {}
  const body = raw.slice(head?.[0].length ?? 0).trim()
  const title = body.match(/^#\s+([^\n]+)/)?.[1]
  const examples = Array.isArray(meta['lingyuan-prompts'])
    ? meta['lingyuan-prompts'].filter((s: unknown) => typeof s === 'string')
    : []
  const command = /^[a-z0-9_-]{1,60}$/.test(parsed?.name)
    ? String(parsed.name)
    : 'local-' + id().slice(0, 7)
  return {
    id: command,
    name: String(meta['lingyuan-title'] || title || parsed?.name || file.name.replace(/\.md$/i, '')),
    icon: 'star',
    accent: 'indigo',
    description: String(parsed?.description || ''),
    source: 'local',
    system: body.replace(/^#\s+[^\n]+\n/, '').trim(),
    group: String(meta['lingyuan-group'] || '个人'),
    examples,
  }
}
export function SkillEditor({
  initial,
  previous,
  close,
  done,
}: {
  initial: Skill
  previous?: string
  close: () => void
  done: (item: Skill) => void
}) {
  const [owner] = useState(scope)
  const [draft, setDraft] = useState(initial)
  const [examples, setExamples] = useState(initial.examples.join('\n'))
  const [problem, setProblem] = useState('')
  const patch = (v: Partial<Skill>) => setDraft({ ...draft, ...v })
  const save = () => {
    if (owner !== scope()) return setProblem('资料空间已切换，请重新打开技能。')
    if (
      previous &&
      (initial.id !== previous ||
        initial.source !== 'local' ||
        installed(initial, useData.getState().skills) !== initial)
    )
      return setProblem('原个人技能已变更或移除。请先保留所填内容，再重新打开技能。')
    const item = {
      ...draft,
      name: draft.name.trim(),
      description: draft.description.trim(),
      group: draft.group.trim() || '个人',
      examples: examples
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 8),
      source: 'local' as const,
      version: undefined,
      system: draft.system.trim(),
    }
    if (!item.name || !item.system) return setProblem('请填写技能名称和工作说明。')
    if (!/^[a-z0-9][a-z0-9-_]{0,59}$/.test(item.id))
      return setProblem('指令仅使用小写英文字母、数字、连字符或下划线。')
    if (item.id !== previous && skillById(item.id))
      return setProblem('这个指令已有技能在使用，请换一个指令。')
    if (item.system.length > 32000) return setProblem('请将工作说明精简到 32000 字以内。')
    const changed = previous && previous !== item.id
    const renamePlan = <T extends WorkPlan>(plan: T): T => {
      if (!changed || !plan.steps.some((s) => s.role === previous)) return plan
      return {
        ...plan,
        updated: Math.max(plan.updated + 1, Date.now()),
        steps: plan.steps.map((s) => (s.role === previous ? { ...s, role: item.id } : s)),
      }
    }
    const rename = (steps: import('../core/types').WorkflowStep[], from = 0) =>
      steps.map((step, i) =>
        i >= from && step.role === previous ? { ...step, role: item.id, title: item.name } : step,
      )
    update((s) => ({
      skills: [item, ...s.skills.filter((v) => !previous || v !== initial)],
      taskForms: previous
        ? s.taskForms.map((t) => (t.role === previous ? { ...t, role: item.id, roleName: item.name } : t))
        : s.taskForms,
      favorites: s.favorites.map((v) => (v === previous ? item.id : v)),
      flows: changed ? s.flows.map((f) => ({ ...f, steps: rename(f.steps) })) : s.flows,
      planTemplates: changed ? s.planTemplates?.map(renamePlan) : s.planTemplates,
      workflowRuns: changed
        ? s.workflowRuns.map((r) =>
            r.flow.steps.some((step, i) => i >= r.outputs.length && step.role === previous)
              ? { ...r, flow: { ...r.flow, steps: rename(r.flow.steps, r.outputs.length) } }
              : r,
          )
        : s.workflowRuns,
      threads: changed
        ? s.threads.map((t) => {
            if (t.origin) return t
            const inherited = t.skill === previous
            if (!inherited && !t.entries.some((e) => e.plan?.steps.some((step) => step.role === previous)))
              return t
            const entries = t.entries.map((e) => {
              if (!e.plan) return e
              const plan = renamePlan(e.plan)
              return plan === e.plan ? e : { ...e, plan }
            })
            return {
              ...t,
              entries,
              skill: inherited ? item.id : t.skill,
              updated: Math.max(t.updated + 1, Date.now()),
            }
          })
        : s.threads,
    }))
    done(item)
    toast('技能已保存，输入 /' + item.id + ' 即可使用')
  }
  return (
    <Modal
      title={previous ? '编辑技能' : '添加个人技能'}
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={save}>
            保存技能
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="field-pair">
          <Field label="技能名称">
            <input
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="例如，报告校对员"
              maxLength={48}
            />
          </Field>
          <Field label="快捷指令">
            <input
              value={draft.id}
              onChange={(e) => patch({ id: e.target.value.toLowerCase().replace(/^\//, '') })}
              maxLength={60}
            />
          </Field>
        </div>
        <Field label="介绍">
          <input
            value={draft.description}
            onChange={(e) => patch({ description: e.target.value })}
            maxLength={200}
            placeholder="适合做什么？"
          />
        </Field>
        <Field label="工作说明" hint="导入后请核对内容。技能只提供指令，不会自行执行脚本。">
          <textarea
            rows={7}
            value={draft.system}
            onChange={(e) => patch({ system: e.target.value })}
            placeholder="写明目标、处理方法、交付格式和需要保留的信息。"
          />
        </Field>
        <Field label="常用提问，每行一条">
          <textarea
            rows={3}
            value={examples}
            onChange={(e) => setExamples(e.target.value)}
            placeholder="基于我的资料，检查所有数字是否前后一致。"
          />
        </Field>
        {errorCaption(problem)}
      </div>
    </Modal>
  )
}
const newSkill = (): Skill => ({
  id: 'my-' + id().slice(0, 6),
  name: '',
  group: '个人',
  system: '',
  examples: [],
  icon: 'star',
  description: '',
  accent: 'indigo',
  source: 'local',
})
const PlanEditor = lazy(() => import('../plans/Editor'))
export default function Skills() {
  const compact = useMedia('(max-width: 760px)')
  const [brief, prepare] = useState<Skill>()
  const [exerciseForm, setExerciseForm] = useState<PracticeForm>()
  const [plan, createPlan] = useState<WorkPlan>()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('全部')
  const [tab, setTab] = useState(useUI.getState().focusForm ? '任务模板' : '发现')
  const forms = tab === '任务模板'
  const focusForm = useUI((s) => s.focusForm)
  useEffect(() => {
    if (focusForm) setTab('任务模板')
  }, [focusForm])
  const [pick, setPick] = useState<Skill | undefined>(() => skillById(useUI.getState().focusSkill))
  const [editing, setEditing] = useState<{ skill: Skill; previous?: string }>()
  const [removing, confirm] = useState<{ view: Skill; target: Skill; owner: string }>()
  const favorite = useData((s) => s.favorites)
  const personal = useData((s) => s.skills)
  const target = pick && installed(pick, personal)
  const select = (skill?: Skill) => {
    confirm(undefined)
    setPick(skill)
  }
  const remove = () => {
    if (!removing || removing.view !== pick) return
    const { target, owner, view } = removing
    let removed = false
    update((s) => {
      if (scope() !== owner || installed(view, s.skills) !== target) return s
      removed = true
      return {
        skills: s.skills.filter((item) => item !== target),
        taskForms: s.taskForms.map((t) => (t.role === target.id ? { ...t, role: '' } : t)),
        favorites: s.favorites.filter((command) => command !== target.id),
      }
    })
    select()
    if (!removed) toast('技能已变更，请重新打开后核对。此次未移除任何技能。', 'alert')
  }
  const { catalog, busy, error } = useMarket()
  useEffect(() => {
    if (pick?.source === 'catalog' && !catalog) void loadCatalog()
  }, [pick, catalog])
  const lesson = (s: Skill) => {
    const exercise = s.source === 'catalog' && catalog?.practice.get(s.id)
    return exercise && exercise.version === s.version ? exercise : undefined
  }
  const activeLesson = pick && lesson(pick)
  const online = tab === '灵元精选'
  const discover = tab === '发现'
  useEffect(() => {
    if (discover) void loadCatalog()
  }, [discover])
  const installedHere = [...builtin, ...personal]
  const localIds = new Set(installedHere.map((s) => s.id))
  const searchable = discover
    ? [...installedHere, ...(catalog?.skills || []).filter((s) => !localIds.has(s.id))]
    : online
      ? catalog?.skills || []
      : installedHere
  const total = discover && !query.trim() && group === '全部' ? installedHere : searchable
  const conflict = (s: Skill) => s.source === 'catalog' && skillById(s.id)?.source === 'local'
  const installable = (s: Skill) =>
    s.source === 'catalog' &&
    !conflict(s) &&
    (!skillById(s.id) || (skillById(s.id)?.version ?? 0) < (s.version ?? 0))
  const actionText = (s: Skill) =>
    conflict(s) ? '另存副本' : installable(s) ? (skillById(s.id) ? '更新并使用' : '安装并使用') : '使用'
  const handleSkill = (s: Skill, q?: string, onlyInstall = false) => {
    try {
      if (conflict(s)) {
        setEditing({ skill: personalCopy(s) })
        return
      }
      if (installable(s)) {
        const added = install(s)
        select()
        if (!onlyInstall) invokeSkill(added, q)
      } else if (s.source && !installed(s, useData.getState().skills)) {
        select()
        toast('技能已变更，请重新选择。', 'alert')
      } else invokeSkill(s, q)
    } catch (e) {
      warn(e)
    }
  }
  const startPractice = (action: PracticeAction) => {
    if (!pick || !activeLesson || conflict(pick)) return
    try {
      const role = installable(pick) ? install(pick) : installed(pick, useData.getState().skills)
      if (!role || role.source !== 'catalog' || role.version !== activeLesson.version)
        throw Error('技能已变更，请重新选择。')
      if (action === 'sample') {
        newChat(activeLesson.sample, { skillId: role.id, mode: 'chat' })
      } else {
        setExerciseForm({ role, action, exercise: activeLesson })
      }
    } catch (e) {
      warn(e)
    }
  }
  const exerciseCount = online ? catalog?.practice.size : 0
  const tags = ['全部', ...(exerciseCount ? ['带练习'] : []), ...new Set(searchable.map((s) => s.group))]
  const list = skillSearch(total, query, (s) =>
    [lesson(s)?.title, (online || discover) && s.source === 'catalog' ? bundleWords(s.id) : '']
      .filter(Boolean)
      .join(' '),
  ).filter(
    (v) =>
      (group === '全部' || (online && group === '带练习' ? !!lesson(v) : v.group === group)) &&
      (tab === '发现' ||
        online ||
        (tab === '我的技能' ? v.source === 'local' || v.source === 'catalog' : favorite.includes(v.id))),
  )
  const file = useRef<HTMLInputElement>(null)
  const toggle = (skill: Skill) =>
    update((s) => {
      if (skill.source && !installed(skill, s.skills)) return s
      return {
        favorites: s.favorites.includes(skill.id)
          ? s.favorites.filter((i) => i !== skill.id)
          : [skill.id, ...s.favorites],
      }
    })
  const upload = async (f?: File) => {
    if (!f) return
    const owner = scope()
    const incoming = await parseSkill(f)
    if (owner !== scope()) return
    if (skillById(incoming.id)) incoming.id = incoming.id.slice(0, 50) + '-' + id().slice(0, 5)
    setEditing({ skill: incoming })
  }
  const controls = !forms && (
    <div className="row ly-market-tools">
      <input
        type="file"
        hidden
        accept=".md,.markdown"
        ref={file}
        onChange={(e) => {
          void upload(e.target.files?.[0]).catch(warn)
          e.target.value = ''
        }}
      />
      <button className="btn sm" onClick={() => file.current?.click()}>
        <Upload size={15} />
        导入技能
      </button>
      <button className="btn primary sm" onClick={() => setEditing({ skill: newSkill() })}>
        <Plus size={15} />
        新建
      </button>
    </div>
  )
  return (
    <div className="page-scroll">
      <div className="page-wrap skill-hall">
        <div className="hero-banner skills-art">
          <div>
            <small>LINGYUAN SKILLS</small>
            <h1>技能市场</h1>
            {compact && !forms ? controls : null}
            <button aria-label="组合为工作流" onClick={() => go('workflow')}>
              <Workflow size={16} />
              {compact ? '工作流' : '组合为工作流'}
              {!compact && <ChevronRight size={15} />}
            </button>
          </div>
        </div>
        <div className="row spread wrap">
          <div className="switch-tabs">
            {['发现', '任务模板', '灵元精选', '已收藏', '我的技能'].map((v) => (
              <button
                key={v}
                data-active={v === tab}
                onClick={() => {
                  setTab(v)
                  useUI.setState({ focusForm: undefined })
                  setGroup('全部')
                  setQuery('')
                  if (v === '灵元精选') void loadCatalog()
                }}
              >
                {v}
              </button>
            ))}
          </div>
          {!compact && controls}
        </div>
        {forms ? (
          <Suspense fallback={<Spinner />}>
            <FormLibrary />
          </Suspense>
        ) : (
          <>
            <div className="row spread wrap skill-filters">
              {compact ? (
                <select
                  aria-label="筛选技能类别"
                  className="input ly-market-group"
                  value={group}
                  onChange={(event) => setGroup(event.target.value)}
                >
                  {tags.map((name) => (
                    <option key={name} value={name}>
                      {name === '全部' ? '全部分类' : name === '带练习' ? name + ' ' + exerciseCount : name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="categories">
                  {tags.map((t) => (
                    <button
                      data-active={group === t}
                      aria-pressed={group === t}
                      key={t}
                      onClick={() => setGroup(t)}
                    >
                      {online && t === '带练习' ? t + ' ' + exerciseCount : t}
                    </button>
                  ))}
                </div>
              )}
              <div className="search-box">
                <Search size={16} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="搜索技能市场"
                  placeholder={'搜索 ' + searchable.length + ' 个技能'}
                />
              </div>
            </div>
            {tab === '发现' && group === '全部' && !query.trim() && (
              <details className="ly-market-extra">
                <summary>快速填写任务单</summary>
                <Shortcuts open={prepare} />
              </details>
            )}
            {online && (
              <>
                <div className="section-line">
                  <span>
                    {catalog ? '已验证来源 · ' + catalog.skills.length + ' 个扩展技能' : '按需安装额外技能'}
                    {busy && <Spinner />}
                  </span>
                  <button className="text-btn" disabled={busy} onClick={() => void loadCatalog(true)}>
                    <CloudDownload size={16} />
                    检查更新
                  </button>
                </div>
                {errorCaption(error)}
                {catalog && group === '全部' && !query.trim() && (
                  <details className="ly-market-extra">
                    <summary>按专题批量安装</summary>
                    <Bundles catalog={catalog.skills} />
                  </details>
                )}
              </>
            )}
            {(online || discover) && catalog && group === '全部' && !!query.trim() && (
              <Bundles
                key={query}
                catalog={catalog.skills}
                matching={new Map(list.filter((s) => s.source === 'catalog').map((s, i) => [s.id, i]))}
              />
            )}
            <div className="skill-grid">
              {list.map((s) => (
                <article key={s.id} className="skill-card">
                  <button className="skill-main" onClick={() => select(s)}>
                    <SkillIcon skill={s} size={23} />
                    <strong>{s.name}</strong>
                    <small>{s.description}</small>
                    {online && group === '带练习' && lesson(s) && (
                      <span className="ly-practice-checkpoint">
                        <BookOpenCheck size={14} /> {lesson(s)?.title}
                      </span>
                    )}
                  </button>
                  {!installable(s) && !conflict(s) && (
                    <IconButton
                      icon={Star}
                      size={17}
                      active={favorite.includes(s.id)}
                      extra="favorite"
                      label={favorite.includes(s.id) ? '取消收藏' : '收藏'}
                      onClick={() => toggle(s)}
                    />
                  )}
                  <div className="row spread">
                    <span className="muted">
                      {s.group} ·{' '}
                      {s.source === 'local'
                        ? '个人'
                        : s.source === 'catalog'
                          ? conflict(s)
                            ? '指令重名'
                            : installable(s)
                              ? '精选 v' + s.version
                              : '已安装'
                          : '内置'}
                    </span>
                    {!installable(s) && !conflict(s) && (
                      <button className="text-btn ly-brief-start" onClick={() => prepare(s)}>
                        填任务单
                      </button>
                    )}
                    <button className="text-btn" onClick={() => handleSkill(s)}>
                      {actionText(s)}
                      {installable(s) ? <CloudDownload size={15} /> : <ArrowRight size={14} />}
                    </button>
                  </div>
                </article>
              ))}
            </div>
            {!list.length && (!online || !busy) && (
              <Empty
                icon={Sparkles}
                title={tab === '已收藏' ? '点击星号收藏常用技能' : '没有匹配的技能'}
                action={
                  <button
                    className="btn"
                    onClick={() => {
                      setQuery('')
                      setGroup('全部')
                      setTab('发现')
                    }}
                  >
                    查看全部
                  </button>
                }
              />
            )}
          </>
        )}
        {brief && <TaskForm skill={brief} close={() => prepare(undefined)} />}
        {plan && (
          <Suspense fallback={<Spinner />}>
            <PlanEditor initial={plan} fromFlow="skill" close={() => createPlan(undefined)} />
          </Suspense>
        )}
        {exerciseForm && (
          <PracticeEditor
            task={exerciseForm}
            close={() => setExerciseForm(undefined)}
            edit={() => setExerciseForm({ ...exerciseForm, action: 'save' })}
          />
        )}
        {pick && !editing && !plan && !brief && !exerciseForm && (
          <Modal
            title={pick.name}
            hint={'/' + skillCommand(pick) + ' · ' + pick.group}
            close={() => select()}
            foot={
              <>
                {!installable(pick) && !conflict(pick) && (
                  <IconButton
                    icon={Star}
                    label="收藏"
                    active={favorite.includes(pick.id)}
                    onClick={() => toggle(pick)}
                  />
                )}
                <IconButton
                  icon={Download}
                  label="导出技能"
                  onClick={() =>
                    void platform
                      .saveFile(
                        portableName(pick) + '-SKILL.md',
                        'text/markdown',
                        new TextEncoder().encode(serializeSkill(pick)),
                      )
                      .catch(warn)
                  }
                />
                {target && !installable(pick) && (
                  <IconButton
                    label="移除"
                    icon={Trash2}
                    onClick={() => confirm({ view: pick, target, owner: scope() })}
                  />
                )}
                <button
                  className="btn"
                  onClick={() =>
                    setEditing(
                      pick.source === 'local'
                        ? { skill: pick, previous: pick.id }
                        : { skill: personalCopy(pick) },
                    )
                  }
                >
                  {pick.source === 'local' ? '编辑' : '创建副本'}
                </button>
                <button className="btn primary" onClick={() => handleSkill(pick)}>
                  {actionText(pick)}
                </button>
              </>
            }
          >
            <div className="row">
              <SkillIcon skill={pick} size={23} />
              <p>{pick.description}</p>
            </div>
            {installable(pick) && (
              <button className="text-btn" onClick={() => handleSkill(pick, undefined, true)}>
                <CloudDownload size={15} />
                {skillById(pick.id) ? '仅更新' : '仅安装'}，留在技能市场
              </button>
            )}
            {conflict(pick) && (
              <p className="footnote">当前账号已有同名个人指令。可先保存独立副本，不会改动个人技能。</p>
            )}
            {activeLesson && !conflict(pick) && (
              <details className="fold">
                <summary>练习与材料</summary>
                <PracticePanel
                  key={pick.id}
                  exercise={activeLesson}
                  before={installable(pick) ? (skillById(pick.id) ? '更新并' : '安装并') : ''}
                  act={startPractice}
                />
              </details>
            )}
            {[
              'translate',
              'paper-glossary',
              'sentence-lab',
              'translation-review',
              'bilingual-abstract',
              'reading-seminar',
            ].includes(pick.id) && (
              <div className="group-list">
                <Row
                  title="打开双语精读"
                  icon={icons.globe}
                  note="选取页码与段落，建立中英文术语表"
                  onClick={() => go('bilingual')}
                />
              </div>
            )}
            {['_ly_card-coach', '_ly_oral-exam', 'tutor', 'calendar-study'].includes(pick.id) && (
              <div className="group-list">
                <Row
                  title="打开学习卡片"
                  icon={icons.graduation}
                  note="从已有原文做填空，练习并安排复习"
                  onClick={() => go('study')}
                />
              </div>
            )}
            {['_ly_interview-coding', 'meeting'].includes(pick.id) && (
              <div className="group-list">
                <Row
                  title="打开录音整理"
                  icon={icons.books}
                  note="离线转写、回听和校对，再选原句"
                  onClick={() => go('listen')}
                />
              </div>
            )}
            {['_ly_survey-audit', 'statistics', 'survey'].includes(pick.id) && (
              <div className="group-list">
                <Row
                  title="打开 Python 实验室"
                  icon={icons.chart}
                  note="在本机运行表格分析并检查数值"
                  onClick={() => go('python')}
                />
              </div>
            )}
            {pick.id === 'research-team' && (
              <div className="group-list">
                <Row
                  title="让多个科研角色并行处理"
                  icon={icons.microscope}
                  note="单独配置各角色和模型，确认后按路调用"
                  onClick={() =>
                    go('team', { teamRequest: { id: id(), mode: 'roles', preset: 'research' } })
                  }
                />
              </div>
            )}
            {[
              'game-modeler',
              '_ly_scene-builder',
              '_ly_assembly-guide',
              'motion-script',
              'pivot-guide',
              'clip-coach',
              'game-motion-review',
              'game-prop-sheet',
              'mesh-delivery',
            ].includes(pick.id) && (
              <div className="group-list">
                <Row
                  title="打开 3D 创作工坊"
                  icon={icons.box}
                  note="调整部件、颜色与灯光，导出模型"
                  onClick={() => go('creative')}
                />
              </div>
            )}
            {!installable(pick) && !conflict(pick) && (
              <div className="group-list">
                <Row
                  title="填写任务单"
                  icon={icons.list}
                  note="选材料和交付格式，再放入草稿或做成计划"
                  onClick={() => prepare(pick)}
                />
                <Row
                  title="用技能创建计划"
                  icon={Workflow}
                  note="为不同步骤分配技能，核对后再执行"
                  onClick={() =>
                    createPlan({
                      title: pick.name + ' · 工作计划',
                      goal: '',
                      createdBy: 'user',
                      updated: Date.now(),
                      steps: [
                        {
                          ...emptyPart(),
                          title: pick.name,
                          role: pick.id,
                          product: outputFor(pick.id),
                          task: pick.description || pick.examples[0] || '',
                        },
                      ],
                    })
                  }
                />
              </div>
            )}
            {pick.examples.length > 0 && (
              <details className="fold">
                <summary>示例问法</summary>
                <div className="group-list">
                  {pick.examples.map((ex, i) => (
                    <Row key={i} title={ex} onClick={() => handleSkill(pick, ex)} />
                  ))}
                </div>
              </details>
            )}
            <details className="fold">
              <summary>查看完整指令</summary>
              <div>{pick.system}</div>
            </details>
            {removing?.view === pick && (
              <Confirm
                title="移除此技能？"
                action="移除"
                danger
                close={() => confirm(undefined)}
                confirm={remove}
              >
                <p>
                  {removing.target.source === 'local' ? '个人技能' : '灵元精选'} · {removing.target.name}
                  （/{removing.target.id}）
                </p>
                原有对话保留在本机。引用它的任务模板会保留，使用前需要重新选择技能。
              </Confirm>
            )}
          </Modal>
        )}
        {editing && (
          <SkillEditor
            initial={editing.skill}
            previous={editing.previous}
            close={() => setEditing(undefined)}
            done={(item) => {
              setEditing(undefined)
              select(item)
            }}
          />
        )}
      </div>
    </div>
  )
}
