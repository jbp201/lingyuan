import { readData, writeData } from '../core/storage'
import { decodeText } from '../studio/ingest'
import { readDelimited } from '../studio/sheets/delimited'
import type { PythonFile, PythonRequest, RunInput } from './contracts'
import { baseName, combine, dataset, errorText, exampleData, readTables, type Dataset } from './data'
import { demoScript, script } from './recipes'

export type Project = {
  id: string
  title: string
  code: string
  params: string
  standardOnly?: boolean
  stdin: string
  timeout: number
  tables: Dataset[]
  primary?: string
}
export type Card = { id: string; title: string; updated: number; size: number; tables: number }
export type SaveState = 'new' | 'dirty' | 'saving' | 'saved' | 'error'
interface Snapshot {
  project?: Project
  status: SaveState
  busy: boolean
  warning?: string
}
interface Stored extends Omit<Project, 'tables'> {
  data?: string
}
type Data = { name: string; csv: string }[]
type Opening = { project: Project; data?: string; action?: 'draft' | 'save'; warning?: string }

const maxCode = 500_000
export const projectAccept = '.py,.ipynb,.lypy,.json'
export function blank(title = '未命名脚本', code = '', tables: Dataset[] = []): Project {
  return {
    id: crypto.randomUUID(),
    title,
    code,
    params: '{}',
    stdin: '',
    timeout: 45,
    tables,
    primary: tables[0]?.name,
  }
}
export function example() {
  return blank('实验观察 · 示例', demoScript, [exampleData()])
}
function compact(tables: Dataset[]) {
  return tables.map(({ name, csv }) => ({ name, csv }))
}
export function projectBytes(project: Project) {
  const { id, tables, ...fields } = project
  return new TextEncoder().encode(
    JSON.stringify({ format: 'lingyuan.python', version: 1, ...fields, tables: compact(tables) }),
  )
}
function readDataRows(data: Data): Dataset[] {
  if (!Array.isArray(data) || data.length > 12) throw new Error('项目数据表格式无效。')
  return combine(
    [],
    data.map((row) => dataset(row.name, readDelimited(row.csv, ','))),
  )
}
function openScript(file: PythonFile): Project {
  const { name, bytes } = file
  if (bytes.byteLength > 20_971_520) throw new Error('项目文件超过 20 MiB，请拆分后再导入。')
  const text = decodeText(bytes)
  const title = baseName(name.replace(/(?:\.lypy)?\.[^.]+$/, ''))
  if (/\.py$/i.test(name)) return blank(title, text)
  let body
  try {
    body = JSON.parse(text)
  } catch {
    throw new Error('无法读取项目 JSON，请检查文件。')
  }
  if (/\.ipynb$/i.test(name) && Array.isArray(body?.cells)) {
    const code = body.cells
      .map((item: { cell_type: string; source: unknown }) => {
        const source = (
          Array.isArray(item.source) ? item.source.join('') : String(item.source ?? '')
        ).trimEnd()
        return item.cell_type === 'code'
          ? '# %%\n' + source
          : '# %% 文本\n' +
              source
                .split(/\r\n?|\n/)
                .map((line) => '# ' + line)
                .join('\n')
      })
      .join('\n\n')
    return blank(title, code)
  }
  if (body?.format !== 'lingyuan.python' || body.version !== 1 || typeof body.code !== 'string')
    throw new Error('请选择 .py、.ipynb 或灵元 Python 项目。')
  const doc = blank(baseName(String(body.title || title)), body.code, readDataRows(body.tables))
  if (doc.tables.some((row) => row.name === body.primary)) doc.primary = body.primary
  if ([15, 45, 90, 180].includes(body.timeout)) doc.timeout = body.timeout
  if (body.standardOnly === true) doc.standardOnly = true
  if (typeof body.params === 'string') doc.params = body.params.slice(0, 8000)
  if (typeof body.stdin === 'string') doc.stdin = body.stdin.slice(0, 64000)
  return doc
}
async function fromRequest(request: PythonRequest) {
  const inputs = request.files ?? []
  const scripts = inputs.filter((row) => /\.(?:py|ipynb|json|lypy)$/i.test(row.name))
  if (scripts.length > 1 || (scripts.length && request.code !== undefined))
    throw new Error('每次只能导入一个脚本或项目。')
  const doc = scripts.length
    ? openScript(scripts[0])
    : blank(request.title?.trim() || '新分析', request.code ?? '')
  const tables = await readTables(inputs.filter((row) => !scripts.includes(row)))
  if (tables.length) {
    doc.tables = combine(doc.tables, tables)
    doc.primary ??= tables[0].name
    if (!doc.code.trim()) doc.code = script('summary', '', '', '')
    if (!scripts.length && !request.title) doc.title = baseName(tables[0].name.replace(/\.csv$/i, ''))
  }
  if (doc.code.length > maxCode) throw new Error('脚本超过 50 万个字符，请分段导入。')
  return doc
}
export function parseParams(raw: string): RunInput['params'] {
  let value: unknown
  try {
    value = JSON.parse(raw || '{}')
  } catch {
    throw new Error('请使用有效的 JSON 参数对象。')
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.values(value).some(
      (item) =>
        !['number', 'boolean', 'string'].includes(typeof item) ||
        (typeof item === 'number' && !Number.isFinite(item)),
    )
  ) {
    throw new Error('参数值可使用数字、布尔值或文本。')
  }
  return value as RunInput['params']
}
export function inputFor(project: Project, selection?: { text: string; fromLine: number }): RunInput {
  const source = selection?.text.trim() ? selection.text : project.code
  if (!source.trim()) throw new Error('请先输入要运行的脚本。')
  if (source.length > maxCode) throw new Error('单次运行最多支持 50 万个字符。')
  const datasets = compact(project.tables)
  const position = datasets.findIndex((row) => row.name === project.primary)
  if (position > 0) datasets.unshift(...datasets.splice(position, 1))
  return {
    datasets,
    source,
    standardOnly: !datasets.length && project.standardOnly,
    stdin: project.stdin,
    params: parseParams(project.params),
    filename: baseName(project.title) + '.py',
    lineOffset: selection?.text.trim() ? selection.fromLine - 1 : 0,
  }
}

