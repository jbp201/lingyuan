import { build } from 'esbuild'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { Script } from 'node:vm'

const root = fileURLToPath(new URL('../', import.meta.url))
const page = resolve(root, 'site/workshop.html')
const dir = resolve(root, 'site/workshop')
const ids = ['cargo', 'drone', 'lamp', 'port']
const checking = process.argv.includes('--check')
const read = (name) => readFile(resolve(dir, name))
const text = async (name) => (await read(name)).toString('utf8')
const normalized = (value) => value.replaceAll('\r\n', '\n').trim()
const ensure = (condition, message) => {
  if (!condition) throw new Error(message)
}
const html = await readFile(page, 'utf8')
const controller = await text('app.js')
new Script(controller, { filename: 'workshop/app.js' })
const css = await text('workshop.css')
const license = await text('three-LICENSE.txt')
const installed = await readFile(resolve(root, 'node_modules/three/LICENSE'), 'utf8')
ensure(
  normalized(license) === normalized(installed),
  'Please refresh site/workshop/three-LICENSE.txt from the installed Three.js version.',
)
ensure(
  !/<script(?![^>]*\bsrc=)|\son\w+=|<style\b|\sstyle=/i.test(html),
  'Use only external first-party scripts and styles.',
)
ensure(
  !/(?:href|src)=["'](?:https?:|\/\/)|url\(["']?(?:https?:|\/\/)/i.test(html + css),
  'Workshop resources must be self-hosted.',
)
const offlineTag = '<!-- offline-models -->'
ensure(html.includes(offlineTag), 'Missing offline model script marker.')

// Resolve links as they are served under the gateway prefix. Raw local file
// paths and root-relative URLs can appear to work in a standalone dev server.
const publicPage = new URL('https://workshop.test/lingyuan/workshop.html')
function references(markup) {
  return Array.from(markup.matchAll(/(?:href|src)=["']([^"']+)["']/g), (match) => match[1])
    .filter((value) => !value.startsWith('#'))
    .map((value) => {
      const url = new URL(value, publicPage)
      ensure(
        url.origin === publicPage.origin && url.pathname.startsWith('/lingyuan/'),
        'Invalid workshop URL: ' + value,
      )
      return { file: url.pathname.slice('/lingyuan/'.length) || 'index.html', hash: url.hash.slice(1) }
    })
}
for (const { file, hash } of references(html)) {
  if (file === 'workshop/lingyuan-workshop.zip') continue
  const data = await readFile(resolve(root, 'site', file))
  if (hash)
    ensure(data.toString('utf8').includes('id="' + hash + '"'), 'Missing destination: ' + file + '#' + hash)
}

const result = await build({
  absWorkingDir: root,
  entryPoints: ['site/workshop/engine.js'],
  platform: 'browser',
  format: 'iife',
  globalName: 'LingyuanWorkshop',
  target: ['chrome100', 'firefox105', 'safari16'],
  charset: 'utf8',
  minify: true,
  legalComments: 'eof',
  banner: { js: '/*! Three.js\n' + normalized(license) + '\n*/' },
  bundle: true,
  treeShaking: true,
  write: false,
  metafile: true,
})
for (const key of Object.keys(result.metafile.inputs)) {
  const path = key.replaceAll('\\', '/')
  ensure(
    path === 'site/workshop/engine.js' || path.startsWith('node_modules/three/'),
    'Unexpected bundled dependency: ' + path,
  )
}
const runtime = result.outputFiles[0].contents

function readSeries(doc, binary, index, size) {
  const accessor = doc.accessors[index]
  const view = doc.bufferViews[accessor.bufferView]
  const start = 28 + binary.readUInt32LE(12) + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
  const stride = view.byteStride ?? size * 4
  ensure(
    accessor.type === (size === 1 ? 'SCALAR' : 'VEC3') &&
      accessor.componentType === 5126 &&
      accessor.count <= 1000,
    'Unsupported assembly samples.',
  )
  return Array.from({ length: accessor.count }, (_, i) =>
    Array.from({ length: size }, (_, j) => binary.readFloatLE(start + stride * i + 4 * j)),
  )
}
function checkAssembly(kit, source, project, binary, doc, original) {
  const names = [
    '引航灯动画.glb',
    '引航灯动作项目.ly3d',
    '引航灯编排.lyexplode.json',
    '备料与工序.xlsx',
    '分步图解.pdf',
    '展开图.png',
    '先读我.txt',
    'LICENSE.txt',
    'OFL.txt',
  ]
  const expected = new Set(names)
  const sample = unzipSync(kit, {
    filter: (entry) => {
      ensure(
        expected.delete(entry.name) && entry.originalSize > 0 && entry.originalSize < 2 * 1024 * 1024,
        'Unexpected lamp sample entry: ' + entry.name,
      )
      return true
    },
  })
  ensure(
    !expected.size && binary.equals(sample[names[0]]) && project.equals(sample[names[1]]),
    'Project / GLB in the lamp kit must match the player exactly.',
  )
  const decode = (name) => new TextDecoder().decode(sample[name])
  const plan = JSON.parse(decode(names[2]))
  const publishedText = [
    project.toString('utf8'),
    decode(names[2]),
    decode(names[6]),
    JSON.stringify(doc),
  ].join('\n')
  ensure(
    !/(?:file:\/\/|[a-z]:[\\/]|\/Users\/|\/home\/|\.private[\\/]|localhost|127\.0\.0\.1|Bearer\s|api[_-]?key|password|sourceMappingURL)/i.test(
      publishedText,
    ),
    'Check the sample for local paths and private data.',
  )
  const signature = (scene) =>
    JSON.stringify(
      scene.parts.map(({ id, parent, ...part }) => [
        scene.parts.findIndex((row) => row.id === parent),
        part,
      ]),
      (_, value) => (typeof value === 'number' ? Number(value.toPrecision(12)) : value),
    )
  ensure(
    signature(source) === signature(original),
    'The demonstration must use the original lamp geometry.',
  )
  const clip = source.animations[0]
  const first = html.match(/<section\s+id="assembly"[^>]*>/)?.[0] ?? ''
  const rows = Array.from(html.matchAll(/<button\b[^>]*data-code="A\d+"[^>]*>/g), (m) => m[0])
  const attr = (tag, key) => new RegExp('data-' + key + '="([^"]+)"').exec(tag)?.[1]
  const moving = plan.units.filter((u) => u.step > 0)
  ensure(
    plan.format === 'lingyuan.explode' &&
      plan.version === 1 &&
      plan.fps === 30 &&
      plan.unit === 'm' &&
      Number(attr(first, 'total')) === plan.endFrame &&
      Number(attr(first, 'open')) === plan.expandedFrame &&
      clip.frames === plan.endFrame &&
      source.animations.length === 1 &&
      clip.tracks.length === 4 &&
      moving.length === 4 &&
      rows.length === 4 &&
      attr(first, 'title') === source.title,
    'Invalid assembly timeline.',
  )
  const quantity = plan.items.reduce((n, item) => n + item.instances.length, 0)
  ensure(
    plan.units.length === 5 &&
      plan.items.length === 27 &&
      quantity === 60 &&
      quantity === source.parts.filter((part) => part.kind !== 'group').length,
    'Invalid lamp inventory.',
  )
  const meshIds = new Set(source.parts.filter((p) => p.kind !== 'group').map((p) => p.id))
  const targets = ['P001', 'P011', 'P014', 'P018', 'P027']
  for (const code of targets)
    ensure(
      doc.nodes.some((node) => node.mesh != null && node.name?.startsWith(code + ' ')),
      'Missing lamp guide point: ' + code,
    )
  const parent = new Map(source.parts.map((part) => [part.id, part.parent]))
  const layer = new Map(doc.nodes.filter((n) => n.extras?.part).map((n) => [n.extras.part, n.name]))
  const assembly = new Map(plan.units.map((unit) => [unit.id, unit.code]))
  for (const row of plan.items) {
    ensure(row.quantity === row.instances.length, 'Inconsistent part count: ' + row.code)
    for (const item of row.instances) {
      ensure(
        meshIds.delete(item.id) && layer.get(item.id)?.startsWith(row.code + ' '),
        'Unknown, repeated or mislabelled lamp part.',
      )
      let id = item.id
      for (let i = 0; i < parent.size && parent.get(id); i++) id = parent.get(id)
      ensure(assembly.get(id) === item.unit, 'Incorrect lamp group: ' + row.code)
    }
  }
  for (const unit of plan.units) {
    const node = doc.nodes.find((n) => n.extras?.part === unit.id)
    const members = plan.items.flatMap((item) => item.instances).filter((ref) => ref.unit === unit.code)
    ensure(
      node?.name.startsWith(unit.code + ' ') && members.length === unit.quantity,
      'Incorrect lamp label: ' + unit.code,
    )
    if (!unit.step) {
      ensure(unit.code === 'A01', 'Only the lamp base is fixed.')
      continue
    }
    const tag = rows[unit.step - 1]
    ensure(
      tag &&
        attr(tag, 'code') === unit.code &&
        Number(attr(tag, 'start')) === unit.start &&
        Number(attr(tag, 'end')) === unit.end &&
        Number(attr(tag, 'qty')) === unit.quantity &&
        attr(tag, 'out') &&
        attr(tag, 'in'),
      'Incorrect lesson cue: ' + unit.code,
    )
    const track = clip.tracks.find((t) => t.part === unit.id)
    ensure(
      track &&
        track.keys.some((k) => k.frame === unit.end && k.offset.every((v, i) => v === unit.translation[i])),
      'Project displacement mismatch.',
    )
    const anim = doc.animations[0]
    const channel = anim.channels.find(
      (c) => c.target.node === doc.nodes.indexOf(node) && c.target.path === 'translation',
    )
    const sampler = anim.samplers[channel.sampler]
    const times = readSeries(doc, binary, sampler.input, 1)
    const values = readSeries(doc, binary, sampler.output, 3)
    const base = source.parts.find((p) => p.id === unit.id).position
    ensure(
      times.length === values.length &&
        times.length > 1 &&
        times.every(([t], i) => Number.isFinite(t) && (!i || t > times[i - 1][0])),
      'Invalid GLB samples.',
    )
    const timeline = new Map(times.map(([time], i) => [Math.round(time * 30), values[i]]))
    for (const key of track.keys) {
      const sample = timeline.get(key.frame)
      ensure(
        sample && sample.every((v, i) => Math.abs(base[i] + key.offset[i] - v) < 0.00001),
        'Incorrect GLB stop: ' + unit.code,
      )
    }
    for (const [frame, pos] of timeline) {
      const other = timeline.get(clip.frames - frame)
      ensure(
        other && pos.every((v, i) => Math.abs(v - other[i]) < 0.00001),
        'The return leg must retrace every pose.',
      )
    }
  }
  ensure(
    Buffer.from(sample[names[4]]).subarray(0, 5).toString() === '%PDF-' &&
      sample[names[3]][0] === 80 &&
      sample[names[5]][0] === 137,
    'Invalid lesson documents.',
  )
  return { kit: kit.length, quantity, units: plan.units.length, items: plan.items.length }
}

// Preserve the exact authored project and the tested GLB. No procedural regeneration or remote reads.
const files = {
  'workshop/runtime.js': runtime,
  'workshop/app.js': strToU8(controller),
  'workshop/LICENSE.txt': await read('LICENSE.txt'),
  'workshop/three-LICENSE.txt': strToU8(license),
  'workshop/media/OFL.txt': await read('media/OFL.txt'),
  'workshop/media/mark.svg': await read('media/mark.svg'),
}
const embedded = {}
const guide = [
  '灵元 3D 创作工坊',
  '',
  '先完整解压，再用浏览器打开 workshop.html。模型数据已随包提供，无需联网。',
  '单指或鼠标拖动旋转，双指或滚轮缩放。可切换动作、调整速度、暂停和逐帧查看。',
  '浏览器需要 WebGL 2 才能交互。未启用时会显示静态预览，模型和项目仍可使用。',
  '点「试拆引航灯」可切换拆解和复装。点步骤停在对应位置，点「重播」单独回看本步。未启用 WebGL 2 时也能逐步查看图解。',
  '完整装拆资料在 workshop/models/explode.sample.zip，另含八页图解、Excel 清单和编排 JSON。',
  '',
  '在灵元创作工坊导入 .ly3d 可编辑部件与动作。在游戏引擎中导入 .motion.glb 播放动画。',
  '原始文件保存在 workshop/models 文件夹。四件作品可分别使用。',
  '',
]
for (const id of [...ids, 'explode']) {
  const demo = id === 'explode'
  const project = await read('models/' + id + '.ly3d')
  const binary = await read('models/' + id + '.motion.glb')
  const source = JSON.parse(project)
  ensure(
    source.format === 'lingyuan.scene' && source.version === 1 && source.animations?.length,
    'Invalid project: ' + id,
  )
  ensure(!source.assets.length, 'Use only the original procedural geometry.')
  ensure(
    binary.readUInt32LE(0) === 0x46546c67 &&
      binary.readUInt32LE(4) === 2 &&
      binary.readUInt32LE(8) === binary.length &&
      binary.readUInt32LE(16) === 0x4e4f534a,
    'Invalid GLB: ' + id,
  )
  const doc = JSON.parse(binary.subarray(20, 20 + binary.readUInt32LE(12)))
  ensure(
    doc.animations?.length === source.animations.length &&
      !doc.images?.length &&
      doc.buffers.every((b) => !b.uri),
    'Expected a self-contained animated model: ' + id,
  )
  for (const [i, clip] of source.animations.entries()) {
    const motion = doc.animations[i]
    const targets = new Set(
      clip.tracks.flatMap((t) => ['translation', 'rotation', 'scale'].map((key) => t.part + '/' + key)),
    )
    ensure(motion.name === clip.name && motion.channels.length === targets.size, 'Clip mismatch: ' + id)
    for (const channel of motion.channels) {
      const { node, path } = channel.target
      ensure(targets.delete(doc.nodes[node].extras.part + '/' + path), 'Animation target mismatch: ' + id)
      const sampler = motion.samplers[channel.sampler]
      const input = doc.accessors[sampler.input]
      ensure(
        input.min[0] === 0 && Math.abs(input.max[0] - clip.frames / 30) < 0.0001,
        'Animation length mismatch: ' + id,
      )
    }
  }
  const faces = doc.nodes.reduce((total, node) => {
    if (node.mesh == null) return total
    return (
      total +
      doc.meshes[node.mesh].primitives.reduce(
        (count, p) => count + doc.accessors[p.indices ?? p.attributes.POSITION].count / 3,
        0,
      )
    )
  }, 0)
  const facts = {
    layers: source.parts.length,
    faces,
    motions: source.animations.length,
    project: project.length,
    glb: binary.length,
  }
  const kit = demo ? await read('models/explode.sample.zip') : undefined
  if (kit) {
    const original = JSON.parse(files['workshop/models/lamp.ly3d'])
    Object.assign(facts, checkAssembly(kit, source, project, binary, doc, original))
    files['workshop/models/explode.sample.zip'] = kit
  }
  const record = new RegExp('\\b' + id + ':\\s*\\{([^{}]+)\\}').exec(controller)?.[1] ?? ''
  for (const [key, value] of Object.entries(facts)) {
    ensure(
      new RegExp('\\b' + key + ':\\s*' + value + '\\b').test(record),
      'Update app.js ' + id + '.' + key + ' to ' + value,
    )
  }
  ensure(
    (demo ? html.includes('href="#explode"') : html.includes('data-id="' + id + '"')) &&
      html.includes(source.title),
    'Missing workshop entry ' + id,
  )
  const images = demo ? Array.from({ length: 5 }, (_, i) => '-' + i + '.webp') : ['.webp', '-thumb.webp']
  for (const suffix of images) {
    const poster = await read('media/' + id + suffix)
    ensure(poster.subarray(8, 12).toString() === 'WEBP', 'Invalid image ' + id)
    files['workshop/media/' + id + suffix] = poster
  }
  files['workshop/models/' + id + '.ly3d'] = project
  files['workshop/models/' + id + '.motion.glb'] = binary
  embedded[id] = { asset: binary.toString('base64'), project: project.toString('base64') }
  if (kit) embedded[id].kit = kit.toString('base64')
  guide.push(id + '    ' + source.title + '    ' + source.animations.map((c) => c.name).join('、'))
}

// A classic script gives file:// pages access to the verified bytes without fetch or a local server.
files['workshop/offline-models.js'] = strToU8('window.LY_OFFLINE=' + JSON.stringify(embedded) + ';\n')
files['workshop.html'] = strToU8(
  html
    .replace(offlineTag, '<script defer src="./workshop/offline-models.js"></script>')
    .replace(/<link\b[^>]*rel="preload"[^>]*>/g, '')
    .replace(/<a\b[^>]*\bdata-online\b[^>]*>[\s\S]*?<\/a>/g, (tag) =>
      tag.includes('class="logo"') ? tag.replace('href="./"', '') : '',
    ),
)
const font = await read('media/manrope.woff2')
files['workshop/workshop.css'] = strToU8(
  css.replace('./media/manrope.woff2', 'data:font/woff2;base64,' + font.toString('base64')),
)
files['开始体验.txt'] = strToU8('\uFEFF' + guide.join('\r\n') + '\r\n')
for (const { file } of references(new TextDecoder().decode(files['workshop.html'])))
  ensure(Object.hasOwn(files, file), 'Missing offline resource: ' + file)
const archive = zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) })
for (const [name, data] of [
  ['runtime.js', runtime],
  ['lingyuan-workshop.zip', archive],
]) {
  if (checking) ensure((await read(name)).equals(data), 'Rebuild stale workshop output: ' + name)
  else await writeFile(resolve(dir, name), data)
}
console.log(
  'Workshop ' +
    (checking ? 'verified' : 'built') +
    '. Four projects plus the lamp disassembly, ' +
    runtime.length +
    ' bytes of runtime, ' +
    archive.length +
    ' bytes offline.',
)
