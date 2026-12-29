import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createElement as el } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { entries } from '../src/manual/directory.ts'

const available = new Set(entries.map(([slug]) => slug))
// GFM table alignment normally renders as inline CSS. The published site
// uses a self-only style policy, so keep alignment in the shared style sheet.
const cell =
  (tag) =>
  ({ children, style }) =>
    el(tag, { 'data-align': style?.textAlign }, children)
function link(href = '') {
  const match = /^(?:\.\/)?([a-z0-9-]+)\.md(?:#.*)?$/.exec(href)
  if (match && available.has(match[1])) return '#chapter-' + match[1]
  if (/^https:\/\//i.test(href)) return href
  return 'https://github.com/jbp201/lingyuan/tree/main/docs'
}
const components = {
  h1: ({ children }) => el('h3', {}, children),
  h2: ({ children }) => el('h4', {}, children),
  h3: ({ children }) => el('h5', {}, children),
  h4: ({ children }) => el('h6', {}, children),
  a: ({ href, children }) => el('a', { href: link(href), rel: 'noreferrer' }, children),
  img: ({ alt }) => el('span', {}, alt),
  table: ({ children }) => el('div', { className: 'book-table' }, el('table', {}, children)),
  th: cell('th'),
  td: cell('td'),
}
export async function handbook(version) {
  const items = await Promise.all(
    entries.map(async ([slug, title, hint], index) => {
      const raw = await readFile('docs/' + slug + '.md', 'utf8')
      const number = String(index + 1).padStart(2, '0')
      return el(
        'details',
        { id: 'chapter-' + slug, className: 'book-entry', key: slug },
        el(
          'summary',
          {},
          el('span', { className: 'book-num' }, number),
          el('span', { className: 'book-title' }, el('b', {}, title), el('small', {}, hint)),
          el('span', { className: 'book-toggle', 'aria-hidden': 'true' }, '+'),
        ),
        el(
          'div',
          { className: 'book-body' },
          el(
            Markdown,
            { remarkPlugins: [gfm], components, skipHtml: true },
            raw.replace(/^# [^\n]+\n/, '').trim(),
          ),
          el('a', { href: '#handbook', className: 'book-top' }, '回到手册目录 ↑'),
        ),
      )
    }),
  )
  return renderToStaticMarkup(
    el(
      'section',
      { className: 'ly-book', id: 'handbook', 'aria-label': '完整使用手册' },
      el(
        'div',
        { className: 'book-heading' },
        el('h2', {}, '灵元使用手册'),
        el('span', {}, version + ' · ' + items.length + ' 章'),
      ),
      el('p', {}, '按工具名或操作搜索，可以输入多个关键词。搜索只在此页面中进行。'),
      el(
        'div',
        { className: 'book-query' },
        el('input', {
          type: 'search',
          placeholder: '例如　项目接力、答辩、公式、撤销',
          autoComplete: 'off',
          'aria-label': '搜索完整手册',
          id: 'book-q',
        }),
        el('button', { type: 'button', id: 'book-reset' }, '清空'),
        el('button', { type: 'button', id: 'book-expand' }, '全部展开'),
      ),
      el('span', { id: 'book-count', 'aria-live': 'polite' }, '共 ' + items.length + ' 章'),
      ...items,
      el(
        'p',
        { id: 'book-empty', hidden: true },
        '没有找到对应操作。可以改用更短的关键词，或打开完整目录。',
      ),
    ),
  )
}
export async function webHandbook(version) {
  const guide = await readFile('site/guide.html', 'utf8')
  const head = guide
    .slice(0, guide.indexOf('<main'))
    .replace(/<title>.*?<\/title>/, '<title>完整使用手册 · 灵元</title>')
    .replace('</head>', '<link rel="stylesheet" href="./handbook.css"></head>')
  const footer = guide
    .slice(guide.indexOf('<footer'))
    .replace('</body>', '<script defer src="./handbook.js"></script></body>')
  const nav = renderToStaticMarkup(
    el(
      'aside',
      { 'aria-label': '跳到章节' },
      ...entries.map(([id, title], i) =>
        el('a', { href: '#chapter-' + id, key: id }, String(i + 1).padStart(2, '0') + '　' + title),
      ),
    ),
  )
  return (
    head +
    '<main class="document wrap ly-book-web">' +
    nav +
    '<article>' +
    (await handbook(version)) +
    '</article></main>' +
    footer
  )
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version =
    process.argv[2] ||
    process.env.LINGYUAN_VERSION ||
    JSON.parse(await readFile('package.json', 'utf8')).version
  if (!/^\d+\.\d+\.\d+(?:[.-][a-z0-9]+)*$/i.test(version)) throw Error('Invalid version')
  const page = await webHandbook(version)
  await writeFile('site/manual.html', page)
  console.log('Handbook', version, entries.length, 'chapters')
}
