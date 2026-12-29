import type { Artifact } from '../core/types'
import type { RunResult, ToolContext } from '../engine'
import { scope } from '../core/app'
import { officeTool } from '../delivery/office'
import { recoverDraft } from '../delivery/policy'
import type { Composition } from '../studio/slides/compose'
import type { PreparedWorkbook } from '../studio/sheets/generated/compose'
import { references, sourceSheet, uniqueSources } from './sources'
import { webNames, type WebWork } from './intent'

// One hosted request supplies text and web receipts. Reuse the local Office
// renderer only after streaming ends. No model tool is granted or executed here.
export async function buildWebWork(
  kind: WebWork,
  owner: string,
  request: string,
  result: RunResult,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  if (scope() !== owner) throw Error('已切换账号。')
  const sources = uniqueSources(result)
  if (!sources.length) return { notice: undefined }
  if (result.rounds.some((r) => /length|limit|content_filter|incomplete|interrupted/i.test(r.finish)))
    return { notice: '联网回答没有完整结束，未生成文件。' }
  const evidence = references(sources)
  const draft = recoverDraft(request, result.text, kind)
  if (
    !draft ||
    draft.name !== 'create_work' ||
    draft.args.kind !== kind ||
    typeof draft.args.content !== 'string'
  )
    return { notice: '回答未形成完整的' + webNames[kind] + '。可以点网页来源，先整理一份来源核对表。' }
  const args = draft.args
  const note =
    '已附 ' +
    evidence.count +
    ' 条' +
    (evidence.cited ? '网页引用' : '检索记录') +
    (evidence.count < evidence.total ? '，其余请在本次回复的网页来源中查看' : '')
  const cautions: string[] = []
  if (!evidence.cited) cautions.push('服务只返回检索结果，未标明哪些内容引用了哪一页。请核对原文。')
  if (evidence.count < evidence.total && kind !== 'sheet')
    cautions.push('受篇幅限制，只附上部分出处。其余请查看对话的网页来源。')
  let place: string
  if (kind === 'document' || kind === 'pdf') {
    if (draft.args.content.length + evidence.text.length > 127980)
      return { notice: '正文与出处超过单个文件的容量，未截断材料。请分篇整理。' }
    args.content = draft.args.content.trimEnd() + '\n\n## ' + evidence.text
    place = note + '，见文末'
  } else place = note + '，见末页讲者备注'
  const ctx: ToolContext = {
    signal,
    runId: result.id,
    mode: 'chat',
    round: result.rounds.length,
    callId: 'format-' + result.id,
  }
  let saved: Artifact | undefined
  // Web data is not a request to evaluate a formula. All spreadsheet
  // cells supplied by this mode are rendered as observations or literal text.
  const printer = officeTool(
    owner,
    kind === 'sheet' ? request + '\n公式全部按普通文字。' : request,
    (item) => {
      saved = item
    },
  )
  const preview = await printer.prepare!(args, ctx)
  signal.throwIfAborted()
  if (kind === 'slides') {
    const { deck } = preview.prepared as Composition
    const last = deck.slides.at(-1)!
    last.notes = [last.notes, evidence.text].filter(Boolean).join('\n\n')
  }
  if (kind === 'sheet') {
    const { book } = preview.prepared as PreparedWorkbook
    if (book.sheets.length >= 48) throw Error('无法再添加网页来源工作表，请减少数据表数量。')
    const ledger = sourceSheet(
      sources,
      result.text,
      book.sheets.map((s) => s.name),
    )
    book.sheets.push(ledger)
    place = '已附 ' + sources.length + ' 条记录，见「' + ledger.name + '」'
  }
  if (scope() !== owner) throw Error('已切换账号。')
  await printer.execute(args, { ...ctx, prepared: preview.prepared })
  if (!saved) throw Error('文件尚未保存。')
  if (cautions.length) saved.warnings = [...(saved.warnings ?? []), ...cautions]
  return { item: saved, notice: place + '。请打开原文核实。' }
}
