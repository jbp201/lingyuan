import {
  DeletedTextRun,
  Document,
  InsertedTextRun,
  Packer,
  Paragraph,
  Tab,
  TextRun,
  type ParagraphChild,
} from 'docx'
import { author, invalid, plan, type Pair } from './plan'
import { bodyOnly, verify } from './verify'

const yieldUI = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export async function createRevision(pair: Pair, signal: AbortSignal) {
  signal.throwIfAborted()
  const draft = plan(pair)
  await yieldUI()
  signal.throwIfAborted()
  const date = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  let id = 0
  const change = () => ({ id: ++id, author, date })
  const paragraphs: Paragraph[] = []
  let children: ParagraphChild[] = []
  for (const [index, piece] of draft.pieces.entries()) {
    if (index && index % 256 === 0) {
      await yieldUI()
      signal.throwIfAborted()
    }
    const { kind, text } = piece
    if (text === '\n') {
      const run =
        kind === 'ins' ? { insertion: change() } : kind === 'del' ? { deletion: change() } : undefined
      paragraphs.push(new Paragraph({ children, run }))
      children = []
      continue
    }
    // The docx children array interprets strings such as CURRENT as fields.
    // Always pass literal manuscript text as text, and a tab as w:tab.
    const content = text === '\t' ? { children: [new Tab()] } : { text }
    children.push(
      kind === 'ins'
        ? new InsertedTextRun({ ...change(), ...content })
        : kind === 'del'
          ? new DeletedTextRun({ ...change(), ...content })
          : new TextRun(content),
    )
  }
  paragraphs.push(new Paragraph({ children }))
  const doc = new Document({
    creator: author,
    lastModifiedBy: author,
    features: { trackRevisions: true },
    styles: {
      default: {
        document: {
          run: {
            font: { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '宋体' },
            size: 24,
            color: '161616',
          },
          paragraph: { spacing: { line: 300, after: 90 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { left: 1440, right: 1440, top: 1440, bottom: 1440 },
          },
        },
        children: paragraphs,
      },
    ],
  })
  await yieldUI()
  signal.throwIfAborted()
  try {
    const fresh = await Packer.toArrayBuffer(doc)
    signal.throwIfAborted()
    const bytes = bodyOnly(new Uint8Array(fresh))
    await yieldUI()
    signal.throwIfAborted()
    const counts = verify(bytes, pair, draft.counts)
    return { bytes, counts }
  } catch {
    signal.throwIfAborted()
    throw invalid()
  }
}
