import { useState } from 'react'
import { ReceiptText, Sparkles } from 'lucide-react'
import { Modal } from '../ui/primitives'
import { usageCoverage } from '../core/receipts'
import type { Source } from '../assemble/pages'
import { envelope, type Envelope, type Endpoint, type Receipt } from './agent'

export function Consent({
  sources,
  text,
  endpoint,
  textOnly,
  submit,
  close,
}: {
  sources: Source[]
  text: string
  endpoint: Endpoint
  textOnly: boolean
  submit: (message: Envelope) => void
  close: () => void
}) {
  const [names, setNames] = useState(false)
  const message = envelope(text, sources, names)
  return (
    <Modal
      title="检查模型排页请求"
      extra="pdpl-modal pdpl-consent"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={() => submit(message)}>
            <Sparkles size={15} />
            确认调用模型
          </button>
        </>
      }
    >
      <div className="pdpl-highlight">
        <b>{endpoint.name}</b>
        <p>
          {endpoint.route.model} · {textOnly ? '结构化文字' : '页码工具'} · {endpoint.route.protocol}
        </p>
      </div>
      <p>
        {textOnly ? '本次独立请求 1 轮。' : '最多 3 轮，包含排页规则和工具定义，允许一次页码纠正。'}
        按所选服务计量。
      </p>
      <div className="pdpl-what">
        <b>将发送的要求</b>
        <p>{text.trim()}</p>
        <div className="pdpl-heading">
          <b>原件清单</b>
          <small>{names ? '含名称' : '仅代号与页数'}</small>
        </div>
        <ul>
          {message.files.map((file) => (
            <li key={file.id}>
              <b>{file.id}</b>
              <span>{file.name}</span>
              <strong>{file.pages} 页</strong>
            </li>
          ))}
        </ul>
      </div>
      <label className="pdpl-checkbox">
        <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />
        另附文件名或作品标题，便于按名称区分
      </label>
      <details className="pdpl-help">
        <summary>查看用户消息原文</summary>
        <pre className="pdpl-payload" tabIndex={0}>
          {message.text}
        </pre>
      </details>
      <p className="pdpl-hint">
        不附原 PDF、缩略图、批注、其他附件或历史对话。文字要求里手写的文件名、姓名等仍会发送，请先自行检查。
      </p>
      <p className="pdpl-hint">模型只提议排页方式，不能读取原件。返回后仍须由你预览并确认生成。</p>
    </Modal>
  )
}

const format = (n: number) => n.toLocaleString('zh-CN')
export function ReceiptInfo({ receipt }: { receipt: Receipt }) {
  const coverage = usageCoverage(receipt.usage, receipt.rounds)
  const counters = receipt.usage
  const status = { completed: '完成', cancelled: '已停止', error: '请求未完成', limit: '达到轮次上限' }[
    receipt.status
  ]
  return (
    <details className="pdpl-receipt">
      <summary>
        <ReceiptText size={15} />
        <span>
          {receipt.model} ·{' '}
          {coverage === 'unknown'
            ? '用量未返回'
            : (coverage === 'partial' ? '已报告 ' : '') + format(counters.total) + ' Tokens'}
        </span>
      </summary>
      <p>
        {receipt.routeName} · {receipt.protocol} · {new Date(receipt.at).toLocaleString('zh-CN')}
      </p>
      <p>
        {receipt.method === 'tool'
          ? '原生页码工具'
          : receipt.method === 'json'
            ? '模型结构化文字'
            : '没有可用页序'}{' '}
        · {status} · {receipt.rounds.length} 轮 · {(receipt.duration / 1000).toFixed(1)} 秒
      </p>
      {coverage !== 'unknown' && (
        <p>
          输入 {format(counters.input)} · 输出 {format(counters.output)} · 缓存 {format(counters.cached)} ·
          思考 {format(counters.reasoning)}
        </p>
      )}
      {coverage !== 'complete' && (
        <p className="pdpl-warn">
          {coverage === 'partial' ? '只合计已返回用量的轮次。' : '服务没有返回用量，不能据此认定没有计费。'}
        </p>
      )}
      <ol>
        {receipt.rounds.map((r) => (
          <li key={r.round}>
            {r.model} · {r.usage ? format(r.usage.total) + ' Tokens' : '未报告'} ·{' '}
            {(r.elapsedMs / 1000).toFixed(1)} 秒
          </li>
        ))}
      </ol>
      <p>可在「使用记录」中按时间查看。实际扣费以服务方账单为准。</p>
    </details>
  )
}
