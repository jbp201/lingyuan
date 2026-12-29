/** Separate IDs preserve the appearance of existing decks and named templates. */
export const collections = {
  journal: {
    label: '学刊蓝',
    use: '研究报告与论文答辩',
    base: '#FCFAF5',
    ink: '#142E42',
    brand: '#123F61',
    soft: '#E3EBEF',
    accent: '#A44425',
    field: '#123F61',
    onField: '#FFFFFF',
    subtle: '#496173',
    series: ['#123F61', '#B04626', '#11766B', '#8B6313'],
  },
  briefing: {
    label: '复盘橙',
    use: '团队复盘与经营分析',
    base: '#FCFCF9',
    ink: '#181E23',
    brand: '#252D32',
    soft: '#E7EAE8',
    accent: '#B73E04',
    field: '#FF783A',
    onField: '#171C21',
    subtle: '#4C5861',
    series: ['#C84206', '#24313A', '#007374', '#84651B'],
  },
  launch: {
    label: '极夜青',
    use: '产品发布与技术分享',
    base: '#07191F',
    ink: '#F0FAF8',
    brand: '#58EFDA',
    soft: '#17343B',
    accent: '#CEF678',
    field: '#58EFDA',
    onField: '#041D23',
    subtle: '#AFC9CA',
    series: ['#50EAD5', '#C4EF78', '#FFBA78', '#7FBDFD'],
  },
  seminar: {
    label: '讲义黄',
    use: '课堂讲解与操作示范',
    base: '#FCFBF2',
    ink: '#123B35',
    brand: '#074D44',
    soft: '#E0EEE5',
    accent: '#A44821',
    field: '#FFD658',
    onField: '#103A33',
    subtle: '#406158',
    series: ['#07594C', '#BB4F20', '#2E609B', '#796418'],
  },
}

export type CollectionId = keyof typeof collections
export const designIds = Object.keys(collections) as CollectionId[]
export const hasDesign = (key: string): key is CollectionId => Object.hasOwn(collections, key)
export const designSeries = {
  journal: collections.journal.series,
  briefing: collections.briefing.series,
  launch: collections.launch.series,
  seminar: collections.seminar.series,
}

/** Only the academic collection changes the type family. All files still
 * contain editable Unicode text even when a viewer substitutes its own font. */
export const fontFace = (id: string) => (id === 'journal' ? 'SimSun' : 'Microsoft YaHei')
export const photoShade = (id: string) =>
  hasDesign(id)
    ? { journal: '#081E34', briefing: '#27170E', launch: '#031E23', seminar: '#062C28' }[id]
    : '#091332'
export const canvasFamily = (id: string) =>
  id === 'journal' ? '"SimSun","Songti SC","Noto Serif CJK SC",serif' : undefined
export const themeChip = (id: string, classic: { brand: string; accent: string }) => {
  const [a, b] = hasDesign(id)
    ? [collections[id].field, id === 'journal' ? collections[id].accent : collections[id].onField]
    : [classic.brand, classic.accent]
  return 'linear-gradient(115deg,' + a + ' 50%,' + b + ' 50%)'
}
