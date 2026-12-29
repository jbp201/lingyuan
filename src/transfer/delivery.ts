import { unzipSync, zipSync } from 'fflate'
import { loadBoard } from '../board/library'
import type { Note } from '../core/types'
import { flushStudioItem, loadWork } from '../studio/library'
import { fileStem, type StudioContent } from '../studio/model'
import type {
  Entry,
  Job,
  Manifest,
  Mode,
  Receipt,
  RecordItem,
  Reviewed,
  Review,
  TransferProps,
} from './contracts'
import { deliveryCopy, getNote } from './review'
import {
  check,
  dateStamp,
  decode,
  digest,
  encode,
  errText,
  folders,
  inputLimit,
  jsonBytes,
  labels,
  numbered,
  progress,
  sizeText,
} from './shared'
import { BundleWriter } from './writer'

type Context = Pick<TransferProps, 'scope' | 'notes' | 'saveFile'>
export interface DeliveryOptions {
  title: string
  /** Delivery copies only. No auto-redaction of body text or source PDFs. */
  reduce: boolean
  /** Explicit, per-workset opt-in. Reduced copies never include this material. */
  readingNotes?: readonly string[]
}

function noteSnapshot(note: Note) {
  const { id, title, content, tags, created, updated, source, project } = note
  return {
    format: 'lingyuan.note',
    version: 1,
    note: { id, title, content, tags, created, updated, source, project },
  }
}

function stripOtherReadings(content: StudioContent, selected: Set<string>) {
  const sources =
    content.kind === 'research' ? content.sources : content.kind === 'document' ? content.references : []
  for (const source of sources)
    if (source.readings) source.readings = source.readings.filter((link) => selected.has(link.documentId))
}

// Operates only on our freshly generated .lywork. Avoid packaging the titles and IDs of PDFs the
// user left unchecked. The original Studio document remains untouched.
async function migrationItem(scope: string, row: Reviewed, selected: Set<string>) {
  const { exportStudioItem } = await import('../studio/transfer')
  const raw = await exportStudioItem(row.originId, scope)
  if (row.linked.every((id) => selected.has(id))) return raw
  const parts = unzipSync(raw)
  const info = JSON.parse(decode(parts['manifest.json']))
  if (info.format !== 'lingyuan.studio' || info.version !== 1)
    throw new Error('作品格式已更新，请升级迁移工具。')
  const snapshot = JSON.parse(decode(parts['work.json']))
  stripOtherReadings(snapshot.content, selected)
  const payload = jsonBytes(snapshot)
  const header = jsonBytes({ ...info, body: await digest(payload) })
  return zipSync({ 'manifest.json': header, 'work.json': payload }, { level: 4 })
}

function pathTitle(value: string) {
  const short = fileStem(value)
    .replace(/[\r\n\t]/g, ' ')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
    .slice(0, 65)
  return short.replace(/[\uD800-\uDBFF]$/, '').replace(/[ .]+$/, '') || '未命名'
}
export function deliverTitle(row: Reviewed, i: number, reduce: boolean) {
  return reduce ? labels[row.kind] + '-' + numbered(i) : row.title
}
function pathFor(item: RecordItem, i: number, extension: string) {
  const stem = pathTitle(item.title)
  const path = stem === labels[item.kind] + '-' + numbered(i) ? stem : numbered(i) + '-' + stem
  return folders[item.kind] + '/' + path + '.' + extension
}

