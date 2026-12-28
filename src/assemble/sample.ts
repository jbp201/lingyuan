import { exportPdf, type PdfInput } from '../pdf-export'

/** Two synthetic sources with different paper sizes and native Chinese text. */
export async function exampleFiles(signal: AbortSignal) {
  const examples: PdfInput[] = [
    {
      kind: 'slides',
      title: '林荫与气温 · 课堂展示',
      theme: 'forest',
      slides: [
        { layout: 'cover', title: '林荫与气温', body: '校园微气候观测课 · 模拟数据', notes: '' },
        {
          layout: 'columns',
          title: '午后各点气温',
          body: '位置,气温（℃）\n操场,31\n广场,30\n林间,27\n廊下,28',
          notes: '',
        },
        {
          layout: 'steps',
          title: '设计下一次观测',
          body: '选择两组对照地点\n校准仪器并统一高度\n同一时刻记录读数\n复测并比较变化',
          notes: '',
        },
      ],
    },
    {
      kind: 'document',
      title: '林荫与气温 · 练习单',
      blocks: [
        { kind: 'heading', text: '课堂练习' },
        {
          kind: 'paragraph',
          text: '以下读数为模拟值，仅用于课堂讨论。比较四个地点的气温，并说明还需要哪些数据才能判断差异的原因。',
        },
        {
          kind: 'table',
          rows: [
            ['测点', '操场', '广场', '林间', '廊下'],
            ['气温（℃）', '31', '30', '27', '28'],
          ],
        },
        { kind: 'heading', text: '记录你的想法' },
        {
          kind: 'list',
          ordered: true,
          items: [
            '哪个测点最凉快？相差多少度？',
            '有哪些因素可能同时影响测量结果？',
            '如果再测一次，你准备控制哪些条件？',
          ],
        },
        { kind: 'pageBreak' },
        { kind: 'heading', text: '附页 · 复测记录' },
        { kind: 'paragraph', text: '每轮在同一时刻读数，记录气温、天气与周围环境。' },
        {
          kind: 'table',
          rows: [
            ['轮次', '操场', '广场', '林间', '廊下', '天气'],
            ...['一', '二', '三', '四'].map((n) => [n, '', '', '', '', '']),
          ],
        },
        { kind: 'heading', text: '小组讨论' },
        { kind: 'paragraph', text: '比较各轮的结果。讨论测量误差，以及下一次可以改进的方法。' },
      ],
    },
  ]
  const files: File[] = []
  for (const entry of examples) {
    signal.throwIfAborted()
    const { bytes } = await exportPdf(entry, { signal })
    files.push(new File([new Uint8Array(bytes)], entry.title + '.pdf', { type: 'application/pdf' }))
  }
  return files
}
