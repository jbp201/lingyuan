import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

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
  '',
  '在灵元创作工坊导入 .ly3d 可编辑部件与动作。在游戏引擎中导入 .motion.glb 播放动画。',
  '原始文件保存在 workshop/models 文件夹。四件作品可分别使用。',
  '',
]
for (const id of ids) {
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
  const record = new RegExp('\\b' + id + ':\\s*\\{([^{}]+)\\}').exec(controller)?.[1] ?? ''
  for (const [key, value] of Object.entries(facts)) {
    ensure(
      new RegExp('\\b' + key + ':\\s*' + value + '\\b').test(record),
      'Update app.js ' + id + '.' + key + ' to ' + value,
    )
  }
  ensure(
    html.includes('data-id="' + id + '"') && html.includes(source.title),
    'Missing workshop entry ' + id,
  )
  for (const suffix of ['.webp', '-thumb.webp']) {
    const poster = await read('media/' + id + suffix)
    ensure(poster.subarray(8, 12).toString() === 'WEBP', 'Invalid image ' + id)
    files['workshop/media/' + id + suffix] = poster
  }
  files['workshop/models/' + id + '.ly3d'] = project
  files['workshop/models/' + id + '.motion.glb'] = binary
  embedded[id] = { asset: binary.toString('base64'), project: project.toString('base64') }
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
    '. Four projects, ' +
    runtime.length +
    ' bytes of runtime, ' +
    archive.length +
    ' bytes offline.',
)
