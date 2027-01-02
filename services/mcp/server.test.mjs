import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createService } from './server.mjs'

const version = '2026-07-28'
const metadata = {
  'io.modelcontextprotocol/protocolVersion': version,
  'io.modelcontextprotocol/clientInfo': { name: 'lingyuan', version: '1.0.0' },
  'io.modelcontextprotocol/clientCapabilities': {},
}
const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  Accept: 'application/json, text/event-stream',
  'MCP-Protocol-Version': version,
}
const catalog = await readFile(new URL('../../site/skills/catalog.json', import.meta.url), 'utf8')
const manual = await readFile(new URL('../../site/manual.html', import.meta.url), 'utf8')
const root = await mkdtemp(join(tmpdir(), 'lingyuan-mcp-'))
const skills = join(root, 'skills', 'catalog.json')
const book = join(root, 'manual.html')
let server, base

before(async () => {
  await mkdir(join(root, 'skills'))
  await writeFile(skills, catalog)
  await writeFile(book, manual)
  process.env.LINGYUAN_PUBLIC = root
  server = createService()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port
})

after(async () => {
  server.close()
  await once(server, 'close')
  await unlink(skills)
  await unlink(book)
  await rmdir(join(root, 'skills'))
  await rmdir(root)
})

async function request(path, options, status = 200) {
  const res = await fetch(base + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(5000) })
  assert.equal(res.status, status)
  for (const name of ['Access-Control-Allow-Origin', 'Set-Cookie', 'Mcp-Session-Id'])
    assert.equal(res.headers.has(name), false)
  assert.match(res.headers.get('content-type'), /^application\/json/)
  return res.json()
}

function rpc(method, params = {}, extra = {}, status = 200) {
  return request(
    '/mcp',
    {
      method: 'POST',
      headers: {
        ...headers,
        'Mcp-Method': method,
        ...(params.name && { 'Mcp-Name': params.name }),
        ...extra,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 0, method, params: { _meta: metadata, ...params } }),
    },
    status,
  )
}

async function call(name, query) {
  const { result } = await rpc('tools/call', { name, arguments: { query } })
  assert.equal(result.resultType, 'complete')
  assert.equal(result.content.length, 1)
  assert.equal(result.content[0].type, 'text')
  return result
}

test('discovery and list declare the two stateless, read-only tools', async () => {
  const discovery = await rpc('server/discover')
  assert.deepEqual(discovery, {
    jsonrpc: '2.0',
    id: 0,
    result: {
      resultType: 'complete',
      supportedVersions: [version, '2025-11-25'],
      capabilities: { tools: {} },
      ttlMs: 60_000,
      cacheScope: 'public',
      _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'lingyuan-public', version: '1.2.0' } },
    },
  })
  const { result } = await rpc('tools/list', {}, { Origin: 'https://tonkenbyg.com' })
  assert.equal(result.resultType, 'complete')
  assert.equal(result.ttlMs, 60_000)
  assert.equal(result.cacheScope, 'public')
  assert.deepEqual(
    result.tools.map((t) => t.name),
    ['find_skills', 'search_manual'],
  )
  for (const tool of result.tools) {
    assert.equal(tool.annotations.readOnlyHint, true)
    assert.deepEqual(tool.inputSchema.required, ['query'])
    assert.equal(tool.inputSchema.additionalProperties, false)
    assert.equal(tool.inputSchema.properties.query.maxLength, 120)
  }
})

