/** Repack the *static* Noto Serif SC 400 slices as lossless gzip SFNT, never embed WOFF2 directly. */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import decompress from 'wawoff2/decompress.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const folder = join(root, 'node_modules', '@fontsource', 'noto-serif-sc')
const katex = join(root, 'node_modules', 'katex')
const target = join(root, 'public', 'pdf-fonts')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const pack = (bytes) => gzipSync(bytes, { level: 9 })
async function put(dest, name, body) {
  const file = join(dest, name)
  const old = await readFile(file).catch(() => null)
  const data = Buffer.from(body)
  if (!old?.equals(data)) await writeFile(file, data)
}

export async function preparePdfFonts(dest = target) {
  const css = await readFile(join(folder, '400.css'), 'utf8')
  const font = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'))
  const math = JSON.parse(await readFile(join(katex, 'package.json'), 'utf8'))
  await mkdir(dest, { recursive: true })
  const parts = []
  let size = 0
  for (const [, block] of css.matchAll(/@font-face\s*\{([^}]+)\}/g)) {
    const filename = block.match(/url\(\.\/files\/([\w.-]+\.woff2)\)/)?.[1]
    const ranges = [...block.matchAll(/U\+([\da-f]+)(?:-([\da-f]+))?/gi)].map(([, a, b]) => [
      parseInt(a, 16),
      parseInt(b || a, 16),
    ])
    if (!filename || !ranges.length) throw new Error('字体分片元数据缺失，请检查 Fontsource 包。')
    const raw = await decompress(await readFile(join(folder, 'files', filename)))
    if (raw[0] !== 0 || raw[1] !== 1 || raw[2] !== 0 || raw[3] !== 0)
      throw new Error('不支持该字体轮廓格式。')
    const payload = pack(raw)
    const file = 'noto-' + String(parts.length + 1).padStart(3, '0') + '.bin'
    await put(dest, file, payload)
    size += payload.length
    parts.push({ file, ranges, sha256: hash(payload) })
  }
  if (!parts.length) throw new Error('未找到可用的 Noto Serif SC 字体。')
  const style = await readFile(join(katex, 'dist', 'katex.min.css'), 'utf8')
  const data = {}
  for (const [, file] of style.matchAll(/url\(fonts\/([\w.-]+\.woff2)\)/g)) {
    data[file] =
      'data:font/woff2;base64,' + (await readFile(join(katex, 'dist', 'fonts', file))).toString('base64')
  }
  if (!Object.keys(data).length) throw new Error('未找到本地 KaTeX 字体。')
  const inline = style.replace(
    /url\(fonts\/([^)]*)\)/g,
    (_, name) => 'url(' + (data[name] ?? 'data:,') + ')',
  )
  const equation = pack(inline)
  await put(dest, 'math.bin', equation)
  await put(dest, 'OFL.txt', await readFile(join(folder, 'LICENSE')))
  await put(dest, 'KaTeX-LICENSE.txt', await readFile(join(katex, 'LICENSE')))
  await put(dest, 'pdf-lib-LICENSE.txt', await readFile(join(root, 'node_modules/pdf-lib/LICENSE.md')))
  await put(dest, 'wawoff2-LICENSE.txt', await readFile(join(root, 'node_modules/wawoff2/LICENSE')))
  await put(dest, 'fontkit-NOTICE.txt', await readFile(join(root, 'src/pdf-export/fontkit-NOTICE.txt')))
  await put(
    dest,
    'SOURCES.txt',
    [
      'Lingyuan offline PDF export',
      'Noto Serif SC • Fontsource ' + font.version + ' • https://fontsource.org/fonts/noto-serif-sc',
      'Regular weight only. Original WOFF2 slices are decoded to TrueType and losslessly gzip-compressed. No new outlines.',
      'SIL Open Font License 1.1. See OFL.txt.',
      'KaTeX ' +
        math.version +
        ' • https://katex.org/ • MIT. Local formula stylesheet with inlined font resources.',
      'pdf-lib • https://pdf-lib.js.org/ • MIT.',
      '@pdf-lib/fontkit • https://github.com/Hopding/fontkit • MIT, derived from fontkit.',
      'Build-only WOFF2 decoder • https://github.com/fontello/wawoff2 • MIT.',
    ].join('\n') + '\n',
  )
  await put(
    dest,
    'index.json',
    JSON.stringify({ version: 1, font: font.version, math: hash(equation), parts }),
  )
  console.log(
    '离线 PDF 字体 · ' + parts.length + ' 片 · ' + ((size + equation.length) / 1048576).toFixed(2) + ' MiB',
  )
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await preparePdfFonts()
