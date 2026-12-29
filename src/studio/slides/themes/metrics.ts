import { em, metric } from '../typography'
import { box, type Area, type Scene } from './scene'

type Measure = ReturnType<typeof metric>

function measureRow(scene: Scene, area: Area, item: Measure, step: number) {
  const { key, c } = scene
  const width = area.w * (em(item.value) > 7 ? 0.52 : 0.4)
  const labelW = area.w - width - 24
  const top = item.detail ? area.y + area.h * 0.09 : area.y
  const h = item.detail ? area.h * 0.43 : area.h
  scene.text(box(area.x, top, labelW, h), {
    role: 'metric',
    value: item.label,
    px: 30,
    ink: c.ink,
    bold: true,
    step,
  })
  scene.text(box(area.x + area.w - width, area.y, width, area.h), {
    role: 'value',
    value: item.value,
    px: 60,
    ink: key === 'briefing' ? c.accent : c.brand,
    bold: true,
    step,
    align: 'right',
    joiner: item.separator,
  })
  scene.text(box(area.x, top + h, labelW, area.y + area.h - top - h), {
    role: 'detail',
    value: item.detail,
    px: 22,
    ink: c.subtle,
    step,
    joiner: item.pipe,
  })
}

function ledger(scene: Scene, body: Area, values: Measure[], offset = 0) {
  const row = Math.min(181, body.h / values.length)
  const start = body.y + (body.h - row * values.length) * 0.44
  for (const [i, item] of values.entries()) {
    const y = start + i * row
    const step = i + offset + 1
    if (i) scene.paint(box(body.x, y, body.w, 2), scene.c.soft, step)
    measureRow(scene, box(body.x, y + 9, body.w, row - 18), item, step)
  }
}

function lead(scene: Scene, body: Area, item: Measure) {
  const { key, c } = scene
  scene.stack(body, [
    { value: item.label, role: 'metric', px: 32, ink: c.ink, bold: true, align: 'center', step: 1 },
    {
      value: item.value,
      role: 'value',
      joiner: item.separator,
      px: 118,
      ink: key === 'briefing' ? c.accent : c.brand,
      bold: true,
      align: 'center',
      step: 1,
      gap: 13,
    },
    {
      value: item.detail,
      role: 'detail',
      joiner: item.pipe,
      px: 24,
      ink: c.subtle,
      align: 'center',
      step: 1,
      gap: 16,
    },
  ])
}

export function metrics(scene: Scene, body: Area, lines: string[]) {
  const { c, key } = scene
  const values = lines.map(metric)
  if (values.length === 1) return lead(scene, body, values[0])
  if (key === 'briefing') return ledger(scene, body, values)
  if (
    key === 'launch' &&
    values.length === 3 &&
    values.every((v) => em(v.value) < 9 && em(v.detail) < 38)
  ) {
    const split = body.w * 0.43
    lead(scene, box(body.x, body.y, split, body.h), values[0])
    scene.paint(box(body.x + split + 28, body.y + 35, 2, body.h - 70), c.soft, 2)
    return ledger(scene, box(body.x + split + 73, body.y, body.w - split - 73, body.h), values.slice(1), 1)
  }
  const count = values.length,
    each = body.w / count
  const width = each - 38
  const max = Math.max(1, ...values.map((v) => em(v.value)))
  const numberPx = Math.min(count === 2 ? 89 : 75, width / (max + 0.67))
  if (numberPx < 38 || body.h < 290) return ledger(scene, body, values)
  const reverse = key === 'seminar'
  const labelH = values.some((v) => em(v.label) > width / 28 - 0.6) ? 76 : 45
  const valueH = Math.ceil(numberPx * 1.32) + 4
  const needDetail = values.some((v) => v.detail)
  const top = body.y + Math.max(0, body.h - valueH - labelH - (needDetail ? 114 : 37)) * 0.48
  const align = key === 'journal' || reverse ? ('center' as const) : ('left' as const)
  const start = top + labelH + valueH + 31
  for (const [i, item] of values.entries()) {
    const x = body.x + each * i + 19
    const step = i + 1
    if (i && key !== 'seminar') scene.paint(box(x - 20, body.y + 45, 2, body.h - 90), c.soft, step)
    const labelY = reverse ? top + valueH + 12 : top
    const valueY = reverse ? top : top + labelH + 11
    scene.text(box(x, labelY, width, labelH), {
      role: 'metric',
      value: item.label,
      px: 27,
      bold: true,
      ink: c.ink,
      step,
      align,
    })
    scene.text(box(x, valueY, width, valueH), {
      role: 'value',
      value: item.value,
      joiner: item.separator,
      px: numberPx,
      bold: true,
      ink: key === 'journal' ? c.accent : c.brand,
      step,
      align,
    })
    if (needDetail)
      scene.stack(
        box(x, start, width, body.y + body.h - start),
        [{ role: 'detail', value: item.detail, joiner: item.pipe, px: 22, ink: c.subtle, step, align }],
        0,
      )
  }
}
