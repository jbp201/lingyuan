import { checkedFiles, type FileSet } from '../../delivery/files'
import { digest } from '../../transfer/shared'
import { dependency, preparePage } from '../preview'
import { maxPage, stepsFor, type Job, type Report, type Step } from './contract'

export type Copy = { owner: string; thread: string; run: string; set: FileSet }

export function revision(copy: Copy, steps: Step[]) {
  const { owner, thread, run, set } = copy
  return digest(
    new TextEncoder().encode(
      JSON.stringify([owner, thread, run, set.id, set.files.map((f) => [f.path, f.text]), steps]),
    ),
  )
}

export async function snapshot(copy: Copy, steps: unknown, call: string, manual: boolean) {
  const { owner, run, set } = copy
  if (!set || set.localCopy || set.extracted || !/^[a-f0-9-]{36}$/i.test(set.id))
    throw Error('只能核对本轮新生成的网页副本。')
  const files = checkedFiles(set.files)
  const pages = files.filter((f) => /\.html?$/i.test(f.path))
  if (pages.length !== 1) throw Error('请先用 create_files 交付只有一个 HTML 入口的小网页。')
  const entry = pages[0]
  const recipe = stepsFor(steps)
  if (entry.text.length > maxPage) throw Error('网页过长，请将入口和脚本、样式合计控制在 12 万个字符内。')
  const loaded = new Map([[entry.path, entry.text]])
  const page = await preparePage(entry, async (path) => {
    const file = files.find((f) => f.path === path)
    if (!file) throw Error('同一组交付文件中缺少页面所需的本地脚本或样式。')
    loaded.set(file.path, file.text)
    return file.text
  })
  const check = document.createElement('template')
  check.innerHTML = page.html
  for (const node of check.content.querySelectorAll('script[src],link[rel="stylesheet"][href]')) {
    const raw = node.getAttribute('src') || node.getAttribute('href') || ''
    const path = dependency(entry.path, raw)
    if (!path || !page.files.has(raw) || !(node.localName === 'script' ? /\.m?js$/i : /\.css$/i).test(path))
      throw Error('网页复核只装入同一组文件里的相对路径脚本和样式，请移除外部依赖。')
  }
  if (
    page.files.size > 12 ||
    [...page.files.values()].reduce((n, text) => n + text.length, page.html.length) > maxPage
  )
    throw Error('网页复核最多装入 12 项本地依赖，合计不超过 12 万个字符。')
  const trial = { html: page.html, dependencies: [...page.files], steps: recipe }
  const job: Job = { owner, run, call, manual, trial }
  const version = await revision(copy, recipe)
  return { job, source: [...loaded], version }
}

const labels = {
  fill: '输入',
  click: '点击',
  text: '文字等于',
  visible: '可见',
  hidden: '已隐藏',
  checked: '已选中',
  unchecked: '未选中',
  enabled: '可操作',
  disabled: '已禁用',
}
export function describe(step: Step) {
  return '#' + step.id + ' · ' + labels[step.op] + (step.value ? '「' + step.value + '」' : '')
}

const detail = {
  ok: '已观察到预期变化',
  missing: '找不到指定元素',
  duplicate: '元素编号重复',
  invisible: '控件不可见或被遮挡',
  unsupported: '不支持此控件或输入',
  mismatch: '未观察到预期结果',
  unchanged: '操作前已满足条件，无法证明这次操作生效',
  runtime: '页面运行时出错',
  limit: '控制台输出过多，核对中止',
  blocked: '页面触发了隔离限制',
  timeout: '超过 8 秒，已停止',
  stopped: '已停止',
  unavailable: '未能核实本次运行，请在原电脑重新核对',
}
export function outcome(report: Report, total: number) {
  if (report.code === 'ok') return total + ' 步通过 · ' + detail.ok
  const step =
    report.done < total &&
    !['timeout', 'stopped', 'unavailable', 'blocked', 'limit', 'runtime'].includes(report.code)
      ? '第 ' + (report.done + 1) + ' 步 · '
      : ''
  return (
    step +
    detail[report.code] +
    (report.errors ? '（' + (report.errors >= 99 ? '99+' : report.errors) + ' 条）' : '')
  )
}
