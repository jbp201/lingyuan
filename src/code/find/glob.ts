// A mask only tests names already present in the authorized tree. No file
// lookup, shell expansion or regular expression comes from the user's input.
// Extra exclusions are specific to project search. They don't change which
// paths a user may open manually, or any existing write permissions.
export function maySearch(path: string) {
  return (
    !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(path) &&
    !/(?:^|\/)(?:vendor|bower_components|__pypackages__|\.pnpm|\.yarn|\.tox|\.bzr|\.jj|\.dart_tool|\.mypy_cache|\.pytest_cache|\.nuxt|CVS|Pods)\//i.test(
      path,
    ) &&
    !/(?:^|\/)(?:\.envrc|\.gitconfig|\.npm-token|\.htpasswd)(?:\/|$)/i.test(path) &&
    !/\.(?:p8|age|gpg|kdb|crt|cer|der|ovpn|p7b|sqlite-wal|sqlite-shm|sqlite-journal|db-wal|db-shm|rar|zst|whl|war|aar|dex|appx|msix|aab|dmg|dll|dylib|heic|heif|tiff?|flac|aac|m4[av]|avi|mkv|otf|woff2?|glb|blend|psd|dbf|parquet|feather|arrow|npy|npz|pt|pth|onnx)$/i.test(
      path,
    )
  )
}
type Pattern = (parts: string[]) => boolean
const invalid = () =>
  Error('路径模式支持 *、?、独立的 ** 和单层 {ts,tsx}。多个模式用逗号分隔，排除项前加 !。')
const complex = () => Error('路径模式过长或过多。最多 1,024 字符，展开后最多 32 项。')
function expand(value: string) {
  const masks: string[] = []
  let start = 0,
    depth = 0
  for (let i = 0; i <= value.length; i++) {
    const c = value[i]
    if (c === '{') {
      if (depth) throw invalid()
      depth = 1
    }
    if (c === '}') {
      if (!depth) throw invalid()
      depth = 0
    }
    if (depth || (i < value.length && c !== ',' && c !== '，')) continue
    const chunk = value.slice(start, i).trim()
    start = i + 1
    if (!chunk) throw invalid()
    const open = chunk.indexOf('{'),
      close = chunk.lastIndexOf('}')
    if (open < 0) masks.push(chunk)
    else {
      const body = chunk.slice(open + 1, close)
      if (/[{}]/.test(body)) throw invalid()
      const items = body.split(/[,，]/u).map((item) => item.trim())
      if (items.length < 2 || items.some((item) => !item || /[!/\\]/.test(item))) throw invalid()
      for (const item of items) masks.push(chunk.slice(0, open) + item + chunk.slice(close + 1))
    }
    if (masks.length > 32) throw complex()
  }
  if (depth) throw invalid()
  return masks
}

const always = () => true
type Rule = (part: string) => boolean
// A missing rule is the variable-width wildcard. Every other rule consumes
// one code point (inside a segment) or a single component (at path level).
function wildcard(parts: (Rule | undefined)[]): Pattern {
  return (input) => {
    let i = 0,
      j = 0,
      star = -1,
      again = 0
    while (i < input.length) {
      if (j < parts.length && !parts[j]) {
        star = j++
        again = i
      } else if (parts[j]?.(input[i])) {
        i++
        j++
      } else if (star >= 0) {
        j = star + 1
        i = ++again
      } else return false
    }
    while (j < parts.length && !parts[j]) j++
    return j === parts.length
  }
}
function segment(mask: string): Rule {
  if (mask === '*') return always
  if (!/[*?]/.test(mask)) return (input) => input === mask
  if (mask.startsWith('*') && !/[*?]/.test(mask.slice(1))) {
    const suffix = mask.slice(1)
    return (input) => input.endsWith(suffix)
  }
  const match = wildcard(
    Array.from(mask, (c) => (c === '*' ? undefined : c === '?' ? always : (v: string) => v === c)),
  )
  return (input) => match(Array.from(input))
}
function pattern(raw: string): Pattern {
  const mask = raw.replaceAll('\\', '/').toLowerCase()
  if (!mask || mask.length > 600 || mask.startsWith('/') || /[\p{Cc}\p{Cf}\p{Cs}:<>"|]/u.test(mask))
    throw invalid()
  const parts = mask.replace(/^\.\//, '').split('/')
  if (
    parts.length > 32 ||
    parts.some((p) => !p || p === '.' || p === '..' || p.length > 240 || (p !== '**' && p.includes('**')))
  )
    throw invalid()
  if (!mask.includes('/')) {
    if (mask === '**') return always
    const accepts = segment(mask)
    return (path) => accepts(path[path.length - 1])
  }
  // "src/**" refers to descendants, not an unrelated file named "src".
  if (parts.length > 1 && parts.at(-1) === '**') parts.push('*')
  return wildcard(parts.map((part) => (part === '**' ? undefined : segment(part))))
}
export function compileInclude(value?: string): (name: string) => boolean {
  if (value === undefined) return always
  if (typeof value !== 'string') throw invalid()
  if (value.length > 1024) throw complex()
  if (!value.trim()) return always
  const positive: Pattern[] = [],
    negative: Pattern[] = []
  for (const token of expand(value.trim())) {
    const omit = token.startsWith('!')
    const raw = omit ? token.slice(1).trimStart() : token
    ;(omit ? negative : positive).push(pattern(raw))
  }
  return (name: string) => {
    const path = name.toLowerCase().split('/')
    return (!positive.length || positive.some((p) => p(path))) && !negative.some((p) => p(path))
  }
}
