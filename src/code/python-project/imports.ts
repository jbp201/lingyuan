import { pythonLanguage } from '@codemirror/lang-python'

type Dependency = { spec: string; names: string[] }
const bundled = new Set(
  (
    'abc __future__ argparse array ast asyncio base64 bisect calendar cmath collections contextlib copy csv ' +
    'dataclasses datetime decimal enum fractions functools glob gzip hashlib heapq html importlib inspect io ' +
    'itertools json logging math numbers operator os pathlib pickle pprint random re shutil statistics string ' +
    'struct sys tempfile textwrap time timeit traceback typing unicodedata unittest urllib uuid xml zipfile ' +
    'numpy pandas'
  ).split(' '),
)
const parent = (path: string) => path.split('/').slice(0, -1).join('/')
const join = (dir: string, name: string) => (dir ? dir + '/' + name : name)
const moduleName = /^[_\p{ID_Start}][_\p{ID_Continue}]*$/u

/** The static lookup must not silently resolve an ambiguous built-in name. */
export const isBundledModule = (name: string) => bundled.has(name)

// Use the editor's syntax tree so comments, docstrings and code samples
// never cause another project file to be selected or opened.
export function importsOf(source: string) {
  const dependencies: Dependency[] = []
  let dynamic = false
  let incomplete = false
  pythonLanguage.parser.parse(source).iterate({
    enter(node) {
      if (node.type.isError) incomplete = true
      if (node.name === 'CallExpression') {
        const fn = node.node.firstChild
        if (fn && /(?:^|\.)(?:__import__|import_module)$/.test(source.slice(fn.from, fn.to))) dynamic = true
      }
      if (node.name !== 'ImportStatement') return
      const tokens: string[] = []
      for (let child = node.node.firstChild; child; child = child.nextSibling) {
        if (child.type.isError) incomplete = true
        if (child.name === 'VariableName') tokens.push(source.slice(child.from, child.to).normalize('NFKC'))
        else if (['from', 'import', 'as', ',', '.', '...'].includes(child.name)) tokens.push(child.name)
      }
      const separator = tokens.indexOf('import')
      if (separator < 0) {
        incomplete = true
        return false
      }
      const names: string[] = []
      let current = '',
        alias = false
      for (const token of [...tokens.slice(separator + 1), ',']) {
        if (token === ',') {
          if (current) names.push(current)
          alias = false
          current = ''
        } else if (token === 'as') alias = true
        else if (!alias) current += token
      }
      if (tokens[0] === 'from') {
        const spec = tokens.slice(1, separator).join('')
        if (spec) dependencies.push({ spec, names })
      } else for (const spec of names) dependencies.push({ spec, names: [] })
      return false
    },
  })
  return { dependencies, dynamic, incomplete }
}

export function importLayout(entry: string, paths: Set<string>) {
  const folders = new Set<string>()
  for (const name of paths) {
    let folder = parent(name)
    while (folder && !folders.has(folder)) {
      folders.add(folder)
      folder = parent(folder)
    }
  }
  const initializers: string[] = []
  const packages: string[] = []
  const directory = parent(entry)
  let prefix = directory
  while (prefix) {
    const init = prefix + '/__init__.py'
    const name = prefix.split('/').at(-1)!
    if (!paths.has(init) || !moduleName.test(name)) break
    initializers.unshift(init)
    packages.unshift(name)
    prefix = parent(prefix)
  }
  const roots = [...new Set([prefix, directory, '', ...(folders.has('src') ? ['src'] : [])])]

  function resolve(root: string, parts: string[]) {
    const units: string[] = []
    let folder = root
    if (!parts.length && paths.has(join(root, '__init__.py'))) units.push(join(root, '__init__.py'))
    for (const [i, name] of parts.entries()) {
      if (!moduleName.test(name)) return
      const target = join(folder, name)
      const init = target + '/__init__.py'
      if (paths.has(init)) units.push(init)
      else if (paths.has(target + '.py')) {
        if (i !== parts.length - 1) return
        return { units: [...units, target + '.py'], folder: undefined }
      } else if (!folders.has(target)) return
      folder = target
    }
    return { units, folder }
  }

  function local({ spec, names }: Dependency, from: string) {
    const dots = /^\.+/.exec(spec)?.[0].length ?? 0
    const tail = spec.slice(dots)
    const parts = tail ? tail.split('.') : []
    const base = parent(from).split('/').filter(Boolean)
    const locations = dots
      ? dots > base.length
        ? []
        : [base.slice(0, base.length - dots + 1).join('/')]
      : roots
    for (const folder of locations) {
      const root = resolve(folder, parts)
      if (!root) continue
      if (root.folder !== undefined) {
        // "from p import x" may select a symbol defined by p/__init__.py
        // or the actual p/x.py submodule. Include the latter only if present.
        for (const name of names) {
          const nested = resolve(root.folder, name.split('.'))
          if (nested) root.units.push(...nested.units)
        }
      }
      return {
        paths: root.units,
        warning:
          !dots && bundled.has(parts[0]) ? '项目有与内置模块同名的文件，请核对导入顺序。' : undefined,
      }
    }
    return {
      paths: [],
      warning:
        !dots && bundled.has(parts[0])
          ? undefined
          : '未找到本地导入 ' + spec.slice(0, 100) + '，仅可使用已选文件和内置模块。',
    }
  }

  return { roots, initializers, packageName: packages.join('.'), local }
}