test('legacy initialization is stateless and never downgrades modern calls with missing headers', async () => {
  const old = '2025-11-25'
  const legacyHeaders = { ...headers, 'MCP-Protocol-Version': old }
  const post = (method, params, h = legacyHeaders, status = 200) =>
    request(
      '/mcp',
      {
        method: 'POST',
        headers: h,
        body: JSON.stringify({ jsonrpc: '2.0', id: 0, method, params }),
      },
      status,
    )
  const initialHeaders = { 'Content-Type': headers['Content-Type'], Accept: headers.Accept }
  const params = { clientInfo: { name: 'reader', version: '1.0' }, capabilities: {}, protocolVersion: old }
  const reply = await post('initialize', params, initialHeaders)
  assert.deepEqual(reply.result, {
    protocolVersion: old,
    capabilities: { tools: {} },
    serverInfo: { name: 'lingyuan-public', version: '1.2.0' },
  })
  const ack = await fetch(base + '/mcp', {
    method: 'POST',
    headers: legacyHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  })
  assert.equal(ack.status, 202)
  assert.equal(await ack.text(), '')
  assert.equal(ack.headers.has('mcp-session-id'), false)
  assert.deepEqual((await post('ping')).result, {})
  const legacyList = (await post('tools/list')).result
  assert.deepEqual(legacyList, { tools: (await rpc('tools/list')).result.tools })
  const call = { name: 'find_skills', arguments: { query: '制作PPT' } }
  const legacyAnswer = (await post('tools/call', call)).result
  assert.match(legacyAnswer.content[0].text, /\/slides/)
  assert.equal(legacyAnswer.resultType, undefined)
  assert.equal(
    (await post('tools/call', { ...call, arguments: { query: 'x', extra: 1 } })).error.code,
    -32602,
  )
  assert.equal((await post('tools/call', call, initialHeaders, 400)).error.code, -32020)
  assert.equal(
    (await post('tools/call', { ...call, _meta: metadata }, legacyHeaders, 400)).error.code,
    -32020,
  )
  assert.equal((await post('tools/list', undefined, headers, 400)).error.code, -32020)
  assert.equal(
    (await post('initialize', { ...params, capabilities: [] }, initialHeaders)).error.code,
    -32602,
  )
})

test('extensions expose only the signed public projection, chapters include a real source and excerpt', async () => {
  const counts = await request('/healthz')
  assert.equal(counts.ok, true)
  assert.equal(counts.chapters, manual.match(/<details /g).length)
  const rows = JSON.parse(JSON.parse(catalog).payload).skills
  assert.equal(counts.extensions, rows.length)
  assert.equal(counts.skills, counts.builtin + rows.length)
  const item = rows.find((s) => s.id === 'paper-map')
  for (const query of ['／ＰＡＰＥＲ-MAP', item.name, '综述 证据']) {
    const answer = await call('find_skills', query)
    assert.equal(answer.isError, false)
    assert.ok(answer.content[0].text.includes(item.name + '  /paper-map\n' + item.description))
    assert.ok(!answer.content[0].text.includes(item.system))
  }
  const answer = await call('search_manual', '回到 PDF 原句')
  assert.equal(answer.isError, false)
  const [title, url, excerpt] = answer.content[0].text.split('\n')
  assert.equal(title, '回到 PDF 原句')
  assert.equal(url, 'https://tonkenbyg.com/lingyuan/manual.html#chapter-pdf-evidence')
  assert.ok(manual.includes('id="' + url.split('#')[1] + '"'))
  assert.ok(excerpt.length > 0 && excerpt.length <= 162)
  assert.ok(!answer.content[0].text.includes('<script'))
  assert.match((await call('search_manual', '技能')).content[0].text, /^技能与工作流\n/)
  assert.match((await call('search_manual', 'composePresentation,')).content[0].text, /没有匹配/)
  assert.match((await call('find_skills', '无'.repeat(120))).content[0].text, /没有匹配/)
})

test('plain Chinese questions locate a relevant paragraph or an actual command', async () => {
  for (const [query, id, anchor] of [
    ['怎么接自己的 API？', 'accounts', '/api'],
    ['切换分组', 'accounts', '打开「模型与分组」'],
    ['模型怎么切换', 'accounts', '模型名即可切换'],
    ['如何找到旧对话', 'chat-quotes', '可以搜标题'],
    ['团队分工', 'team-consult', '/team'],
    ['打开项目文件夹', 'chat-files', '/folder'],
    ['压缩上下文', 'conversation-context', '/compact'],
    ['手机连接电脑', 'devices', '设备接力'],
    ['怎么让灵元直接写文件', 'chat-files', '/permission'],
  ]) {
    const answer = await call('search_manual', query)
    const [, url, line] = answer.content[0].text.split('\n')
    assert.ok(url?.endsWith('#chapter-' + id), query)
    assert.ok(line?.includes(anchor), query)
  }
  for (const [query, command, status] of [
    ['做一个ＰＰＴ', '/slides', '内置技能'],
    ['3D游戏建模师', '/game-modeler', '内置技能'],
    ['专业科研团队', '/research-team', '内置技能'],
    ['行政文员', '/office-clerk', '内置技能'],
    ['文献综述', '/paper-map', '市场扩展'],
  ]) {
    const answer = await call('find_skills', query)
    const [entry, , note] = answer.content[0].text.split('\n')
    assert.ok(entry.endsWith('  ' + command) && note?.includes(status), query)
  }
})