async function generate(
  context: Context,
  writer: BundleWriter,
  row: Reviewed,
  i: number,
  mode: Mode,
  reduce: boolean,
  selected: Set<string>,
  catalogues: Set<string>,
  personal: boolean,
  job: Job,
): Promise<RecordItem> {
  if (row.problem) throw new Error(row.problem)
  const { scope } = context
  const title = deliverTitle(row, i, reduce)
  const item: RecordItem = { kind: row.kind, title, files: [] }
  if (mode === 'migration') {
    item.originId = row.originId
    item.updated = row.updated
  }
  const add = async (ext: string, bytes: Uint8Array) => {
    if (bytes.byteLength > inputLimit(ext))
      throw new Error(
        '单份 ' + ext.toUpperCase() + ' 文件超过 ' + sizeText(inputLimit(ext)) + '，请拆分后再试。',
      )
    const entry = await writer.add(pathFor(item, i, ext), bytes, job)
    item.files.push(entry)
  }
  const changed = () => {
    throw new Error('核对后内容有变化，请返回重新选择。')
  }
  if (row.kind === 'reading') {
    const evidence = await import('./evidence')
    if (mode === 'migration')
      await add('lyreading', await evidence.migrationReading(scope, row, selected, catalogues, job))
    else await evidence.deliverReading(scope, row, title, reduce, personal, job, add)
  } else if (row.kind === 'note') {
    const note = getNote(context.notes, row.originId)
    if (note.updated !== row.updated) changed()
    if (mode === 'migration') await add('json', jsonBytes(noteSnapshot(note)))
    else await add('md', encode('# ' + title.replace(/[\r\n]+/g, ' ') + '\n\n' + note.content))
  } else if (row.kind === 'board') {
    const project = await loadBoard(scope, row.originId)
    if (project.revision !== row.revision) changed()
    if (mode === 'migration') await add('lyboard', jsonBytes(project.data))
    else {
      const [{ boardSvg }, { asMarkdown }] = await Promise.all([
        import('./board-file'),
        import('../board/output'),
      ])
      const data = { ...project.data, title }
      await add('svg', boardSvg(data))
      await add('md', encode(asMarkdown(data)))
    }
  } else {
    await flushStudioItem(row.originId, scope)
    const work = await loadWork(row.originId, scope)
    if (work.kind !== row.kind || work.revision !== row.revision) changed()
    if (mode === 'migration') {
      const bytes = await migrationItem(scope, row, selected)
      if ((await loadWork(row.originId, scope)).revision !== row.revision) changed()
      await add('lywork', bytes)
    } else {
      const copy = deliveryCopy(work, title, reduce)
      const { renderFile } = await import('../studio/files')
      const formats =
        row.kind === 'document'
          ? (['docx'] as const)
          : row.kind === 'sheet'
            ? (['xlsx'] as const)
            : row.kind === 'slides'
              ? (['pptx'] as const)
              : row.kind === 'pdf'
                ? (['pdf'] as const)
                : (['ris', 'bib'] as const)
      for (const format of formats) await add(format, await renderFile(copy, format, scope))
    }
  }
  return item
}

function indexLink(file: Entry) {
  const ext = file.path.split('.').at(-1)?.toUpperCase()
  return (
    '[' +
    ext +
    ' · ' +
    sizeText(file.size) +
    '](./' +
    file.path.split('/').map(encodeURIComponent).join('/') +
    ')'
  )
}

