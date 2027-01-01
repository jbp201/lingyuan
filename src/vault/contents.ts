import type { Attachment, ChatEntry, Data, Flow, Note, Project, Skill, Thread } from '../core/types'
import { redactShare } from '../sync/wire'
import { readQuestions } from '../core/questions'
import { copyPlan, projectPlan, readPlan, readStepLink, remapStep } from '../plans/transfer'
import { stepSources, type WorkPlan } from '../plans/state'
import { selectionLimit, snapshotText, textLimit } from '../materials/text'
import { profiles } from '../guides/specialists'
import { decodePattern, type Pattern } from '../guides/forms/model'

export type Choices = {
  chats: boolean
  notes: boolean
  roles: boolean
  flows: boolean
  attachments: boolean
  preferences: boolean
  project?: string
  after?: number
}
export const defaultChoices = (): Choices => ({
  chats: true,
  notes: true,
  roles: true,
  flows: true,
  attachments: false,
  preferences: false,
})
export type Contents = {
  format: 'lingyuan.portable'
  v: 1
  uid: string
  created: number
  threads: Thread[]
  projects: Project[]
  notes: Note[]
  skills: Skill[]
  taskForms: Pattern[]
  favorites: string[]
  flows: Flow[]
  preferences: string | undefined
}

type Bag = Record<string, unknown>
const uid = () => crypto.randomUUID()
function invalid(): never {
  throw new Error('备份格式不完整或字段超出限制。请用原设备重新备份。')
}
function read(value: unknown): Bag {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : invalid()
}
function list<T>(value: unknown, limit: number, decode: (item: Bag) => T): T[] {
  if (!Array.isArray(value) || value.length > limit) return invalid()
  return value.map((v) => decode(read(v)))
}
function plain(value: unknown, max: number, optional = false): string {
  if (optional && value === undefined) return ''
  if (typeof value !== 'string' || value.length > max) return invalid()
  return redactShare(value)
}
function tags(value: unknown, max: number, len: number): string[] {
  if (!Array.isArray(value) || value.length > max) return invalid()
  return value.map((v) => plain(v, len))
}
const stamp = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v < 8640000000000000 ? v : invalid()
const ref = (v: unknown) => (v === undefined ? undefined : plain(v, 165))
const tag = (v: unknown) => (typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,59}$/.test(v) ? v : invalid())
const header = (r: Bag) => ({
  id: plain(r.id, 165),
  title: plain(r.title, 2048),
  created: stamp(r.created),
  updated: stamp(r.updated),
})
const noteLinks = (value: unknown) =>
  value === undefined ? undefined : tags(value, 30000, 175).filter((key) => key.startsWith('note:'))