test('protocol errors fail before running a tool', async () => {
  const params = { name: 'find_skills', arguments: { query: '文献' } }
  for (const header of [
    { 'Mcp-Method': 'tools/list' },
    { 'Mcp-Name': '' },
    { 'MCP-Protocol-Version': '1' },
  ])
    assert.equal((await rpc('tools/call', params, header, 400)).error.code, -32020)
  assert.equal((await rpc('tools/list', {}, { 'Mcp-Name': params.name }, 400)).error.code, -32020)
  assert.equal((await rpc('tools/list', { _meta: {} }, {}, 400)).error.code, -32020)
  for (const key of ['clientInfo', 'clientCapabilities']) {
    const incomplete = { ...metadata, ['io.modelcontextprotocol/' + key]: undefined }
    assert.equal((await rpc('tools/list', { _meta: incomplete })).error.code, -32602)
  }
  const old = '2025-11-25'
  const _meta = { ...metadata, 'io.modelcontextprotocol/protocolVersion': old }
  const reply = await rpc('tools/list', { _meta }, { 'MCP-Protocol-Version': old }, 400)
  assert.equal(reply.error.code, -32022)
  assert.deepEqual(reply.error.data, { supported: [version, old], requested: old })
  assert.equal((await rpc('initialize')).error.code, -32601)
  assert.equal((await rpc('tools/call', { ...params, name: 'counts' })).error.code, -32602)
  for (const args of [
    null,
    [],
    {},
    { query: 1 },
    { query: ' ' },
    { query: '\ud800' },
    { query: '字'.repeat(121) },
    { query: '文献', path: '.' },
  ])
    assert.equal((await rpc('tools/call', { ...params, arguments: args })).error.code, -32602)
})

test('HTTP constraints cover origins, media types, credentials, malformed and oversized messages', async () => {
  await request('/mcp', {}, 405)
  await request('/mcp', { method: 'OPTIONS' }, 405)
  await request('/mcp?query=1', {}, 404)
  for (const header of [
    'Origin',
    'Cookie',
    'Authorization',
    'Mcp-Session-Id',
    'Mcp-Param-Query',
    'X-Api-Key',
    'X-Token',
  ])
    await rpc('tools/list', {}, { [header]: 'invalid' }, 403)
  for (const accept of ['*/*', 'application/json', 'application/json, text/event-stream;q=0'])
    await rpc('tools/list', {}, { Accept: accept }, 406)
  for (const type of ['text/plain', 'application/json; charset=latin1'])
    await rpc('tools/list', {}, { 'Content-Type': type }, 415)
  const raw = (body, status) => request('/mcp', { headers, method: 'POST', body, duplex: 'half' }, status)
  for (const input of ['[', new Uint8Array([255])]) assert.equal((await raw(input, 400)).error.code, -32700)
  for (const input of ['[]', '{}', 'null']) assert.equal((await raw(input, 400)).error.code, -32600)
  await raw('a'.repeat(16385), 413)
  async function* chunks() {
    yield 'a'.repeat(8192)
    yield 'b'.repeat(8193)
  }
  await raw(chunks(), 413)
})

test('atomic replacements invalidate caches, bad signatures fail closed and sources recover independently', async () => {
  async function replace(path, contents) {
    await writeFile(path + '.next', contents)
    await rename(path + '.next', path)
  }
  const counts = await request('/healthz')
  const bad = catalog.replace('paper-map', 'paper-mop')
  assert.notEqual(catalog, bad)
  await replace(skills, bad)
  assert.deepEqual(await request('/healthz', {}, 503), { ok: false })
  const failure = await call('find_skills', '/paper-map')
  assert.equal(failure.isError, true)
  assert.ok(!failure.content[0].text.includes('paper-map'))
  assert.equal((await call('search_manual', 'PDF')).isError, false)
  await replace(skills, catalog)
  await replace(book, manual.replace(/<details [\s\S]*?<\/details>/, ''))
  assert.deepEqual(await request('/healthz'), { ...counts, chapters: counts.chapters - 1 })
  await replace(book, '')
  assert.equal((await call('search_manual', 'PDF')).isError, true)
  assert.equal((await call('find_skills', '/paper-map')).isError, false)
  await replace(book, manual)
  assert.deepEqual(await request('/healthz'), counts)
})
