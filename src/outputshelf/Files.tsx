import { useMemo } from 'react'
import { FileSetCard } from '../delivery/FileSetCard'
import { checkedFiles, type FileSet } from '../delivery/files'
import type { Thread } from '../core/types'

export default function Files({ set, thread }: { set: FileSet; thread: Thread }) {
  const verified = useMemo(() => {
    try {
      const files = checkedFiles(set.files)
      return {
        id: set.id,
        localCopy: set.localCopy,
        extracted: set.extracted,
        files,
        title: set.title?.trim() || '对话文件',
      }
    } catch {
      return null
    }
  }, [set])
  if (!verified)
    return (
      <p className="lyos-problem" role="alert">
        文件记录不完整或格式不支持。可回到原消息核对。
      </p>
    )
  return <FileSetCard set={verified} thread={thread} />
}
