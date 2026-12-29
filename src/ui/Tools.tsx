import { useState, useRef } from 'react'
import { FileText, FlaskConical, Folder, Image, Presentation, QrCode, ScanText, Table2 } from 'lucide-react'
import QRCode from 'qrcode'
import { go, newChat, openStudio, show, toast, useUI, warn } from '../core/app'
import { platform } from '../platform'
import { base64Decode } from '../shared/lan'
import type { PageId } from '../core/types'
import { pages } from './navigation'
import { Page, Row, Modal, Field, Spinner } from './primitives'
import { copyText } from '../core/clipboard'
import { intake } from './Intake'
export default function Tools() {
  const current = useUI((s) => s.currentTool)
  const [source, setSource] = useState('')
  const [image, setImage] = useState('')
  const [result, setResult] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const receive = useRef<HTMLInputElement>(null)
  const tools: PageId[] = [
    'spaces',
    'planner',
    'team',
    'transfer',
    'organize',
    'samples',
    'library',
    'knowledge',
    'code',
    'python',
    'board',
    'scan',
    'listen',
    'study',
    'assemble',
    'bilingual',
    'workflow',
    'creative',
    'link',
    'models',
    'usage',
    'settings',
  ]
  const read = async (f: File) => {
    if (!platform.recognizeText) return
    setBusy(true)
    try {
      setResult(await platform.recognizeText(new Uint8Array(await f.arrayBuffer())))
    } catch (e) {
      warn(e)
    } finally {
      setBusy(false)
    }
  }
  const makeQR = async () => {
    try {
      setImage(
        await QRCode.toDataURL(source, {
          width: 640,
          margin: 3,
          color: { dark: '#171b38' },
          errorCorrectionLevel: 'M',
        }),
      )
    } catch {
      toast('内容过长，请缩短后重试。', 'alert')
    }
  }
  return (
    <Page title="工具箱" caption="不必切换应用，就能把工作接着做完。">
      <div className="tool-grid">
        {(
          [
            ['document', FileText, 'Word 文稿', 'blue'],
            ['sheet', Table2, 'Excel 表格', 'teal'],
            ['slides', Presentation, 'PPT 演示', 'amber'],
            ['research', FlaskConical, '研究文献', 'violet'],
          ] as const
        ).map(([kind, Icon, title, tone]) => (
          <button key={kind} onClick={() => openStudio({ kind })}>
            <span className={'tone ' + tone}>
              <Icon size={21} />
            </span>
            {title}
          </button>
        ))}
      </div>
      <div className="group-list">
        <input
          type="file"
          multiple
          hidden
          ref={receive}
          onChange={(e) => {
            if (e.target.files?.length) intake([...e.target.files])
            e.target.value = ''
          }}
        />
        <Row
          icon={Folder}
          title="智能打开文件"
          note="识别格式，选择交给对话、阅读、扫描、三维或编程工具"
          onClick={() => receive.current?.click()}
        />
        <Row
          icon={Folder}
          title="打开本地文档"
          note="PDF、Word、Excel、演示稿与题录"
          onClick={() => openStudio()}
        />
        {platform.recognizeText && (
          <Row
            icon={ScanText}
            title="图片识字"
            note="在设备上提取中文和英文"
            onClick={() => show({ currentTool: 'ocr' })}
          />
        )}
        <Row
          icon={QrCode}
          title="制作二维码"
          note="文字或链接转为 PNG 图片"
          onClick={() => show({ currentTool: 'qr' })}
        />
        <Row
          icon={FileText}
          title="文字整理"
          note="去除空行、重复行与多余空格"
          onClick={() => show({ currentTool: 'text' })}
        />
      </div>
      <h2 className="section-title">其他入口</h2>
      <div className="group-list">
        <Row
          icon={FileText}
          title="灵元使用手册"
          note="离线查找功能和操作步骤"
          onClick={() => show({ activeDialog: 'manual' })}
        />
        {tools.map((page) => (
          <Row key={page} title={pages[page][0]} icon={pages[page][1]} onClick={() => go(page)} />
        ))}
      </div>
      {current && (
        <Modal
          title={current === 'qr' ? '制作二维码' : current === 'ocr' ? '图片识字' : '文字整理'}
          close={() => show({ currentTool: undefined })}
        >
          <div className="form-stack">
            {current === 'ocr' ? (
              <>
                <input
                  type="file"
                  hidden
                  accept="image/*"
                  ref={file}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) void read(f)
                  }}
                />
                <button className="btn" onClick={() => file.current?.click()}>
                  {busy ? <Spinner /> : <Image size={16} />}选择图片
                </button>
              </>
            ) : (
              <>
                <Field label="原始内容">
                  <textarea
                    value={source}
                    rows={6}
                    onChange={(e) => {
                      setSource(e.target.value)
                      setImage('')
                    }}
                  />
                </Field>
                <button
                  className="btn primary"
                  disabled={!source.trim()}
                  onClick={() =>
                    current === 'qr'
                      ? void makeQR()
                      : setResult(
                          [
                            ...new Set(
                              source
                                .split('\n')
                                .map((t) => t.trim().replace(/[ \t]+/g, ' '))
                                .filter(Boolean),
                            ),
                          ].join('\n'),
                        )
                  }
                >
                  {current === 'qr' ? '生成二维码' : '整理文字'}
                </button>
              </>
            )}
            {current === 'qr' && image && (
              <>
                <img src={image} alt="生成的二维码" style={{ width: 220, alignSelf: 'center' }} />
                <button
                  className="btn"
                  onClick={() =>
                    void platform
                      .saveFile('灵元二维码.png', 'image/png', base64Decode(image.split(',')[1]))
                      .catch(warn)
                  }
                >
                  保存到本机
                </button>
              </>
            )}
            {current !== 'qr' && result && (
              <>
                <Field label="结果">
                  <textarea value={result} rows={7} onChange={(e) => setResult(e.target.value)} />
                </Field>
                <div className="row wrap">
                  <button
                    className="btn"
                    onClick={() =>
                      void copyText(result)
                        .then(() => toast('已复制'))
                        .catch(warn)
                    }
                  >
                    复制
                  </button>
                  <button
                    className="btn"
                    onClick={() => openStudio({ kind: 'document', text: result, title: '识别与整理' })}
                  >
                    转为文稿
                  </button>
                  <button className="btn" onClick={() => newChat(result)}>
                    带入对话
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </Page>
  )
}
