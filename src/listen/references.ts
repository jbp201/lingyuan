import { AudioLines } from 'lucide-react'
import { go, id, scope } from '../core/app'
import type { Result } from '../ui/search-index'
import type { Source } from '../materials/mentions/catalog'
import { library, readRecord } from './library'
import { duration } from './edit'

export async function indexItems(owner: string): Promise<Result[]> {
  const list = await library(owner)
  return list.map((r) => ({
    group: '作品',
    key: 'transcript/' + r.id,
    title: r.title,
    note: '文字稿 · ' + duration(r.duration) + ' · ' + r.count + ' 段',
    at: r.updated,
    icon: AudioLines,
    words: '录音 访谈 文字稿 字幕 语音 会议纪要',
    open: () => go('listen', { listenRequest: { id: id(), record: r.id } }),
  }))
}
export async function mentions(owner: string): Promise<Source[]> {
  const list = await library(owner)
  return list.map((r) => ({
    group: '文字稿',
    key: 'transcript/' + r.id,
    name: r.title,
    time: r.updated,
    label: '文字稿',
    content: '',
    load: async () => {
      if (owner !== scope()) throw Error('请在原账号下打开。')
      const record = await readRecord(owner, r.id)
      if (record.updated !== r.updated) throw Error('这份文字稿已编辑，请重新选择。')
      return record.cues
        .filter((v) => v.text.trim())
        .map((c) => '[' + duration(c.start) + '] ' + c.text)
        .join('\n\n')
    },
  }))
}
