import type { FolderLayout, FolderRule, Preset, Rule, Source } from './contracts'

export const layouts: Record<FolderLayout, string> = {
  type: '文件类型',
  month: '月份',
  day: '具体日期',
  typeMonth: '类型 / 月份',
  monthType: '月份 / 类型',
  custom: '自定义分类',
  source: '原目录结构',
  flat: '不分目录',
}
export const conditions: Record<FolderRule['match'], string> = {
  contains: '文件名包含',
  starts: '文件名开头',
  extension: '扩展名是',
  folder: '原目录包含',
}
export const fields = [
  ['{name}', '原名'],
  ['{n}', '编号'],
  ['{date}', '日期'],
  ['{month}', '月份'],
  ['{year}', '年份'],
  ['{type}', '类型'],
  ['{folder}', '原目录'],
  ['{group}', '分类'],
] as const
const base: Rule = {
  layout: 'type',
  date: 'auto',
  order: 'name',
  pattern: '{name}',
  start: 1,
  digits: 3,
  perFolder: false,
  prefix: '',
  suffix: '',
  find: '',
  replace: '',
  folders: [],
  duplicates: 'one',
  collision: 'number',
}
export const presets: Record<Preset, { name: string; caption: string; rule: Rule }> = {
  research: {
    name: '论文素材',
    caption: '论文、题录、数据与图表，按类别独立编号',
    rule: {
      ...base,
      layout: 'custom',
      pattern: '{n}_{name}',
      perFolder: true,
      folders: [
        { match: 'extension', pattern: 'bib,ris,enw,nbib', folder: '01 题录' },
        { match: 'extension', pattern: 'pdf,caj,epub', folder: '02 文献' },
        { match: 'extension', pattern: 'csv,tsv,xlsx,xls,sav,dta,rds,json', folder: '03 数据' },
        { match: 'extension', pattern: 'jpg,jpeg,png,tif,tiff,svg,webp', folder: '04 图表' },
        { match: 'extension', pattern: 'doc,docx,tex,md,ppt,pptx', folder: '05 文稿' },
      ],
    },
  },
  expenses: {
    name: '课题报销',
    caption: '先按票据用途归类，再加日期和编号',
    rule: {
      ...base,
      layout: 'custom',
      pattern: '{date}_{n}_{name}',
      order: 'date',
      folders: [
        { match: 'contains', pattern: '火车,高铁,车票,机票,交通,打车,行程', folder: '01 交通' },
        { match: 'contains', pattern: '住宿,宾馆,酒店', folder: '02 住宿' },
        { match: 'contains', pattern: '设备,采购,材料,耗材', folder: '03 采购' },
        { match: 'contains', pattern: '会议,注册,培训', folder: '04 会议' },
        { match: 'contains', pattern: '发票,票据,收据,invoice', folder: '05 其他票据' },
        { match: 'contains', pattern: '明细,报销,审批,合同,预算', folder: '06 申请与明细' },
      ],
    },
  },
  attachments: {
    name: '批量附件',
    caption: '按类型归档，统一编号并保留原名',
    rule: { ...base, pattern: '{n}_{name}' },
  },
}
export const preset = (key: Preset): Rule => structuredClone(presets[key].rule)
export function validate(rule: Rule) {
  if (
    typeof rule.layout !== 'string' ||
    !Object.hasOwn(layouts, rule.layout) ||
    !['auto', 'name', 'modified'].includes(rule.date) ||
    !['name', 'date', 'source', 'size'].includes(rule.order) ||
    !['one', 'all'].includes(rule.duplicates) ||
    !['number', 'skip'].includes(rule.collision) ||
    typeof rule.perFolder !== 'boolean'
  )
    throw new Error('请选择有效的分类方式和冲突处理规则。')
  if (
    !Number.isInteger(rule.start) ||
    rule.start < 0 ||
    rule.start > 999999 ||
    !Number.isInteger(rule.digits) ||
    rule.digits < 1 ||
    rule.digits > 6
  )
    throw new Error('起始编号范围为 0–999999，位数为 1–6。')
  for (const key of ['pattern', 'prefix', 'suffix', 'find', 'replace'] as const) {
    const value = rule[key]
    if (typeof value !== 'string' || value.length > 100 || /[\p{Cc}]/u.test(value))
      throw new Error('命名字段最多 100 个字符，不能换行。')
  }
  if (!rule.pattern.trim()) throw new Error('请输入命名模板，例如 {n}_{name}。')
  let remaining = rule.pattern
  for (const [field] of fields) remaining = remaining.replaceAll(field, '')
  if (/[{}]/.test(remaining)) throw new Error('命名模板含未知占位符，请使用下方的插入按钮。')
  if (!Array.isArray(rule.folders) || rule.folders.length > 20) throw new Error('分类条件最多 20 条。')
  for (const item of rule.folders) {
    if (
      !item ||
      typeof item.match !== 'string' ||
      !Object.hasOwn(conditions, item.match) ||
      typeof item.pattern !== 'string' ||
      typeof item.folder !== 'string' ||
      !item.pattern.trim() ||
      !item.folder.trim() ||
      item.pattern.length > 180 ||
      item.folder.length > 50
    )
      throw new Error('每条分类条件都需要关键词和目标目录。')
  }
}

export function parseRule(value: string): Rule {
  if (value.length > 20000) throw new Error('规则太长，请缩短后重试。')
  let input
  try {
    input = JSON.parse(
      value
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    )
  } catch {
    throw new Error('请输入有效的整理规则 JSON。')
  }
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !Object.hasOwn(base, key))
  )
    throw new Error('整理规则中有无法识别的属性。')
  const rule = { ...base, ...input } as Rule
  validate(rule)
  rule.folders = rule.folders.map(({ match, pattern, folder }) => ({ match, pattern, folder }))
  return rule
}

export function guide(description: string) {
  return [
    '请根据我的需求返回一个灵元文件整理规则，仅输出纯 JSON。不要操作文件、执行脚本或返回路径，不要编造实际文件名。',
    'layout 可选 ' +
      Object.keys(layouts).join('、') +
      '。custom 由 folders 从上到下首个匹配项决定分类，未匹配放入“待归类”。',
    '每条 folders 包含 match、pattern、folder。match 可选 ' +
      Object.keys(conditions).join('、') +
      '。pattern 为普通字符串，多个词用逗号隔开，folder 为单层目录名。',
    '命名 pattern 可使用 ' +
      fields.map(([token, label]) => token + ' ' + label).join('，') +
      '。不要添加扩展名。',
    'date 取 auto、name 或 modified；order 取 name、source、date 或 size；duplicates 取 one 或 all；collision 取 number 或 skip。不要添加额外字段。',
    '默认结构如下，可只输出要修改的属性。',
    JSON.stringify(base),
    '我的需求',
    description.trim(),
  ].join('\n')
}
export function folderMatch(rule: Rule) {
  const groups = rule.folders.map((item) => ({
    ...item,
    words: item.pattern
      .toLowerCase()
      .split(/[,，、;；]/)
      .map((text) => text.trim())
      .filter(Boolean),
  }))
  return (source: Source) => {
    const file = source.name.toLowerCase(),
      ext = source.extension.slice(1).toLowerCase(),
      path = source.directory.toLowerCase()
    return (
      groups.find((group) =>
        group.words.some((key) => {
          if (group.match === 'extension') return ext === key.replace(/^\./, '')
          if (group.match === 'starts') return file.startsWith(key)
          if (group.match === 'folder') return path.includes(key)
          return file.includes(key)
        }),
      )?.folder ?? '待归类'
    )
  }
}
