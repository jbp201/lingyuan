import { ArrowUpFromLine, BookOpenText, Check, FileText, LibraryBig, ScanSearch } from 'lucide-react'
import type { SourceTab } from './AddSources'

export function Start({ add }: { add: (tab: SourceTab) => void }) {
  return (
    <div className="lyk-start">
      <div className="lyk-intro">
        <div className="lyk-art" aria-hidden>
          <div className="lyk-art-book">
            <BookOpenText size={28} strokeWidth={1.5} />
          </div>
          <div className="lyk-art-sheet">
            <FileText size={18} />
            <i />
            <i />
            <i />
            <i />
          </div>
          <span>
            <ScanSearch size={27} strokeWidth={1.8} />
          </span>
        </div>
        <h2>让每个结论都有出处</h2>
        <p>
          把论文、笔记和工作文件放在一起检索。
          <br />
          选出关键片段，回到原页核对，整理成带出处的文档。
        </p>
        <div className="lyk-intro-actions">
          <button className="btn big primary" onClick={() => add('works')}>
            <LibraryBig size={17} />
            选择作品或笔记
          </button>
          <button className="btn big" onClick={() => add('files')}>
            <ArrowUpFromLine size={17} />
            从本机导入
          </button>
        </div>
        <p className="lyk-formats">PDF　Word　Excel　PowerPoint　Markdown　题录</p>
        <p className="lyk-privacy">
          <Check size={15} />
          本机建立索引，提问前可逐条确认引文。
        </p>
      </div>
    </div>
  )
}
