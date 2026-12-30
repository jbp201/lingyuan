import { PDFDocument } from 'pdf-lib'
import { Book } from '../../pdf-export/paper'
import type { Sources } from './model'

/** All content here is fictional. One page deliberately has a single
 * raster image and no PDF text layer, to exercise visual-only review. */
function diagram(modern: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 1260
  const g = canvas.getContext('2d')
  if (!g) throw Error('本机无法制作示例。')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, 960, 1260)
  g.fillStyle = '#075E54'
  g.fillRect(82, 80, 796, 7)
  g.font = 'bold 45px sans-serif'
  g.fillText('资料领取点示意图', 82, 184)
  g.fillStyle = '#50646C'
  g.font = '25px sans-serif'
  g.fillText('课程实践周   /   模拟图片页', 82, 246)
  g.fillStyle = '#F2F6F5'
  g.fillRect(82, 330, 796, 672)
  g.font = 'bold 32px sans-serif'
  for (let i = 0; i < 4; i++) {
    const x = 129 + (i % 2) * 373,
      y = 390 + Math.floor(i / 2) * 309
    const point = i === (modern ? 3 : 2)
    g.fillStyle = point ? '#C05A30' : '#DDE8E6'
    g.fillRect(x, y, 328, 231)
    g.fillStyle = point ? '#fff' : '#204841'
    g.fillText(['阅览区', '报告厅', '南廊', '东廊'][i], x + 45, y + 85)
    if (point) g.fillText('资料领取', x + 45, y + 151)
  }
  g.fillStyle = '#153D36'
  g.font = '26px sans-serif'
  g.fillText('虚构材料，仅供对照练习', 82, 1118)
  const image = canvas.toDataURL('image/png')
  canvas.width = canvas.height = 1
  return image
}

function pages(modern: boolean) {
  const start = [
    '课程实践周',
    '资料领取与归还说明',
    '本示例用于核对活动通知、图示和领取时段。',
    '材料全部为虚构，仅供练习。',
  ]
  const schedule = [
    '领取时间与数量',
    '课程资料袋以小组为单位领取，各组在指定时段办理。',
    modern ? '周三 09:00 至 11:30，共 52 份。' : '周三 09:00 至 11:00，共 48 份。',
    modern ? '允许分批领取，领取后及时核对。' : '不得分批领取，领取后及时核对。',
  ]
  const handover = [
    '借用登记',
    '请按袋上编号登记领用件数。',
    '实验材料另设归还箱。归还前核对清单，缺件写明原因。',
  ]
  const last = ['材料归还', '将读数表与记录卡分开存放。', '归还时请检查收纳隔层及图例说明。']
  const extra = ['预约领取说明', '由小组在前一工作日预约。', '领取点请参见本文件中的示意图。']
  const removed = ['旧版附录', '仅发放第一批试用卡，后续批次另行安排。', '时段以纸面通知为准。']
  return modern
    ? [start, extra, schedule, handover, null, last]
    : [start, schedule, handover, null, removed, last]
}
async function make(modern: boolean, signal: AbortSignal) {
  const label = modern ? '修订版' : '讨论版'
  const pdf = await PDFDocument.create({ updateMetadata: false })
  const book = new Book(
    pdf,
    {
      check: () => signal.throwIfAborted(),
      step: async () => signal.throwIfAborted(),
      warn: (msg) => {
        throw Error(msg)
      },
    },
    signal,
  )
  const data = pages(modern)
  const note = '图书资料工作坊    /    模拟用稿'
  await book.init([note, ...data.flatMap((row) => row ?? [])])
  for (const row of data) {
    signal.throwIfAborted()
    const paper = book.newPage(480, 630)
    if (!row) {
      paper.image(await book.image(diagram(modern)), 0, 0, 480, 630)
    } else {
      paper.rect(40, 40, 400, 3.5, '#0B665F')
      paper.text(note, 40, 65, 12, '#526966')
      paper.text(row[0], 40, 118, 26, '#153E39', true)
      paper.line(40, 185, 440, 185, '#BBCCCA', 0.8)
      for (let i = 1; i < row.length; i++) {
        const size = Math.min(15, 397 / book.measure(row[i], 1))
        paper.text(row[i], 40, 185 + i * 52, size, '#243B44')
      }
      paper.line(40, 573, 440, 573, '#BBCCCA', 0.8)
    }
  }
  book.flush()
  const bytes = await pdf.save()
  return new File([new Uint8Array(bytes)], '课程实践周-' + label + '.pdf', { type: 'application/pdf' })
}
export async function example(signal: AbortSignal): Promise<Sources> {
  const left = await make(false, signal)
  const right = await make(true, signal)
  return [
    { file: left, range: '' },
    { file: right, range: '' },
  ]
}
