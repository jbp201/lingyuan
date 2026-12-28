import type { ProductDrawing } from './drawing'
import type { AssetReport } from './inspection'
import type { SceneData, ViewSide } from './scene'

export const directions: ViewSide[] = ['front', 'right', 'top', 'iso']
export function sharedSpan(drawing: ProductDrawing, aspect = 1) {
  return Math.max(...directions.slice(0, 3).map((side) => drawing.span(side, aspect)))
}

function format(n: number) {
  return String(Number(n.toPrecision(5)))
}

export function productSheet(
  drawing: ProductDrawing,
  scene: SceneData,
  report: AssetReport,
  output: HTMLCanvasElement,
  preview = false,
) {
  // One orthographic scale across the three elevation panels. The isometric hero is fit separately.
  const scale = preview ? 0.4 : 1
  output.width = 2160 * scale
  output.height = 1620 * scale
  const ctx = output.getContext('2d')
  if (!ctx) throw new Error('设备无法分配产品图画布。')
  const ink = '#152234',
    muted = '#52667f',
    accent = '#5449db',
    paper = '#f3f5f9'
  ctx.scale(scale, scale)
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, 2160, 1620)
  function card(x: number, y: number, w: number, h: number, fill: string, radius = 24) {
    if (!ctx) return
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, radius)
    ctx.fill()
  }
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    weight = 500,
    width = 1900,
  ) {
    if (!ctx) return
    ctx.fillStyle = color
    ctx.font = `${weight} ${size}px "Segoe UI","Microsoft YaHei","Noto Sans SC",sans-serif`
    let label = value
    if (ctx.measureText(label).width > width) {
      while (label.length && ctx.measureText(label + '…').width > width) label = label.slice(0, -1)
      label += '…'
    }
    ctx.fillText(label, x, y)
  }
  const buffer = document.createElement('canvas')
  function view(side: ViewSide, x: number, y: number, w: number, h: number, span?: number) {
    buffer.width = Math.round(w * scale)
    buffer.height = Math.round(h * scale)
    drawing.render(buffer, side, { span, shadow: side === 'iso', exact: !preview })
    ctx?.drawImage(buffer, x, y, w, h)
  }
  const { x, y, z } = drawing.size
  text('灵元    /    创作工坊', 78, 83, 27, accent, 650)
  text(scene.title, 74, 168, 63, ink, 700, 1508)
  text('3D ASSET   /   01', 1784, 87, 28, muted, 650)
  text('右手系    ·    Y 向上    ·    m', 1742, 152, 26, muted)
  card(70, 218, 1102, 1196, '#ffffff')
  card(111, 261, 131, 54, '#ecebfd', 17)
  text('轴测', 147, 298, 27, accent, 650)
  text('ISOMETRIC', 265, 298, 23, muted, 550)
  const gradient = ctx.createRadialGradient(624, 800, 1, 624, 800, 508)
  gradient.addColorStop(0, '#e3ecf8')
  gradient.addColorStop(1, '#f8fbff')
  ctx.beginPath()
  ctx.arc(624, 800, 453, 0, Math.PI * 2)
  ctx.fillStyle = gradient
  ctx.fill()
  view('iso', 95, 326, 1052, 928)
  text('基色', 122, 1342, 24, muted, 600)
  const colors = [...new Set(scene.parts.filter((p) => p.kind !== 'group').map((p) => p.color))].slice(0, 9)
  for (const [i, color] of colors.entries()) {
    const left = 209 + i * 82
    card(left - 1, 1303, 69, 53, '#ced6e0', 13)
    card(left, 1304, 67, 51, color, 12)
  }
  if (!colors.length) text('—', 230, 1343, 25)
  const span = sharedSpan(drawing, 566 / 324)
  const panels = [
    ['front', '正面', 'FRONT', 'X', x, 'Y', y],
    ['right', '右面', 'RIGHT', 'Z', z, 'Y', y],
    ['top', '顶面', 'TOP', 'X', x, 'Z', z],
  ] as const
  panels.forEach(([id, label, code, a, width, b, height], i) => {
    const top = 218 + 406 * i
    card(1196, top, 894, 384, '#ffffff')
    text(label, 1240, top + 81, 36, ink, 650)
    text(code, 1241, top + 122, 22, muted, 650)
    text(a + '   ' + format(width), 1240, top + 242, 26, ink, 550, 215)
    text(b + '   ' + format(height), 1240, top + 289, 26, ink, 550, 215)
    ctx.fillStyle = '#d9e0ea'
    ctx.fillRect(1469, top + 47, 1, 290)
    view(id, 1493, top + 30, 566, 324, span)
  })
  text(
    `${report.objects} 个部件    /    ${report.triangles.toLocaleString('zh-CN')} 个三角面    /    ${report.materials} 种材质`,
    75,
    1508,
    30,
    ink,
    600,
  )
  text('三视图等比例。尺寸为世界坐标包围盒，采用基础色示意。', 76, 1560, 23, muted)
  text('X　' + format(x) + '     Y　' + format(y) + '     Z　' + format(z), 1343, 1528, 31, ink, 600, 742)
  buffer.width = buffer.height = 0
  return output
}
