// Keep source material such as [@other] visible as text, never as an extra citation
// or an embedded image in the editable Markdown copy. Word and Excel use literal values.
export function literal(text: string) {
  return text
    .replace(/\r?\n/g, ' ')
    .replaceAll('`', '&#96;')
    .replace(/\[(?:@|\^)[^\]\n]+\]|!\[[^\]\n]*\]\([^)\n]*\)/g, (raw) => '`' + raw + '`')
}
export const quoteBlock = (text: string) =>
  text
    .split('\n')
    .map((line) => '> ' + literal(line))
    .join('\n')
