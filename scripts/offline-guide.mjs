import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { handbook } from './handbook.mjs'
const version =
  process.argv[2] ||
  process.env.LINGYUAN_VERSION ||
  JSON.parse(await readFile('package.json', 'utf8')).version
if (!/^\d+\.\d+\.\d+([.-][a-zA-Z0-9]+)*$/.test(version)) throw new Error('Invalid version')
const dir = join('release', version)
await mkdir(dir, { recursive: true })
const site = 'https://tonkenbyg.com/lingyuan/'
const media = new Map()
async function load(doc) {
  let html = await readFile('site/' + doc + '.html', 'utf8')
  for (const [ref] of html.matchAll(/\.\/media\/[a-zA-Z0-9_-]+\.(?:svg|webp)/g)) {
    if (!media.has(ref)) {
      const data = await readFile(join('site', ref))
      media.set(
        ref,
        (ref.endsWith('svg') ? 'data:image/svg+xml' : 'data:image/webp') +
          ';base64,' +
          data.toString('base64'),
      )
    }
  }
  return html
}
const main = await load('guide')
const privacy = await load('privacy')
const style = (await readFile('site/style.css', 'utf8'))
  .replace(/@font-face\{[^}]+\}/, '')
  .replaceAll("url('./media/academy.webp')", 'none')
const content = privacy.match(/<article>([\s\S]*?)<\/article>/)[1]
const manual = await handbook(version)
const bookStyle = await readFile('site/handbook.css', 'utf8')
const bookScript = await readFile('site/handbook.js', 'utf8')
let html = main.replace(
  '</article>',
  () =>
    '<hr>' +
    manual +
    '<hr><section id="privacy">' +
    content.replace('id="link"', 'id="privacy-link"') +
    '</section></article>',
)
// Embed media first. The tab icon also uses href, just like an ordinary link.
for (const [ref, value] of media) html = html.replaceAll(ref, value)
html = html
  .replace(
    '<link rel="stylesheet" href="./style.css">',
    () => '<style>' + style + '\n' + bookStyle + '</style>',
  )
  .replace('</body>', () => '<script>' + bookScript + '</script></body>')
  .replaceAll('href="./manual.html"', 'href="#handbook"')
  .replaceAll('href="./manual.html#chapter-', 'href="#chapter-')
  .replaceAll('href="./guide.html"', 'href="#install"')
  .replaceAll('href="./privacy.html"', 'href="#privacy"')
  .replaceAll('href="./', 'href="' + site)
  .replace(/LINGYUAN \/ \d+\.\d+(?:\.\d+)?/, 'LINGYUAN / ' + version)
if (html.includes('src="./') || html.includes('href="./') || /<link\b[^>]*href="https?:/i.test(html))
  throw Error('Missing offline assets')
await writeFile(join(dir, 'Lingyuan-' + version + '-Guide.html'), html)
console.log('Offline guide', media.size, 'embedded assets')
