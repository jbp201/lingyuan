export function literalPattern({
  query,
  matchCase,
  whole,
}: {
  query: string
  matchCase: boolean
  whole: boolean
}) {
  if (!query || query.length > 512 || /[\r\n\0\p{Cs}]/u.test(query))
    throw Error('请输入单行查找文字，最多 512 个字符。首尾空格也参与匹配。')
  const text = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // JS's ASCII-only \b does not give the expected result for 中文 and $name.
  const word = '[$_\\p{ID_Continue}\\u200c\\u200d]'
  const source = whole ? '(?<!' + word + ')' + text + '(?!' + word + ')' : text
  return new RegExp(source, matchCase ? 'gu' : 'giu')
}
