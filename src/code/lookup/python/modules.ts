import { isBundledModule } from '../../python-project/imports'
import {
  ident,
  key,
  type Binding,
  type Declaration,
  type Imported,
  type Scope,
  type Unit,
  type Use,
} from './syntax'

const parent = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0))
const join = (a: string, b: string) => (a ? a + '/' + b : b)
type Address = { path?: string; folder?: string }
type Edge = { base?: Address; child?: Address; reason?: string }
const duplicate = '项目中存在多个可匹配的模块或同名导出，未选择其中之一。'
const absent = '未能在本项目内唯一定位所导入的模块，不跟随外部包。'
const unknown = '名称可能被遮蔽、重绑定或动态修改，未推断其目标。'

/** Resolve only against the authorized inventory, including names of
 * modules outside the scan budget. Never select the first of two matches. */
export class LocalModules {
  private readonly names: Set<string>
  private readonly dirs = new Set<string>()
  private readonly cache = new WeakMap<Imported, Edge>()
  readonly files = new Map<string, Unit>()
  collisions = false
  constructor(paths: string[]) {
    this.names = new Set(paths)
    for (const path of paths) {
      let folder = parent(path)
      while (folder && !this.dirs.has(folder)) {
        this.dirs.add(folder)
        folder = parent(folder)
      }
    }
  }
  private locate(base: string, parts: string[]): Address | null | undefined {
    let folder = base
    for (const [i, name] of parts.entries()) {
      if (!ident(name)) return
      const candidate = join(folder, name)
      if (this.names.has(candidate + '.py')) {
        if (this.dirs.has(candidate)) return null
        if (i + 1 !== parts.length) return
        return { path: candidate + '.py' }
      }
      if (!this.dirs.has(candidate)) return
      folder = candidate
    }
    if (folder ? !this.dirs.has(folder) : !this.names.has('__init__.py')) return
    const init = join(folder, '__init__.py')
    return { folder, path: this.names.has(init) ? init : undefined }
  }
  private find(link: Imported): Edge {
    const dir = parent(link.scope.path)
    const level = /^\.+/.exec(link.spec)?.[0].length ?? 0
    const rest = link.spec.slice(level)
    const parts = rest ? rest.split('.') : []
    if (!level && (!parts.length || isBundledModule(parts[0])))
      return { reason: '同名内置库与外部依赖不按本地文件推断。' }
    let roots: string[]
    if (level) {
      const here = dir ? dir.split('/') : []
      // A user can open the package folder itself. One dot can then
      // address its own initializer, never the parent of the workspace.
      const depth = here.length + Number(this.names.has('__init__.py'))
      if (level > depth) return { reason: absent }
      roots = [here.slice(0, here.length - level + 1).join('/')]
    } else {
      let packageRoot = dir
      while (packageRoot && this.names.has(join(packageRoot, '__init__.py')))
        packageRoot = parent(packageRoot)
      roots = [...new Set(['', dir, packageRoot, 'src'])]
    }
    let base: Address | undefined
    for (const root of roots) {
      const item = this.locate(root, parts)
      if (item === null || (item && base)) return { reason: duplicate }
      if (item) base = item
    }
    if (!base) return { reason: absent }
    const child =
      base.folder !== undefined && link.member ? this.locate(base.folder, [link.member]) : undefined
    return child === null ? { reason: duplicate } : { base, child }
  }
  private edge(link: Imported) {
    let value = this.cache.get(link)
    if (!value) {
      value = this.find(link)
      this.cache.set(link, value)
    }
    return value
  }

  /** Only the explicitly named, uniquely resolved module. A package
   * member may also be an alias in __init__, so do not guess its file. */
  moduleFile(link: Imported) {
    const { base, child } = this.edge(link)
    if (!base || (child && base.path)) return
    return child?.path ?? base.path
  }

  // A local assignment, parameter or unresolved import blocks traversal to
  // an outer declaration, including reads earlier in a function's source.
  binding(use: Use): Binding | null | undefined {
    if (use.direct) return use.direct
    if (!use.chain?.length) return
    const name = use.chain[0]
    let deferred = false
    for (let scope: Scope | undefined = use.scope; scope; scope = scope.parent) {
      if (scope.uncertain) return null
      if (scope.bindings.has(name)) {
        let binding = scope.bindings.get(name)
        if (binding?.kind === 'import' && binding.branches) {
          const branches = binding.branches
          for (let i = use.chain.length; i > 1; i--) {
            const branch = branches.get(use.chain.slice(0, i).join('.'))
            if (branch) {
              binding = branch
              break
            }
          }
        }
        if (
          !binding ||
          (!deferred && (binding.kind === 'import' ? binding.start : binding.available) > use.start)
        )
          return null
        return binding
      }
      if (scope.kind === 'function') deferred = true
    }
  }
  resolve(use: Use, explain?: Set<string>, needed?: Set<string>) {
    const binding = this.binding(use)
    if (!binding) {
      if (explain)
        explain.add(
          binding === null
            ? unknown
            : '仅定位函数、类和可确定的类成员。实例、间接属性与普通变量不作类型推断。',
        )
      return
    }
    const proof = new Set<string>()
    const seen = new Set<Binding>()
    const reject = (reason: string) => {
      if (reason === duplicate) this.collisions = true
      explain?.add(reason)
      return undefined
    }
    const walk = (next: Binding, tail: string[]): Declaration | undefined => {
      if (seen.has(next) || seen.size >= 16) return reject('导入链循环或过长，未推断其目标。')
      seen.add(next)
      proof.add(next.scope.path)
      if (next.kind !== 'import') {
        if (!tail.length) return next
        if (next.kind !== 'class' || next.body.uncertain) return
        const member = next.body.bindings.get(tail[0])
        return member && member.kind !== 'import' ? walk(member, tail.slice(1)) : undefined
      }
      const registered = next.scope.bindings.get(key(next.name))
      const branch = registered?.kind === 'import' && registered.branches?.get(next.spec) === next
      if (next.scope.uncertain || (registered !== next && !branch)) return reject(unknown)
      const { base, child, reason } = this.edge(next)
      if (!base) return reject(reason ?? absent)
      if (!next.prefix.every((p, i) => tail[i] === p)) return
      tail = tail.slice(next.prefix.length)
      const lookup = (item: Address, name: string): Binding | null | undefined => {
        if (!item.path) return
        proof.add(item.path)
        const scope = this.files.get(item.path)?.scope
        if (!scope) {
          needed?.add(item.path)
          return null
        }
        if (scope.uncertain) return null
        if (!scope.bindings.has(name) && scope.bindings.has('__getattr__')) return null
        return scope.bindings.get(name)
      }
      let module = base
      if (next.member) {
        const entry = lookup(base, next.member)
        if (entry === null) return reject(unknown)
        const reexport =
          entry?.kind === 'import' && entry.spec === '.' && entry.member === next.member && !!child
        if (entry && entry !== next && !reexport) {
          if (child) return reject(duplicate)
          return walk(entry, tail)
        }
        if (!child) return
        module = child
      }
      if (!tail.length) return reject('此处是模块名。请定位它导入的函数或类名。')
      const entry = lookup(module, tail[0])
      if (entry === null) return reject(unknown)
      return entry ? walk(entry, tail.slice(1)) : undefined
    }
    const declaration = walk(binding, use.chain?.slice(1) ?? [])
    if (declaration) return { declaration, proof: [...proof] }
  }
}
