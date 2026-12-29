import { AlignmentType, LevelFormat, LevelSuffix, type INumberingOptions } from 'docx'

type Lane = {
  spaces: number
  separator?: string
  start: number
  next: number
  instance: number
  repeated: boolean
}

/** Word's body lists have their own IDs. They must not consume, restart or
 * otherwise interfere with a school's native chapter numbering. */
export class WordLists {
  private lanes: Lane[] = []
  private last = -2
  private serial = 0
  private definitions = new Map<string, INumberingOptions['config'][number]>()
  constructor(
    private readonly lines: string[],
    private readonly keepLabels: boolean,
  ) {}
  take(index: number) {
    const line = this.lines[index].trimEnd()
    // Keep decimal values, years, leading-zero codes and literal numbering
    // used by review anchors intact. A list marker needs following whitespace.
    const match = line.match(/^([ \t]*)(?:([-*+])|([1-9]\d{0,2})([.)、]))[ \t]+(\S.*)$/u)
    if (!match || (!match[2] && this.keepLabels)) return
    const spaces = match[1].replace(/\t/g, '    ').length
    const marker = Number(match[3] || 1),
      separator = match[4]
    const gap = index !== this.last + 1
    if (gap && (index !== this.last + 2 || this.lines[index - 1]?.trim())) this.lanes = []
    this.last = index
    while (this.lanes.length && this.lanes.at(-1)!.spaces > spaces) this.lanes.pop()
    let lane = this.lanes.at(-1)
    if (
      !lane ||
      lane.spaces !== spaces ||
      lane.separator !== separator ||
      (separator && marker !== lane.next && !(marker === 1 && !gap && lane.repeated))
    ) {
      if (lane?.spaces === spaces) this.lanes.pop()
      if (this.lanes.length === 9) this.lanes.pop()
      lane = {
        spaces,
        separator,
        start: marker,
        next: marker,
        instance: ++this.serial,
        repeated: marker === 1,
      }
      this.lanes.push(lane)
    }
    lane.repeated &&= marker === 1
    lane.next++
    const level = this.lanes.length - 1
    if (!separator) return { text: match[5], bullet: { level } }
    const symbol = separator === '.' ? 'dot' : separator === ')' ? 'paren' : 'comma'
    const reference = 'ly-body-' + symbol + '-' + lane.start + '-' + level
    if (!this.definitions.has(reference)) {
      this.definitions.set(reference, {
        reference,
        levels: Array.from({ length: level + 1 }, (_, depth) => ({
          level: depth,
          format: LevelFormat.DECIMAL,
          start: depth === level ? lane!.start : 1,
          text: '%' + (depth + 1) + separator,
          suffix: LevelSuffix.SPACE,
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 500 * (depth + 1), hanging: 420 } } },
        })),
      })
    }
    return { text: match[5], numbering: { reference, level, instance: lane.instance } }
  }
  numbering(existing?: INumberingOptions): INumberingOptions | undefined {
    return this.definitions.size
      ? { config: [...(existing?.config ?? []), ...this.definitions.values()] }
      : existing
  }
}
