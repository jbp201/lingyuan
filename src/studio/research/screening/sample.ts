import { empty, newProject, type Project, type RecordItem, codeAt } from './model'

export const demoTitle = '演练 · 校园空间观察'
/** Deliberately fictional teaching material without article identifiers or author names. */
export function sample(): Project {
  const pool = empty(demoTitle, 'gb')
  pool.demo = true
  pool.protocol = {
    question: '校园自习空间的座位使用情况如何记录？',
    include: '校园场景，报告自习座位的现场计数或观察。',
    exclude: '仅测量场馆噪声、仅问卷调查或不在校园内。',
    reasons: ['场景不符', '未报告座位计数', '仅问卷调查'],
    terms: ['自习', '座位', '现场', '问卷'],
  }
  pool.batches = [
    { id: 'S01', label: '演练来源甲', date: '', strategy: '校内观察练习' },
    { id: 'S02', label: '演练来源乙', date: '', strategy: '补充材料' },
  ]
  const rows = [
    ['自习区上午座位计数', '演练材料。按座位逐一观察，分区记录空座和在用座位。'],
    ['教学楼走道声环境', '演练材料。只记录走道的噪声变化。'],
    ['读者选座问卷', '演练材料。调查读者选择自习座位的原因，未记录实际占用情况。'],
    ['自习区下午座位计数', '演练材料。与上午记录来自同一组观察，分开报告下午的现场计数。'],
    ['自习区上午座位计数', '演练材料。题名相同，请判断是否与另一来源的上午记录重复。'],
    ['商业共享办公室调查', '演练材料。统计商圈共享自习空间的座位使用情况。'],
    ['自习区周末记录', ''],
    ['校园图书馆阅览区观察', '演练材料。逐层计数并记录座位占用时段。'],
  ]
  pool.records = rows.map(([title, abstract], i): RecordItem => {
    const code = codeAt(i)
    return {
      code,
      batch: i < 4 ? 'S01' : 'S02',
      source: {
        key: code,
        title: '【模拟】' + title,
        abstract,
        type: 'other',
        authors: [],
        provenance: 'local',
      },
    }
  })
  return newProject(pool)
}
