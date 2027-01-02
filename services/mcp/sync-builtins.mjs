// Run from the repository root: node services/mcp/sync-builtins.mjs [--check]
import { createPublicKey, verify } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// The repository pins the JS TypeScript compiler under this npm alias.
// Parse syntax only. Never import or evaluate the application modules.
const ts = createRequire(import.meta.url)('typescript-browser')
const text = (file) => readFileSync(file, 'utf8')
const output = 'services/mcp/builtins.json'
const args = process.argv.slice(2)
if (args.length > 1 || (args.length && args[0] !== '--check'))
  throw new Error('Usage: node services/mcp/sync-builtins.mjs [--check]')

function declarations(path) {
  const file = ts.createSourceFile(path, text(path), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
  if (file.parseDiagnostics.length) throw new Error('Cannot parse ' + path)
  const vars = file.statements.filter(ts.isVariableStatement).flatMap((s) => s.declarationList.declarations)
  return (name) => {
    const found = vars.filter((v) => ts.isIdentifier(v.name) && v.name.text === name)
    if (found.length !== 1 || !found[0].initializer)
      throw new Error('Expected a single ' + name + ' in ' + path)
    return found[0].initializer
  }
}

// Read column positions from the client's own .map(([...]) => ...) bindings.
// Specialist commands use their public alias, before specialistId adds the internal prefix.
function project(rows, call, source, command) {
  const binding = call.arguments?.[0]?.parameters?.[0]?.name
  if (
    !ts.isCallExpression(call) ||
    !ts.isPropertyAccessExpression(call.expression) ||
    call.expression.expression.text !== source ||
    call.expression.name.text !== 'map' ||
    !binding ||
    !ts.isArrayBindingPattern(binding) ||
    !rows.length
  )
    throw new Error('Unexpected mapping for ' + source)
  const positions = [command, 'name', 'description'].map((key) =>
    binding.elements.findIndex((el) => ts.isBindingElement(el) && el.name.text === key),
  )
  return rows.map((row, i) => {
    const fail = () => {
      throw new Error('Expected literal public fields in ' + source + ' row ' + (i + 1))
    }
    if (!ts.isArrayLiteralExpression(row) || row.elements.some(ts.isSpreadElement)) fail()
    const [id, name, description] = positions.map((index) => {
      const field = row.elements[index]
      if (!field || !ts.isStringLiteral(field) || !field.text.trim() || /[\p{Cc}<>]/u.test(field.text))
        fail()
      return field.text
    })
    if (name.length > 80 || description.length > 320) fail()
    return { id, name, description }
  })
}

function extensions() {
  const { signer, signature, payload } = JSON.parse(text('site/skills/catalog.json'))
  const { v1 } = JSON.parse(text('src/catalog/signers.json'))
  const key = createPublicKey({ key: Buffer.from(v1, 'base64'), type: 'spki', format: 'der' })
  if (signer !== 'v1' || typeof payload !== 'string' || typeof signature !== 'string')
    throw new Error('Invalid skill catalog envelope')
  const bytes = Buffer.from(signature, 'base64')
  if (
    bytes.length !== 64 ||
    bytes.toString('base64') !== signature ||
    !verify('sha256', Buffer.from(payload), { key, dsaEncoding: 'ieee-p1363' }, bytes)
  )
    throw new Error('Invalid skill catalog signature')
  const { version, revision, skills } = JSON.parse(payload)
  if (
    version !== 1 ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !Array.isArray(skills) ||
    !skills.length
  )
    throw new Error('Invalid skill catalog')
  return skills
}

const core = declarations('src/core/skills.ts')
const definitions = core('definitions')
const specialists = declarations('src/guides/specialists.ts')('specialists')
if (!ts.isArrayLiteralExpression(definitions) || !ts.isArrayLiteralExpression(specialists))
  throw new Error('Expected literal skill lists')
const spread = definitions.elements.at(-1)
if (!spread || !ts.isSpreadElement(spread)) throw new Error('Missing specialist mapping')
const builtins = [
  ...project(definitions.elements.slice(0, -1), core('builtin'), 'definitions', 'id'),
  ...project(specialists.elements, spread.expression, 'specialists', 'command'),
]
const catalog = extensions()
const seen = new Set()
for (const { id } of [...builtins, ...catalog]) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{1,60}$/.test(id)) throw new Error('Invalid skill command')
  if (seen.has(id)) throw new Error('Duplicate skill command /' + id)
  seen.add(id)
}

const content = JSON.stringify(builtins, null, 2) + '\n'
if (args[0] === '--check') {
  if (text(output) !== content)
    throw new Error('Stale builtins.json. Run node services/mcp/sync-builtins.mjs')
} else {
  writeFileSync(output, content)
}
console.log(builtins.length, 'built-in skills and', catalog.length, 'catalog skills with unique commands')