function project(r: Bag): Project {
  const color =
    typeof r.color === 'string' &&
    ['indigo', 'teal', 'rose', 'blue', 'amber', 'violet', 'green'].includes(r.color)
      ? r.color
      : 'indigo'
  return {
    ...header(r),
    color,
    preset:
      r.preset === 'office' || r.preset === 'thesis' || r.preset === 'delivery' ? r.preset : undefined,
    starred: r.starred === true,
    linked: noteLinks(r.linked),
    pinnedSources: noteLinks(r.pinnedSources)?.slice(0, selectionLimit),
    hiddenResults: noteLinks(r.hiddenResults),
    goal: plain(r.goal, 100000),
    done: r.done === true,
    due: typeof r.due === 'string' && /^\d\d\d\d-\d\d-\d\d$/.test(r.due) ? r.due : undefined,
  }
}
function note(r: Bag): Note {
  return {
    ...header(r),
    project: ref(r.project),
    tags: tags(r.tags, 100, 300),
    content: plain(r.content, 16000000),
  }
}
function role(r: Bag): Skill {
  return {
    id: tag(r.id),
    name: plain(r.name, 240),
    description: plain(r.description, 4096),
    group: plain(r.group, 100),
    system: plain(r.system, 32000),
    examples: tags(r.examples, 16, 8000),
    icon: 'star',
    accent: 'indigo',
    source: 'local',
  }
}
function flow(r: Bag): Flow {
  return {
    id: plain(r.id, 165),
    title: plain(r.title, 240),
    description: plain(r.description, 8192, true),
    steps: list(r.steps, 100, (s) => ({
      id: uid(),
      role: typeof s.role === 'string' && profiles.has(s.role) ? s.role : tag(s.role),
      title: plain(s.title, 240),
      task: plain(s.task, 60000),
    })),
  }
}
function attachment(r: Bag): Attachment {
  const body = plain(r.text, 8000000, true)
  const image = r.image
  if (
    image !== undefined &&
    (typeof image !== 'string' ||
      image.length > 11200000 ||
      !/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+={0,2}$/i.test(image))
  )
    return invalid()
  if (!body && !image) return invalid()
  return {
    id: uid(),
    name: plain(r.name, 512),
    kind: image ? 'image' : 'file',
    reuse: r.reuse !== false,
    excerpt: r.excerpt === true,
    size: image ? Math.floor(image.length * 0.75) : new Blob([body]).size,
    text: body || undefined,
    image: typeof image === 'string' ? image : undefined,
  }
}
// Shared plans contain counts only. An explicitly selected attachment backup
// can additionally carry the text and its per-step selection, with fresh IDs.
function readStoredPlan(value: unknown, attachments: boolean) {
  const plan = readPlan(value as WorkPlan | undefined, redactShare)
  if (!plan || !attachments) return plan
  const raw = read(value)
  if (raw.materials === undefined) return plan
  const ids = new Map<string, string>()
  const materials = list(raw.materials, selectionLimit, (f) => {
    const old = plain(f.id, 165)
    if (!old || ids.has(old)) return invalid()
    const text = plain(f.text, textLimit + 150)
    if (!text.trim()) return invalid()
    const item = snapshotText({
      id: '',
      name: plain(f.name, 512),
      text,
      kind: 'file',
      size: text.length,
      excerpt: f.excerpt === true,
    })
    ids.set(old, item.id)
    return item
  })
  const rawSteps = list(raw.steps, 10, (s) => s)
  const steps = plan.steps.map((s, i) => {
    const selected = rawSteps[i].sourceIds
    const sourceIds =
      selected === undefined
        ? undefined
        : tags(selected, selectionLimit, 165).map((key) => ids.get(key) ?? invalid())
    const count = sourceIds?.length ?? materials.length
    if (count && s.sourceCount !== count) return invalid()
    return { ...s, sourceIds, sourceCount: count || s.sourceCount }
  })
  return { ...plan, steps, materials }
}
function encodeStoredPlan(original: WorkPlan, safe: WorkPlan | undefined, attachments: boolean) {
  if (!safe || !attachments || !original.materials?.length) return safe
  return {
    ...safe,
    materials: original.materials,
    steps: safe.steps.map((s, i) => ({ ...s, sourceIds: original.steps[i].sourceIds })),
  }
}
function withoutSources(plan?: WorkPlan) {
  if (!plan?.materials?.length) return plan
  return {
    ...plan,
    materials: undefined,
    steps: plan.steps.map((step) => ({
      ...step,
      sourceIds: undefined,
      sourceCount: stepSources(plan, step).length || step.sourceCount,
    })),
  }
}
function message(r: Bag, attachments: boolean): ChatEntry {
  if (r.role !== 'user' && r.role !== 'assistant') return invalid()
  return {
    id: uid(),
    role: r.role,
    at: stamp(r.at),
    ...((r.importedFrom === 'chatgpt' || r.importedFrom === 'deepseek') && {
      importedFrom: r.importedFrom,
      contextForeign: true as const,
    }),
    text: plain(r.text, 8000000),
    questions: r.role === 'assistant' ? readQuestions(r.questions, redactShare) : undefined,
    plan: readStoredPlan(r.plan, attachments),
    planStep: readStepLink(r.planStep as ChatEntry['planStep'], redactShare),
    mode: 'chat',
    state: r.role === 'assistant' ? (r.state === 'done' ? 'done' : 'stopped') : undefined,
    attachments:
      attachments && r.role === 'user' && r.attachments !== undefined
        ? list(
            Array.isArray(r.attachments) ? r.attachments.filter((item) => !item?.analysis) : r.attachments,
            10,
            attachment,
          )
        : undefined,
  }
}
function remapPlans(entries: ChatEntry[], ids: Map<string, string>) {
  return entries.map((m) => ({ ...m, plan: copyPlan(m.plan, ids), planStep: remapStep(m.planStep, ids) }))
}
function recoveredEntries(entries: ChatEntry[], attachments: boolean) {
  const ids = new Map(entries.map((m) => [m.id, uid()]))
  return remapPlans(
    entries.map((m) => ({
      ...m,
      id: ids.get(m.id)!,
      attachments: attachments ? m.attachments : undefined,
      plan: attachments ? m.plan : withoutSources(m.plan),
    })),
    ids,
  )
}
function thread(r: Bag, attachments: boolean): Thread {
  const ids = new Map<string, string>()
  const entries = list(r.entries, 50000, (m) => {
    const value = message(m, attachments)
    if (typeof m.id === 'string') ids.set(m.id, value.id)
    return value
  })
  return {
    ...header(r),
    entries: remapPlans(entries, ids),
    usePriorMaterials: r.usePriorMaterials !== false,
    historyRange: r.historyRange === 'recent' || r.historyRange === 'single' ? r.historyRange : undefined,
    project: ref(r.project),
    pinned: r.pinned === true,
    archived: r.archived === true,
    private: true,
    mode: 'chat',
  }
}
export function readContents(raw: unknown, attachments = true): Contents {
  const r = read(raw)
  if (
    r.format !== 'lingyuan.portable' ||
    r.v !== 1 ||
    typeof r.uid !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(r.uid)
  )
    return invalid()
  return {
    format: r.format,
    v: 1,
    uid: r.uid,
    created: stamp(r.created),
    projects: list(r.projects, 15000, project),
    notes: list(r.notes, 30000, note),
    threads: list(r.threads, 30000, (t) => thread(t, attachments)),
    skills: list(r.skills, 10000, role),
    taskForms: list(r.taskForms ?? [], 10000, (item) => decodePattern(item, redactShare)),
    flows: list(r.flows, 10000, flow),
    favorites: tags(r.favorites, 10000, 100),
    preferences: plain(r.preferences, 400000, true) || undefined,
  }
}
export function selected(data: Data, choose: Choices) {
  const eligible = (t: { project?: string; updated: number }) =>
    (!choose.project || t.project === choose.project) && (!choose.after || t.updated >= choose.after)
  const threads = choose.chats ? data.threads.filter((t) => !t.origin && eligible(t)) : []
  const notes = choose.notes ? data.notes.filter(eligible) : []
  const projects =
    choose.chats || choose.notes
      ? data.projects.filter((p) => !choose.project || p.id === choose.project)
      : []
  const skills = choose.roles ? data.skills : []
  const taskForms = choose.roles ? data.taskForms : []
  const flows = choose.flows ? data.flows : []
  const favorites = choose.roles ? data.favorites : []
  const preferences = choose.preferences
    ? [data.instructions, ...data.memories].filter(Boolean).join('\n\n')
    : undefined
  return { threads, notes, projects, skills, taskForms, flows, favorites, preferences }
}
export function makeContents(data: Data, choices: Choices) {
  const chosen = selected(data, choices)
  const noteKeys = new Set(chosen.notes.map((n) => 'note:' + n.id))
  const included = (key: string) => noteKeys.has(key)
  const raw = {
    format: 'lingyuan.portable',
    v: 1,
    uid: uid(),
    created: Date.now(),
    ...chosen,
    projects: chosen.projects.map((p) => ({
      ...p,
      linked: p.linked?.filter(included),
      pinnedSources: p.pinnedSources?.filter(included),
      hiddenResults: p.hiddenResults?.filter(included),
    })),
    threads: chosen.threads.map((t) => ({
      ...t,
      entries: t.entries.map((m) =>
        m.plan
          ? {
              ...m,
              plan: encodeStoredPlan(
                m.plan,
                projectPlan(t, m.id, m.plan, redactShare),
                choices.attachments,
              ),
            }
          : m,
      ),
    })),
  }
  return readContents(raw, choices.attachments)
}

