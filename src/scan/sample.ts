/** Two locally drawn paper sheets for trying the crop and reading tools without personal material. */
export async function samplePages() {
  async function draw(second: boolean) {
    const canvas = document.createElement('canvas')
    canvas.width = 1160
    canvas.height = 1420
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建示例。')
    ctx.fillStyle = '#536884'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.translate(580, 710)
    ctx.rotate(second ? 0.054 : -0.052)
    ctx.transform(1, 0, second ? 0.028 : -0.018, 1, 0, 0)
    ctx.translate(-457, -604)
    const paper = ctx.createLinearGradient(0, 0, 914, 930)
    paper.addColorStop(0, '#eee9df')
    paper.addColorStop(0.67, '#fffefa')
    paper.addColorStop(1, '#e3e8ee')
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, 914, 1208)
    const text = (value: string, x: number, y: number, size: number, bold = false, color = '#213243') => {
      ctx.fillStyle = color
      ctx.font = `${bold ? 'bold' : 'normal'} ${size}px sans-serif`
      ctx.fillText(value, x, y)
    }
    text('LINGYUAN    /    FIELD NOTES', 74, 101, 26, true, '#4756b4')
    text(second ? '观察方法与复核' : '图书馆座位观察记录', 74, 213, 53, true)
    text(second ? 'Method and review' : 'Reading room survey', 74, 267, 32)
    ctx.fillStyle = '#2c4976'
    ctx.fillRect(74, 326, 766, 4)
    if (second) {
      const notes = [
        '观察时不记录读者个人信息。',
        '每隔两小时，在相同区域记录一次。',
        '复核开放座位总数是否发生变化。',
        '仅凭单日记录不能判断长期趋势。',
      ]
      notes.forEach((note, i) => {
        text('0' + (i + 1), 74, 441 + i * 145, 32, true, '#4756b4')
        text(note, 154, 441 + i * 145, 33)
      })
    } else {
      const table = [
        ['时段', '开放座位', '已使用'],
        ['09:00', '120', '68'],
        ['11:00', '120', '84'],
        ['13:00', '120', '76'],
        ['15:00', '120', '91'],
      ]
      table.forEach((row, y) => {
        row.forEach((value, x) => text(value, 84 + x * 253, 417 + y * 104, y ? 39 : 34, !y))
        ctx.fillStyle = '#b6bfc8'
        ctx.fillRect(74, 455 + y * 104, 766, 2)
      })
      text('记录区域　自习室 A 区', 74, 993, 32)
    }
    text('随手扫描 · 合成示例', 74, 1116, 25, false, '#55677d')
    text(second ? '02 / 02' : '01 / 02', 738, 1116, 26)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('示例生成失败。'))), 'image/jpeg', 0.95),
    )
    canvas.width = 0
    return new File([blob], second ? '观察方法.jpg' : '观察记录.jpg', { type: blob.type })
  }
  return [await draw(false), await draw(true)]
}