const saving = new Map<string, Promise<unknown>>()
function enqueue<T>(prefix: string, job: () => Promise<T>): Promise<T> {
  const prior = saving.get(prefix) ?? Promise.resolve()
  const pending = prior.then(job, job)
  saving.set(prefix, pending)
  const remove = () => {
    if (saving.get(prefix) === pending) saving.delete(prefix)
  }
  void pending.then(remove, remove)
  return pending
}

/** Keep immutable table payloads separate from text edits, so typing never rewrites a workbook. */
export class ScriptLibrary {
  readonly #prefix: string
  #snapshot: Snapshot = { busy: true, status: 'new' }
  #listeners = new Set<() => void>()
  #ticket = 0
  #tables?: Dataset[]
  #data?: string
  #timer?: ReturnType<typeof setTimeout>
  #transition?: Promise<void>
  #job?: Promise<void>

  constructor(scope: string) {
    this.#prefix = 'python/v1/' + encodeURIComponent(scope) + '/'
  }
  get = () => this.#snapshot
  subscribe = (handler: () => void) => {
    this.#listeners.add(handler)
    return () => {
      this.#listeners.delete(handler)
    }
  }
  #show(value: Partial<Snapshot>) {
    this.#snapshot = { ...this.#snapshot, ...value }
    for (const handler of this.#listeners) handler()
  }
  #read<T>(key: string, fallback: T) {
    return readData<T>(this.#prefix + key, fallback)
  }
  #write<T>(key: string, value: T | null) {
    return writeData(this.#prefix + key, value)
  }
  list = () => this.#read<Card[]>('index', [])
  warn = (reason: unknown) => this.#show({ warning: reason ? errorText(reason) : undefined })