function directory(manifest: Manifest, reduce: boolean) {
  const migration = manifest.mode === 'migration'
  const title = migration ? '设备迁移清单' : '成果目录'
  const lines = [
    '# ' + title,
    '',
    manifest.items.length + ' 项 · ' + manifest.created.slice(0, 10),
    '',
    migration
      ? '请在灵元「作品交付与备份」中选择完整 ZIP 恢复。此包包含可编辑原稿和笔记，请妥善保管。'
      : '文件按类型放在子目录内。解压到同一目录后可通过下方链接打开。',
    '',
  ]
  if (reduce)
    lines.push(
      '交付副本省略了结构化的文稿作者、自动封面、讲者备注和私人题录标记，正文、正式著录和 PDF 原件保留。',
      '',
    )
  if (manifest.items.some((item) => item.kind === 'reading')) {
    lines.push(
      migration
        ? '研读工作集含摘录和个人记录。恢复后请重新核实原句与题录，未选中的原件不会自动关联。'
        : '研读文稿与证据表中的核对等级只描述原句、位置与题录的核对范围，不判定研究质量。待核对的摘录不附原句。',
      '',
    )
  }
  for (const [i, item] of manifest.items.entries()) {
    const text = item.title.replace(/[\r\n\t]+/g, ' ').replace(/[\\[\]*_`<>]/g, (c) => '\\' + c)
    lines.push(
      '## ' + numbered(i) + '　' + text,
      '',
      labels[item.kind] + '　' + item.files.map(indexLink).join('　'),
      '',
    )
  }
  return encode('\uFEFF' + lines.join('\n'))
}

export async function deliver(
  context: Context,
  review: Review,
  options: DeliveryOptions,
  job: Job = {},
): Promise<Receipt> {
  const { items, mode } = review
  if (!items.length) throw new Error('没有可保存的作品。')
  const writer = new BundleWriter()
  const reduce = mode === 'delivery' && options.reduce
  const selected = new Set(items.filter((i) => i.kind === 'pdf').map((i) => i.originId))
  const catalogues = new Set(
    items.filter((i) => i.kind === 'document' || i.kind === 'research').map((i) => i.originId),
  )
  const studies = items.filter((i) => i.kind === 'reading')
  const personal = new Set(reduce || mode === 'migration' ? [] : (options.readingNotes ?? []))
  const absent = new Set(
    studies.flatMap((i) => i.reading?.catalogues.filter((id) => !catalogues.has(id)) ?? []),
  )
  const omitted = new Set(items.flatMap((i) => i.linked.filter((id) => !selected.has(id))))
  const manifest: Manifest = {
    format: 'lingyuan.outcomes',
    version: 1,
    mode,
    created: new Date().toISOString(),
    items: [],
  }
  const filename =
    pathTitle(
      options.title.trim().replace(/\.zip$/i, '') ||
        (mode === 'delivery' ? '成果交付' : '设备迁移') + '-' + dateStamp(),
    ) + '.zip'
  const count = items.length + 2
  try {
    for (const [i, row] of items.entries()) {
      await progress(job, i, count, '打包 · ' + deliverTitle(row, i, reduce))
      try {
        manifest.items.push(
          await generate(
            context,
            writer,
            row,
            i,
            mode,
            reduce,
            selected,
            catalogues,
            personal.has(row.key),
            job,
          ),
        )
      } catch (e) {
        check(job)
        throw new Error(row.title + '　' + errText(e))
      }
    }
    await progress(job, items.length, count, '整理目录与校验清单')
    await writer.add('00-阅读目录.md', directory(manifest, reduce), job)
    await writer.add('manifest.json', jsonBytes(manifest), job)
    if (studies.length) {
      const { recheckReading } = await import('./evidence')
      for (const row of studies) {
        await progress(job, items.length, count, '复核工作集 · ' + row.title)
        await recheckReading(context.scope, row, mode, job)
      }
    }
    const bytes = writer.finish()
    await progress(job, count - 1, count, '请选择本机保存位置', true)
    await context.saveFile(filename, 'application/zip', bytes)
    const warnings: string[] = []
    if (mode === 'migration' && omitted.size)
      warnings.push('未包含 ' + omitted.size + ' 份未选择的关联 PDF。对应阅读链接已从迁移副本中移除。')
    if (mode === 'migration' && absent.size)
      warnings.push(`未包含 ${absent.size} 份题录来源作品。研读工作集保留书目快照，请在新设备重新关联。`)
    if (studies.length && mode === 'delivery') {
      const opted = studies.filter((row) => personal.has(row.key) && row.reading?.privateFields).length
      warnings.push(
        opted
          ? `已按选择带入 ${opted} 个工作集的个人观点与主题归纳，请核对后再交付。`
          : '研读成果未附个人观点与主题归纳。',
      )
    }
    if (reduce) warnings.push('仅在副本中处理了已知字段。请再次检查正文、图像、PDF 和文件名。')
    return {
      task: mode,
      filename,
      bytes: bytes.length,
      finished: Date.now(),
      warnings,
      files: manifest.items.reduce((a, b) => a + b.files.length, 0),
      lines: manifest.items.map((row) => ({
        kind: row.kind,
        title: row.title,
        ok: true,
        message: row.files.map((f) => f.path).join('\n'),
      })),
    }
  } catch (e) {
    writer.stop()
    throw e
  }
}
