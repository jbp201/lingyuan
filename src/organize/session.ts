import { safeError, scope } from '../core/app'
import { readData, writeData } from '../core/storage'
import { platform } from '../platform'
import {
  maxFiles,
  type Rule,
  type Profile,
  type Progress,
  type Job,
  type OrganizeRequest,
  type Override,
} from './contracts'
import { dropped, fromFiles, scan } from './files'
import { parseRule, preset, validate } from './rules'
import type { Setup } from './plan'

type Snapshot = {
  setup: Setup
  profiles: Profile[]
  progress?: Progress
  warning?: string
  notice?: string
  truncated?: string
}
const blank = (rule: Rule): Setup => ({
  files: [],
  rule,
  excluded: new Set(),
  preferred: new Map(),
  edits: new Map(),
})
export class OrganizeDesk {
  readonly owner: string
  readonly mobile =
    platform.kind === 'android' ||
    (platform.kind === 'browser' && matchMedia('(pointer: coarse)').matches && innerWidth <= 760)
  #state: Snapshot = { setup: blank(preset('attachments')), profiles: [] }
  #watch = new Set<() => void>()
  #controller?: AbortController
  #disposed = false
  #profileKey: string
  #ready?: Promise<void>
  #last?: string
  #pending: OrganizeRequest[] = []
  constructor(owner: string) {
    this.owner = owner
    this.#profileKey = 'organize/v1/' + encodeURIComponent(owner) + '/rules'
  }
  live = () => !this.#disposed && scope() === this.owner
  get = () => this.#state
  subscribe = (listener: () => void) => {
    this.#watch.add(listener)
    return () => {
      this.#watch.delete(listener)
    }
  }
  #set(fields: Partial<Snapshot>) {
    if (!this.live()) return
    this.#state = { ...this.#state, ...fields }
    for (const handler of this.#watch) handler()
  }
  notify = (notice?: string) => this.#set({ notice, warning: undefined })
  warn = (reason?: unknown) =>
    this.#set({ warning: reason ? safeError(reason) : undefined, notice: undefined })
  ready() {
    this.#ready ??= readData<Profile[]>(this.#profileKey, [])
      .then((profiles) => this.#set({ profiles }))
      .catch((error) => {
        this.#ready = undefined
        throw error
      })
    return this.#ready
  }
  async saveProfile(name: string) {
    await this.ready()
    const rule = this.#state.setup.rule
    validate(rule)
    const value = name.trim()
    if (!value || value.length > 36) throw new Error('请使用 1 到 36 个字符的规则名称。')
    const saved = this.#state.profiles
    if (saved.some((item) => item.name === value)) throw new Error('此名称已使用，请换一个名称。')
    if (saved.length >= 30) throw new Error('已保存 30 条规则，请先移除不再使用的规则。')
    const profiles = [{ id: crypto.randomUUID(), name: value, rule }, ...saved]
    if (!this.live()) throw new Error('账号已切换。')
    await writeData(this.#profileKey, profiles)
    this.#set({ profiles })
  }
  async forget(id: string) {
    if (!this.live()) return
    const profiles = this.#state.profiles.filter((row) => row.id !== id)
    await writeData(this.#profileKey, profiles)
    this.#set({ profiles })
  }
  configure(update: Partial<Setup>) {
    this.#set({ setup: { ...this.#state.setup, ...update }, warning: undefined, notice: undefined })
  }
  rule(patch: Partial<Rule>) {
    this.configure({ rule: { ...this.#state.setup.rule, ...patch } })
  }
  useRule(rule: Rule) {
    this.configure({ rule })
  }
  switchFiles(ids: string[], selected: boolean) {
    const excluded = new Set(this.#state.setup.excluded)
    for (const id of ids)
      if (selected) excluded.delete(id)
      else excluded.add(id)
    this.configure({ excluded })
  }
  customize(id: string, edit?: Override, prefer?: string) {
    const { setup } = this.#state
    const edits = new Map(setup.edits)
    const preferred = new Map(setup.preferred)
    const excluded = new Set(setup.excluded)
    if (edit) edits.set(id, edit)
    else edits.delete(id)
    if (prefer) {
      preferred.set(prefer, id)
      excluded.delete(id)
    }
    this.configure({ edits, preferred, excluded })
  }
  clear() {
    this.#set({
      setup: blank(this.#state.setup.rule),
      truncated: undefined,
      warning: undefined,
      notice: undefined,
    })
  }
  abort = () => this.#controller?.abort()
  async work<T>(label: string, action: (job: Job) => Promise<T>): Promise<T> {
    if (!this.live() || this.#controller) throw new Error('请等待当前操作结束。')
    const controller = (this.#controller = new AbortController())
    this.#set({ warning: undefined, notice: undefined, progress: { step: label, done: 0, count: 1 } })
    try {
      return await action({
        signal: controller.signal,
        progress: (value) => this.#set({ progress: value }),
      })
    } finally {
      this.#controller = undefined
      this.#set({ progress: undefined })
      const queued = this.#pending.shift()
      if (queued && this.live()) this.#request(queued)
    }
  }
  receive(request: OrganizeRequest) {
    if (request.id === this.#last || !this.live()) return
    this.#last = request.id
    if (this.#controller) this.#pending.push(request)
    else this.#request(request)
  }
  #request(request: OrganizeRequest) {
    try {
      if (request.rules) this.useRule(parseRule(request.rules))
      else if (request.preset) this.useRule(preset(request.preset))
      if (request.files?.length) void this.add(request.files, request.source !== 'shared')
    } catch (error) {
      this.warn(error)
    }
  }
  async add(input: File[] | DataTransfer, known = true) {
    const current = this.#state.setup.files
    if (current.length >= maxFiles) {
      this.warn('整理区已满，请先导出清单并清空本批。')
      return
    }
    try {
      await this.work('正在读取所选文件', async (job) => {
        const remaining = maxFiles - current.length
        const added = Array.isArray(input)
          ? fromFiles(input, known, remaining)
          : await dropped(input, remaining, job)
        job.signal.throwIfAborted()
        if (!added.items.length) throw new Error('没有找到可读取的文件。')
        const files = await scan([...current, ...added.items], job, this.mobile)
        this.configure({ files })
        this.#set({ truncated: added.warning || this.#state.truncated })
      })
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError')
        this.notify('本次添加已停止，原列表保持不变。')
      else this.warn(reason)
    }
  }
  dispose() {
    this.#disposed = true
    this.abort()
    this.#pending = []
    this.#state = { setup: blank(preset('attachments')), profiles: [] }
    this.#watch.clear()
  }
}
let current: OrganizeDesk | undefined
export function workspaceFor(owner: string) {
  if (owner !== scope()) throw new Error('账号已切换。')
  if (!current || current.owner !== owner) {
    current?.dispose()
    current = new OrganizeDesk(owner)
  }
  return current
}
function clear() {
  current?.dispose()
  current = undefined
}
window.addEventListener('lingyuan:scope-leave', clear)
window.addEventListener('lingyuan:sign-out', clear)