export type Additions = Pick<
  Data,
  'projects' | 'notes' | 'threads' | 'flows' | 'skills' | 'taskForms' | 'favorites' | 'imports'
>
export function mergeContent(data: Data, c: Contents, builtins: Skill[], choices: Choices): Additions {
  if (data.imports.includes(c.uid)) throw new Error('这份备份已经导入过，未重复添加。')
  const known = new Set([...builtins, ...data.skills].map((s) => s.id))
  const official = new Set(builtins.map((s) => s.id))
  const skillMap = new Map<string, string>()
  const skills: Skill[] = []
  for (const skill of choices.roles ? c.skills : []) {
    if (skillMap.has(skill.id) || official.has(skill.id)) continue
    const same = data.skills.find((s) => s.id === skill.id && s.system === skill.system)
    const id = same?.id ?? (known.has(skill.id) ? 'restored-' + uid().slice(0, 10) : skill.id)
    known.add(id)
    skillMap.set(skill.id, id)
    if (!same) skills.push({ ...skill, id, source: 'local' })
  }
  const role = (id: string) => (official.has(id) ? id : skillMap.get(id))
  const favorites = choices.roles ? c.favorites.flatMap((id) => (role(id) ? [role(id)!] : [])) : []
  const taskForms = choices.roles
    ? c.taskForms.map((form) => ({
        ...form,
        id: uid(),
        role: role(form.role) || '',
        pinned: false,
      }))
    : []
  const projectMap = new Map<string, string>()
  const projects: Project[] = []
  for (const p of choices.notes || choices.chats ? c.projects : []) {
    const id = uid()
    projects.push({ ...p, id })
    projectMap.set(p.id, id)
  }
  const map = (old?: string) => (old ? projectMap.get(old) : undefined)
  const threads = choices.chats
    ? c.threads.map((t) => ({
        ...t,
        id: uid(),
        project: map(t.project),
        entries: recoveredEntries(t.entries, choices.attachments),
      }))
    : []
  const noteIds = new Map<string, string>()
  const notes = choices.notes
    ? c.notes.map((n) => {
        const id = uid()
        noteIds.set('note:' + n.id, 'note:' + id)
        return { ...n, id, project: map(n.project) }
      })
    : []
  // Never resolve references by title or a source device ID on the receiving device.
  const rebind = (key: string) => noteIds.get(key) ?? []
  for (const project of projects) {
    project.linked = project.linked?.flatMap(rebind)
    project.pinnedSources = project.pinnedSources?.flatMap(rebind)
    project.hiddenResults = project.hiddenResults?.flatMap(rebind)
  }
  if (choices.preferences && c.preferences)
    notes.push({
      id: uid(),
      title: '从备份导入的工作偏好',
      project: undefined,
      content: c.preferences,
      tags: ['迁移'],
      created: Date.now(),
      updated: Date.now(),
    })
  const flows = choices.flows
    ? c.flows.map((f) => ({
        ...f,
        id: uid(),
        steps: f.steps.map((s) => ({
          ...s,
          id: uid(),
          role: role(s.role) || 'unlinked-' + uid().slice(0, 8),
        })),
      }))
    : []
  return {
    projects: [...projects, ...data.projects],
    notes: [...notes, ...data.notes],
    threads: [...threads, ...data.threads],
    skills: [...skills, ...data.skills],
    taskForms: [...taskForms, ...data.taskForms],
    flows: [...flows, ...data.flows],
    favorites: Array.from(new Set([...data.favorites, ...favorites])),
    imports: [c.uid, ...data.imports].slice(0, 500),
  }
}
