import { FileImage, RotateCw, Search } from 'lucide-react'
import { Modal } from '../../ui/primitives'
import { asRanges } from '../ranges'
import type { ReviewPrompt } from './status'
import { Proofread } from './Proofread'

export function ReviewTextLayer({ prompt }: { prompt: ReviewPrompt }) {
  const { summary, answer } = prompt
  if (prompt.pages?.length) return <Proofread pages={prompt.pages} answer={answer} />
  const { indexed, total, protected: protectedPages, blank, failed, incomplete } = summary
  const retry = incomplete.length ? 0 : blank.length + failed.length
  return (
    <Modal
      title="核对可检索范围"
      extra="lys-dialog lys-search-review"
      hint="页面图像会全部保留，顺序不变。"
      close={() => answer('cancel')}
      foot={
        <>
          <button type="button" className="btn" onClick={() => answer('cancel')}>
            取消导出
          </button>
          {!!retry && (
            <button type="button" className="btn" onClick={() => answer('retry')}>
              <RotateCw size={15} />
              重试 {retry} 页
            </button>
          )}
          <button type="button" className="btn primary" onClick={() => answer('continue')}>
            {indexed ? '继续导出' : '导出图片 PDF'}
          </button>
        </>
      }
    >
      <div className="lys-search-details">
        <strong role="status">
          {indexed ? <Search size={18} /> : <FileImage size={18} />}
          {indexed ? indexed + ' / ' + total + ' 页含检索文字' : '本次没有可检索的文字'}
        </strong>
        {!!protectedPages.length && <p>第 {asRanges(protectedPages)} 页含遮挡，只保留图像。</p>}
        {!!blank.length && <p>第 {asRanges(blank)} 页未读到文字，只保留图像。</p>}
        {!!failed.length && <p>第 {asRanges(failed)} 页未能完成本机识别，只保留图像。</p>}
        {!!incomplete.length && (
          <p>第 {asRanges(incomplete)} 页有本机字体不支持的字符。这些字符只在图像中显示，无法搜索。</p>
        )}
        {!!retry && (
          <small>
            重试只处理未读到文字和识别失败的页面。若纸张歪斜或模糊，可以取消导出后先调整四角和图像模式。
          </small>
        )}
      </div>
    </Modal>
  )
}
