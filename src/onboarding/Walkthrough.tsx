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
    '做演示',
    '帮我做一份 4 页的 PPT，主题是「怎么把会议开得更短」。给出封面、会前准备、会上决策、会后跟进四页，用短句和可编辑的版式。',
  ],
  [
    '写代码',
    '请创建一个离线计时器网页。用一个完整的 index.html 文件交付，包含开始、暂停和重置，支持键盘操作。',
  ],
  ['做表格', '生成一份活动预算 Excel，列出物品、数量、单价和小计。用虚构数据展示三行，加上合计公式。'],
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
      toast('示例清单已保存。')
    } catch (e) {
      if (!(e instanceof Error && e.message.includes('取消'))) warn(e)
    } finally {
      save(false)
    }
  }
  const steps = [
    {
      icon: PanelsTopLeft,
      title: '先选一个模型',
      note: '在输入框旁选择模型。登录灵元后，可以挑选分组、令牌和模型。点「思考」只会调整当前对话，发送后才使用模型额度。',
    },
    isAndroid
      ? {
          icon: Camera,
          title: '把眼前的资料带进来',
          note: '拍一张照片，或从相册选图。可以只在手机上识字，先改正姓名和数字，再决定是否要发给模型。',
        }
      : {
          icon: FolderOpen,
          title: '选个文件夹继续工作',
          note: '点项目文件夹，选择本机目录。侧栏里点同一目录旁的加号，可以新开对话。会话各自保存，项目文件共用。平时问答可以跳过。',
        },
    {
      icon: MessageSquareText,
      title: '说清你要的结果',
      note: '用「智能」直接交代任务，写上格式或页数。想只听建议选「对话」，先检查步骤选「规划」。挑一个例子，试着改成自己的要求。',
    },
    {
      icon: ShieldCheck,
      title: '写入前先看一眼',
      note: isAndroid
        ? '收到电脑任务的审核请求时，先看内容会写到哪里。窗口控制等需要本人确认的操作只能在原电脑批准。'
        : '写入项目或运行命令前，先看目标和差异。操作其他应用时，选择一个可见窗口授权，读取和操作都需要你在本机确认。',
    },
    {
      icon: FileDown,
      title: '拿到实际文件',
      note: '点结果卡片可以查看作品、另存文件或交给配对设备。找以前的文件，到「工具箱 → 对话文件」。试着保存下面这份本机示例，不调用模型。',
    },
    {
      icon: isAndroid ? Laptop : Smartphone,
      title: '换台设备，接着做',
      note: isAndroid
        ? '打开「设备接力」。同一网络下用手机扫电脑配对码。跨网络时，两端登录同一灵元账号，发送邀请并核对校验码。'
        : '同一网络下让手机扫描电脑配对码。跨网络时，两端登录同一灵元账号，发送邀请并核对校验码。原设备保持在线，另一台就能跟进任务。',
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
            <strong>{model?.route.model || '还没有选择模型'}</strong>
            <button className="text-btn" onClick={() => visit(() => show({ activeDialog: 'route' }))}>
              {model ? '切换模型' : '连接模型'}
              <ArrowRight size={15} />
            </button>
          </div>
        )}
        {at === 1 && (
          <div className="ly-tour-box">
            <strong>{isAndroid ? '拍好后可以取消' : '暂时没有项目也能开始'}</strong>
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
              {isAndroid ? '试试拍照' : '项目文件夹'}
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
              放入新草稿，稍后发送
              <ArrowRight size={15} />
            </button>
          </>
        )}
        {at === 3 && (
          <div className="ly-tour-demo">
            <small>审核演练 · 不会修改真实文件</small>
            <strong>新建　行程清单.md</strong>
            {lesson === undefined ? (
              <div className="row">
                <button className="btn" onClick={() => tryIt(false)}>
                  拒绝演练
                </button>
                <button className="btn" onClick={() => tryIt(true)}>
                  模拟允许
                </button>
              </div>
            ) : (
              <div className="row">
                <span role="status">{lesson ? '已模拟同意本次新建。' : '已拒绝，原文件保持不变。'}</span>
                <button className="text-btn" onClick={() => tryIt(undefined)}>
                  <RotateCcw size={15} />
                  再试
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
              保存示例
            </button>
          </div>
        )}
        {at === 5 && (
          <div className="ly-tour-box">
            <ListChecks size={20} />
            <strong>需要时再连接</strong>
            <button className="text-btn" onClick={() => visit(() => go('link'))}>
              去设备接力
              <ArrowRight size={15} />
            </button>
          </div>
        )}
      </section>
    </Modal>
  )
}