  patch = (patch: Partial<Omit<Project, 'id'>>) => {
    const doc = this.get().project
    if (!doc || this.#snapshot.busy) return
    this.#show({ project: { ...doc, ...patch }, status: 'dirty' })
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => {
      void this.save().catch(() => undefined)
    }, 720)
  }
  async save(): Promise<void> {
    clearTimeout(this.#timer)
    if (this.#job) {
      await this.#job
      return this.save()
    }
    const { project, status } = this.#snapshot
    if (!project || status === 'saved') return
    const { tables, ...body } = project
    const old = this.#data
    const next = this.#tables === tables ? old : tables.length ? crypto.randomUUID() : undefined
    this.#show({ status: 'saving' })
    this.#job = enqueue(this.#prefix, async () => {
      if (next && next !== old) await this.#write('tables/' + next, compact(tables))
      await this.#write('project/' + project.id, { ...body, data: next })
      const row: Card = {
        id: project.id,
        updated: Date.now(),
        title: project.title,
        size: project.code.length,
        tables: tables.length,
      }
      const cards = await this.list()
      await this.#write('index', [row, ...cards.filter((item) => item.id !== project.id)])
      await this.#write('current', project.id)
      this.#data = next
      this.#tables = tables
      if (old && old !== next) await this.#write('tables/' + old, null)
    })
      .then(() => {
        this.#show({ status: this.#snapshot.project === project ? 'saved' : 'dirty' })
      })
      .catch((error) => {
        this.#show({ status: 'error', warning: errorText(error) })
        throw error
      })
      .finally(() => {
        this.#job = undefined
      })
    await this.#job
  }
  async flush(): Promise<void> {
    if (this.#transition) await this.#transition
    if (this.#snapshot.status !== 'new') await this.save()
  }
  async #load(id: string) {
    const stored = await this.#read<Stored | null>('project/' + id, null)
    if (!stored) throw new Error('找不到本机脚本。')
    const { data, ...doc } = stored
    const rows = data ? await this.#read<Data | null>('tables/' + data, null) : []
    if (!rows) throw new Error('项目未找到原始数据。')
    return { project: { ...doc, tables: readDataRows(rows) }, data }
  }
  async #resume(): Promise<Opening> {
    const prior = await this.#read<string>('current', '')
    return prior ? this.#load(prior) : { project: blank(), action: 'draft' }
  }
  #change(load: () => Promise<Opening>) {
    const ticket = ++this.#ticket
    this.#show({ busy: true, warning: undefined })
    const run = async () => {
      try {
        if (this.#snapshot.status !== 'new') await this.save()
        await saving.get(this.#prefix)?.catch(() => undefined)
        if (ticket !== this.#ticket) return
        const { project, data, action, warning } = await load()
        if (ticket !== this.#ticket) return
        this.#data = data
        this.#tables = action ? undefined : project.tables
        this.#show({ project, status: action ? 'new' : 'saved', warning })
        // The initial editor stays in memory until the first change or an explicit save.
        if (action === 'save') await this.save()
        else if (!action) await this.#write('current', project.id)
      } catch (error) {
        if (ticket === this.#ticket) {
          this.warn(error)
          if (!this.#snapshot.project) this.#show({ project: blank(), status: 'new' })
        }
      } finally {
        if (ticket === this.#ticket) {
          this.#transition = undefined
          this.#show({ busy: false })
        }
      }
    }
    this.#transition = run()
    return this.#transition
  }
  start = (request?: PythonRequest) =>
    this.#change(async () => {
      if (!request) return this.#resume()
      try {
        return { project: await fromRequest(request), action: 'save' }
      } catch (error) {
        if (this.#snapshot.project) throw error
        // A bad external file should not displace the last saved script on a cold start.
        return { ...(await this.#resume()), warning: errorText(error) }
      }
    })
  open = (id: string) => this.#change(() => this.#load(id))
  create = (project: Project) => this.#change(async () => ({ project, action: 'save' }))
  remove = (id: string) =>
    enqueue(this.#prefix, async () => {
      if (this.#snapshot.project?.id === id) throw new Error('请先切换到其他脚本。')
      const stored = await this.#read<Stored | null>('project/' + id, null)
      await this.#write(
        'index',
        (await this.list()).filter((item) => item.id !== id),
      )
      await this.#write('project/' + id, null)
      if (stored?.data) await this.#write('tables/' + stored.data, null)
    })
  dispose() {
    ++this.#ticket
    clearTimeout(this.#timer)
    if (this.#snapshot.status !== 'new') void this.save().catch(() => undefined)
    this.#listeners.clear()
  }
}
