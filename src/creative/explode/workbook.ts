import { Vector3 } from 'three'
import { FPS } from '../motion'
import { detailOf, kindOf } from './catalogue'
import { layouts, type Travel } from './layout'
import type { Plan } from './plan'
import type { Recipe } from './recipe'

type Cell = string | number
type Column = [string, number]
const ink = 'FF163545',
  teal = 'FF10675E'
const clean = (value: Cell) =>
  typeof value === 'number' ? value : value.replace(/[\p{Cc}\uFFFE\uFFFF]/gu, ' ')

/** Text goes directly to string cells, never to a formula, hyperlink or CSV parser. */
export async function workbook(plan: Plan, recipe: Recipe) {
  const { default: Excel } = await import('exceljs')
  const book = new Excel.Workbook()
  book.creator = '灵元创作工坊'
  book.lastModifiedBy = '灵元创作工坊'
  const { inventory: inv, review, steps, total } = plan
  const { notes, settings } = recipe
  const unit = notes.unit
  const xyz = (label: string): Column[] =>
    ['X', 'Y', 'Z'].map((axis) => [label + axis + ' (' + unit + ')', 17])
  function make(name: string, columns: Column[], textCols: number[] = [], freeze = 2) {
    const sheet = book.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 1, xSplit: freeze, showGridLines: false }],
      properties: { tabColor: { argb: teal }, defaultRowHeight: 23 },
      pageSetup: {
        orientation: 'landscape',
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: '1:1',
      },
    })
    sheet.columns = columns.map(([header, width]) => ({ header, width }))
    sheet.headerFooter.oddFooter = '&L灵元创作工坊    ' + name + '&R&P / &N'
    const head = sheet.getRow(1)
    head.height = 32
    head.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ink } }
      cell.font = { name: '微软雅黑', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
    })
    const add = (values: Cell[]) => {
      const row = sheet.addRow(values.map(clean))
      let lines = 1
      row.eachCell((cell, index) => {
        const value = values[index - 1]
        const isText = typeof value === 'string'
        if (isText)
          lines = Math.max(lines, Math.ceil((Array.from(value).length * 1.8) / columns[index - 1][1]))
        cell.numFmt = isText
          ? '@'
          : Number.isInteger(value)
            ? '0'
            : Math.abs(value) < 1e-5
              ? '0.#####E+00'
              : '0.0#####'
        cell.alignment = { vertical: 'middle', wrapText: isText, horizontal: isText ? 'left' : 'right' }
        cell.font = {
          name: '微软雅黑',
          size: 10,
          bold: index === 1,
          color: { argb: index === 1 ? teal : ink },
        }
        const mark = textCols.includes(index)
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: mark ? 'FFFFF3D8' : row.number % 2 ? 'FFF0F6F8' : 'FFFFFFFF' },
        }
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFD7E6EB' } } }
      })
      row.height = Math.max(23, Math.min(250, 16 * lines + 6))
      return row
    }
    const finish = () => {
      if (sheet.rowCount > 1)
        sheet.autoFilter = {
          from: { row: 1, column: 1 },
          to: { row: sheet.rowCount, column: columns.length },
        }
    }
    return { add, finish }
  }
  const summary = make(
    '备料清单',
    [
      ['料项', 11],
      ['名称', 24],
      ['网格用量', 12],
      ['自填料号', 21],
      ['规格或备料备注', 34],
      ['形状', 14],
      ...xyz('局部边长 '),
      ['外观', 19],
      ['所属组件', 30],
      ['缩放核对', 18],
      ['几何来源', 16],
      ['造型参数（局部）', 33],
      ['表面设置', 40],
    ],
    [4, 5],
  )
  for (const { code, pieces, sample } of inv.items) {
    const stock = notes.stock.get(sample.signature)
    const p = sample.part
    const owners = [...new Set(pieces.map((piece) => inv.owner.get(piece.part.id)!.code))].join('、')
    const row = summary.add([
      code,
      p.name,
      pieces.length,
      stock?.code ?? '',
      stock?.memo ?? '',
      kindOf(p),
      ...sample.size,
      p.kind === 'mesh' && p.originalMaterial ? '沿用原材质' : p.color,
      owners,
      sample.skew ? '局部轴不正交' : '正交',
      p.kind === 'mesh' ? '内嵌网格' : '工坊造型',
      detailOf(p),
      p.originalMaterial
        ? '原材质'
        : '粗糙度 ' +
          p.roughness +
          ' / 金属度 ' +
          p.metalness +
          ' / 不透明度 ' +
          p.opacity +
          ' / 自发光 ' +
          p.glow +
          (p.flat ? ' / 平面着色' : ''),
    ])
    const cell = row.getCell(3)
    cell.font = { ...cell.font, bold: true, color: { argb: teal } }
  }
  summary.finish()
  const occurrences = make('逐件位置', [
    ['料项', 11],
    ['组件', 11],
    ['名称', 21],
    ['原项目路径', 55],
    ['拆解步骤', 13],
    ['锁定状态', 13],
    ...xyz('合拢中心 '),
    ...xyz('展开中心 '),
    ...xyz('合拢外廓 '),
    ['网格 ID', 42],
    ['组件 ID', 42],
    ['原图层节点 ID', 42],
    ['联动名称', 22],
  ])
  for (const piece of inv.pieces) {
    const id = piece.part.id
    const unit = inv.owner.get(id)!
    const row = plan.byUnit.get(unit.id)!
    const center = piece.box.getCenter(new Vector3())
    occurrences.add([
      inv.byPiece.get(id)!.code,
      unit.code,
      piece.part.name,
      piece.path,
      row.step || row.fixed,
      piece.locked ? '已锁定' : '',
      ...center.toArray(),
      ...center.add(row.delta).toArray(),
      ...piece.box.getSize(new Vector3()).toArray(),
      id,
      unit.id,
      inv.actorOf.get(id)!.part.id,
      unit.actors.length > 1 ? unit.part.name : '',
    ])
  }
  occurrences.finish()
  const acts = make(
    '拆解与复装',
    [
      ['阶段', 13],
      ['步骤', 10],
      ['组件', 11],
      ['名称', 27],
      ['网格数', 11],
      ['操作说明', 38],
      ['起始帧', 10],
      ['结束帧', 10],
      ['开始 (s)', 12],
      ['结束 (s)', 12],
      ['世界轴方向', 15],
      ['行程 (' + unit + ')', 14],
      ...xyz('本步位移 '),
      ['终点重叠对数', 16],
      ['途中交叉对数', 16],
      ['需核对示例', 24],
      ['组件 ID', 42],
      ['组件内节点数', 15],
    ],
    [6],
  )
  const operation = (row: Travel, reverse = false) => {
    const { unit, step, start, end, delta, fixed } = row
    const status = review.byUnit.get(unit.id)
    const first = reverse ? total - end : start,
      last = reverse ? total - start : end
    const direction = reverse
      ? row.direction === '放射'
        ? '回到原位'
        : (row.direction[0] === '+' ? '-' : '+') + row.direction.slice(1)
      : row.direction
    acts.add([
      fixed || (reverse ? '复装' : '拆解'),
      step ? (reverse ? steps + 1 - step : step) : '',
      unit.code,
      unit.part.name,
      unit.pieces.length,
      reverse ? '原路复位' : (notes.guides.get(unit.id) ?? ''),
      fixed ? '' : first,
      fixed ? '' : last,
      fixed ? '' : first / FPS,
      fixed ? '' : last / FPS,
      direction,
      delta.length(),
      ...delta
        .clone()
        .multiplyScalar(reverse ? -1 : 1)
        .toArray(),
      status?.end ?? 0,
      status?.path ?? 0,
      [
        status?.firstEnd ? '终点 ' + status.firstEnd : '',
        status?.firstPath ? '途中 ' + status.firstPath : '',
      ]
        .filter(Boolean)
        .join('、'),
      unit.id,
      unit.actors.length,
    ])
  }
  for (const row of plan.fixed) operation(row)
  for (const row of plan.moving) operation(row)
  for (const group of [...plan.chapters].reverse()) for (const row of group) operation(row, true)
  acts.finish()
  const info = make(
    '核对说明',
    [
      ['核对项', 24],
      ['本次范围与口径', 95],
    ],
    [],
    1,
  )
  for (const row of [
    ['场景', inv.scene.title],
    ['选取范围', inv.title],
    [
      '料项与用量',
      inv.items.length +
        ' 个料项，合计 ' +
        inv.pieces.length +
        ' 个可见网格，分为 ' +
        inv.units.length +
        ' 个操作组件。',
    ],
    [
      '统计口径',
      'A 为分组步骤中的组件，P 为料项。每个可见网格实例计一件。同名同形、同外观和相同有效缩放的实例合计。已隐藏的分支和空分组不计。',
    ],
    [
      '备料说明',
      '浅黄单元格可填料号、规格和操作提示。请核实实物、用料与加工要求，模型用量不等于实际采购数量。',
    ],
    [
      '联动组',
      '一个 A 组件可包含多个原始节点。请在逐件位置表对照网格 ID、原图层节点 ID 和组件 ID。联动节点按相同世界位移移动。',
    ],
    ['尺寸单位', '每个场景单位按 1 ' + unit + ' 解释，GLB 坐标换算为米。X 向右，Y 向上，Z 向前。'],
    [
      '尺寸含义',
      '备料表为局部包围盒各边经层级缩放后的长度，斜切时三轴不正交。逐件表外廓及中心取世界坐标轴对齐包围盒。',
    ],
    [
      '拆解布局',
      layouts[settings.layout] + '，自动间隙取合拢对角线的 ' + settings.gap + '%。手动行程优先。',
    ],
    [
      '播放顺序',
      steps +
        ' 步拆解、停留后逆序复装。相同步骤同时移动。' +
        FPS +
        ' 帧/秒，完全展开在第 ' +
        plan.spread +
        ' 帧，全程 ' +
        total +
        ' 帧。',
    ],
    ['终点重叠', review.endPairs + ' 对。指展开后仍有重叠的组件外廓，不含固定组件之间的关系。'],
    [
      '途中交叉',
      review.pathPairs +
        ' 对。仅记途中新进入重叠且终点已分开的组件，不重复计算复装。每个组件的对数不可相加作为总数。',
    ],
    ['核查边界', '采用包围盒初筛，可能包含镂空等情形。未验证实际结构、间隙、受力或操作安全。'],
  ])
    info.add(row)
  return new Uint8Array(await book.xlsx.writeBuffer())
}
