import { useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileDown,
  FileText,
  FolderOpen,
  Laptop,
  ListChecks,
  MessageSquareText,
  PanelsTopLeft,
  Smartphone,
  Camera,
  Download,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { go, show, newChat, threadById, ui, toast, warn } from '../core/app'
import { useBinding } from '../core/models'
import { isAndroid, platform } from '../platform'
import { openFolders } from '../folders'
import { takePhoto } from '../mobile/photo'
import { Modal } from '../ui/primitives'
import { saveTour, useTour, dismissTour } from './tour'
import './tour.css'

const examples = [
  [
    '做 PPT',
    '做一份 4 页的可编辑 PPT《怎么把会议开得更短》。封面、会前准备、会上决策、会后跟进各一页，用短句。',
  ],
  ['写网页', '用一个 index.html 文件写个离线计时器。可以点按钮或用键盘开始、暂停和重置。'],
  ['做表格', '做一份 Excel 活动预算表，列出物品、数量、单价和小计。填 3 行虚构数据，用公式求合计。'],
]
export default function Tour() {
  const at = useTour((s) => s.at)
  const model = useBinding()
  const [choice, select] = useState(0)
  const [lesson, tryIt] = useState<boolean>()
  const [saving, save] = useState(false)
  const finished = at === 5
  const close = () => show({ activeDialog: undefined })
  const finish = () => {
    dismissTour()
    close()
  }
  const next = () => (finished ? finish() : saveTour(at + 1))
  const visit = (action: () => void) => {
    next()
    close()
    action()
  }
  const demo = async () => {
    save(true)
    try {
      await platform.saveFile(
        '灵元上手清单.txt',
        'text/plain',
        new TextEncoder().encode(
          '灵元上手清单\r\n\r\n□ 明确要交付的文件和格式\r\n□ 核对所选模型、项目和材料\r\n□ 修改原件前先查看差异\r\n□ 保存并复核结果\r\n',
        ),
      )
      toast('清单已保存。')
    } catch (e) {
      if (!(e instanceof Error && e.message.includes('取消'))) warn(e)
    } finally {
      save(false)
    }
  }
  const steps = [
    {
      icon: PanelsTopLeft,
      title: '选择模型',
      note: '用自己的密钥，点「添加 API → DeepSeek API」。用灵元的分组和令牌，先登录灵元。',
    },
    isAndroid
      ? {
          icon: Camera,
          title: '拍照识字',
          note: '拍照或从相册选图，可在手机上识别文字。核对姓名和数字后，再决定是否发给模型。',
        }
      : {
          icon: FolderOpen,
          title: '打开项目文件夹',
          note: '在侧栏点文件夹旁的「+」新建对话。同一项目里的对话共用文件，记录各自保存。',
        },
    {
      icon: MessageSquareText,
      title: '描述任务',
      note: '用「智能」描述任务，可指定格式或页数。提问用「对话」，先看步骤用「规划」。',
    },
    {
      icon: ShieldCheck,
      title: '核对操作',
      note: isAndroid
        ? '批准前，先核对电脑上要改的文件和内容。窗口操作只能在原电脑批准。'
        : '写入前核对文件差异，运行前核对命令。使用「电脑操作」时先选窗口，查看和操作都要在本机确认。',
    },
    {
      icon: FileDown,
      title: '保存文件',
      note: '点结果卡片预览、另存或发给配对设备。以前的文件在「工具箱 → 对话文件」。保存下方清单不调用模型。',
    },
    {
      icon: isAndroid ? Laptop : Smartphone,
      title: '连接手机和电脑',
      note: isAndroid
        ? '同一网络下，扫描电脑上的配对码。跨网络时，两端登录同一灵元账号，发送邀请并核对校验码。'
        : '同一网络下，用手机扫码配对。跨网络时，两端登录同一灵元账号，发送邀请并核对校验码。接力时请保持原设备在线。',
    },
  ]
  const current = steps[at]
  const Icon = current.icon
  return (
    <Modal
      extra="ly-tour"
      title="新手引导"
      close={close}
      foot={
        <>
          <button className="text-btn subtle" onClick={finish}>
            跳过引导
          </button>
          <span className="flex-1" />
          {at > 0 && (
            <button className="btn" onClick={() => saveTour(at - 1)}>
              <ArrowLeft size={15} />
              上一步
            </button>
          )}
          <button className="btn primary" onClick={next}>
            {finished ? '完成' : '下一步'}
            {finished ? <Check size={15} /> : <ArrowRight size={15} />}
          </button>
        </>
      }
    >
      <nav aria-label="引导进度" className="ly-tour-track">
        {steps.map((step, i) => (
          <button
            key={i}
            type="button"
            onClick={() => saveTour(i)}
            aria-current={at === i ? 'step' : undefined}
            aria-label={'第 ' + (i + 1) + ' 步 · ' + step.title}
            data-touched={i <= at}
          />
        ))}
        <span>{at + 1} / 6</span>
      </nav>
      <section className="ly-tour-step" key={at}>
        <Icon size={30} strokeWidth={1.6} />
        <h3>{current.title}</h3>
        <p>{current.note}</p>
        {at === 0 && (
          <div className="ly-tour-box">
            <strong>{model?.route.model || '未选择模型'}</strong>
            <button className="text-btn" onClick={() => visit(() => show({ activeDialog: 'route' }))}>
              {model ? '切换模型' : '选择模型'}
              <ArrowRight size={15} />
            </button>
          </div>
        )}
        {at === 1 && (
          <div className="ly-tour-box">
            <strong>{isAndroid ? '拍照后可取消' : '日常问答可跳过'}</strong>
            <button
              className="text-btn"
              onClick={() =>
                visit(() => {
                  if (isAndroid) {
                    void takePhoto(true)
                    return
                  }
                  const current = ui()
                  if (!['home', 'thread'].includes(current.page) || threadById(current.thread)?.origin)
                    go('home')
                  openFolders()
                })
              }
            >
              {isAndroid ? '拍照' : '选择文件夹'}
              <ArrowRight size={15} />
            </button>
          </div>
        )}
        {at === 2 && (
          <>
            <div className="ly-tour-picks">
              {examples.map(([title], i) => (
                <button key={title} aria-pressed={choice === i} onClick={() => select(i)}>
                  {title}
                </button>
              ))}
            </div>
            <div className="ly-tour-example">{examples[choice][1]}</div>
            <button
              className="text-btn"
              onClick={() => visit(() => newChat(examples[choice][1], { mode: 'auto' }))}
            >
              用此示例新建草稿
              <ArrowRight size={15} />
            </button>
          </>
        )}
        {at === 3 && (
          <div className="ly-tour-demo">
            <small>模拟审核 · 不会写入文件</small>
            <strong>新建　行程清单.md</strong>
            {lesson === undefined ? (
              <div className="row">
                <button className="btn" onClick={() => tryIt(false)}>
                  模拟拒绝
                </button>
                <button className="btn" onClick={() => tryIt(true)}>
                  模拟允许
                </button>
              </div>
            ) : (
              <div className="row">
                <span role="status">{lesson ? '已允许，未写入文件。' : '已拒绝，未写入文件。'}</span>
                <button className="text-btn" onClick={() => tryIt(undefined)}>
                  <RotateCcw size={15} />
                  再试一次
                </button>
              </div>
            )}
          </div>
        )}
        {at === 4 && (
          <div className="ly-tour-box">
            <FileText size={20} />
            <strong>灵元上手清单.txt</strong>
            <button className="text-btn" disabled={saving} onClick={() => void demo()}>
              <Download size={16} />
              保存清单
            </button>
          </div>
        )}
        {at === 5 && (
          <div className="ly-tour-box">
            <ListChecks size={20} />
            <strong>可稍后配对</strong>
            <button className="text-btn" onClick={() => visit(() => go('link'))}>
              打开设备接力
              <ArrowRight size={15} />
            </button>
          </div>
        )}
      </section>
    </Modal>
  )
}
