import type { Workbook } from '../model'
import { emptyField, emptyPlan, example, type Plan } from './match-model'

export const cases = {
  attendance: '报名签到',
  travel: '差旅核销',
  stock: '物资验收',
}
export type Scenario = keyof typeof cases

function travel() {
  const book: Workbook = {
    kind: 'sheet',
    active: 0,
    sheets: [
      {
        name: '差旅申报',
        rows: [
          ['申请单号', '费用月份', '项目', '申报金额', '核销状态'],
          ['LX-001', '2026年9月', '交通', '620.30', ''],
          ['LX-001', '2026年10月', '住宿', '835.20', ''],
          ['LX-002', '2026年10月', '交通', '=180+48.5', '待核实'],
          ['LX-003', '2026年10月', '住宿', '400', ''],
          ['LX-004', '2026年10月', '交通', '103', ''],
        ],
      },
      {
        name: '财务清单',
        rows: [
          ['入账日期', '凭证单号', '费用类别', '实付金额', '处理结果', '凭证批次'],
          ['2026/9/30', 'lx-001', '交通', '620.31', '已核销', '09-A'],
          ['2026-10-18', ' LX-001 ', '住宿', '785.20', '部分核销', '10-B'],
          ['20261031', 'LX-002', '交通', '228.50', '已核销', '10-C'],
          ['202610', 'LX-003', '住宿', '待结算', '待补材料', '10-C'],
          ['2026-11-01', 'LX-004', '交通', '103', '已核销', '11-A'],
        ],
      },
    ],
  }
  const plan: Plan = {
    ...emptyPlan(),
    ignoreCase: true,
    keys: [
      { left: 0, right: 1, mode: 'text' },
      { left: 1, right: 0, mode: 'month' },
    ],
    fields: [
      { ...emptyField(), left: 2, right: 2, action: 'check' },
      { ...emptyField(), left: 3, right: 3, mode: 'number', action: 'check', tolerance: '0.01' },
      { ...emptyField(), left: 4, right: 4 },
      { ...emptyField(), right: 5, action: 'append', title: '凭证批次' },
    ],
  }
  return {
    book,
    plan,
    intro: '按单号和费用月份核对，忽略英文大小写。差额一分以内算一致，原有状态保留，异常金额整行暂缓。',
  }
}

function stock() {
  const book: Workbook = {
    kind: 'sheet',
    active: 0,
    sheets: [
      {
        name: '采购明细',
        rows: [
          ['物资编码', '批次', '订购数量', '单价', '实际到货'],
          ['0007', 'A 01', '1200', '2.05', ''],
          ['0007', 'A 02', '400', '2.05', ''],
          ['0008', 'B 01', '160', '13.8', '150'],
          ['0009', 'B 01', '50', '20', ''],
          ['0010', 'B 02', '80', '20', ''],
        ],
      },
      {
        name: '入库验收',
        rows: [
          ['批次号', '物料编号', '验收数量', '实付单价', '库位'],
          ['A01', '0007', '1,200', '2.05', '北 01'],
          ['A02', '0007', '0', '2.05', ''],
          ['B01', '0008', '160', '13.85', '南 02'],
          ['B01', '9', '50', '20', '北 03'],
          ['B02', '0010', '40', '20', '东 01'],
          ['B02', '0010', '40', '20', '东 02'],
        ],
      },
    ],
  }
  const plan: Plan = {
    ...emptyPlan(),
    spaces: 'all',
    keys: [
      { left: 0, right: 1, mode: 'text' },
      { left: 1, right: 0, mode: 'text' },
    ],
    fields: [
      { ...emptyField(), left: 2, right: 2, mode: 'number', action: 'check' },
      { ...emptyField(), left: 3, right: 3, mode: 'number', action: 'check', tolerance: '0.01' },
      { ...emptyField(), left: 4, right: 2, mode: 'number' },
      { ...emptyField(), right: 4, action: 'append', title: '入库库位' },
    ],
  }
  return {
    book,
    plan,
    intro: '按编码和批次核对，保留前导零。0009 与 9 分开列出。零到货可回填，同批次多笔入库先人工查验。',
  }
}

export function practiceCase(id: Scenario) {
  if (id === 'travel') return travel()
  if (id === 'stock') return stock()
  return {
    ...example(),
    intro: '按编号和场次日期核对，纯数字编号忽略前导零。两侧重号、空键和无效日期单列，金额允许相差一分。',
  }
}
