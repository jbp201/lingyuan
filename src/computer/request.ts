import type { WindowLevel } from './contracts'

// Only route explicit requests for a live application. This classifier cannot
// enumerate windows, grant access, submit a prompt or execute an action.
export function windowRequest(raw: string): WindowLevel | undefined {
  if (!raw || raw.length > 1800) return
  const text = raw.trim().normalize('NFKC')
  if (
    !text ||
    /^[\/\x60#>]/u.test(text) ||
    /(?:[?]|如何|怎么|能否|可以吗|怎么办|教我|教程|解释|文档|介绍一下|举例|例如|需求分析|设计一[个款]|编写|实现[一这]|开发[一这]|代码|脚本|网页源码|模拟操作|演示一下|排查|截图|图片里|照片里|仅描述|只回答|只需告诉|暂不|别操作|不(?:要|用|必|需要|可|允许)(?:真的|实际|直接)?(?:操作|控制|访问|接管|连接|填写|填入|输入|查看|读取|替我|动)|(?:登录|注册|支付|验证码|信用卡|密钥|密码|转账)窗口)/iu.test(
      text,
    )
  )
    return
  const start = text.slice(0, 230)
  const explicit =
    /(?:操作|操控|控制|连接|接管)(?:(?:我|当前|这台|本机|我的|现在|正在|已打开|目标|这个|该|一下|本地|桌面上|的|\s){0,6})(?:电脑|计算机|桌面|应用|软件|窗口|程序)/u.test(
      start,
    ) || /^(?:请|帮我|请帮我|使用|启用|用)?(?:灵元)?(?:电脑操作|窗口操作)(?:[：:,。.，\s]|$)/u.test(start)
  const target =
    /(?:当前|正在|现在|已打开|打开的|这个|屏幕上的|在|把|将|给|帮我|请|查看|检查|读取|列出|填写|选择|操作|控制)[^。!;\n]{0,48}窗口|(?:已打开|当前打开|正在运行|正在使用)的?(?:应用|程序|软件|表单|记事本)/u.test(
      start,
    )
  const modify =
    /(?:填入|填写|填好|填上|填表|填到|输入|替换|写入|录入|勾选|选中|取消勾选|设置为|改为|改成|设为|填为)/u
  const observe =
    /(?:帮我看|看一下|看看|列出|告诉我|说出|核对|找出|查看|检查|读取|观察|识别|有哪些|显示了什么|定位)/u
  const action =
    /(?:打开菜单|点击|单击|点按|按下|翻页|切换|滚动|向[上下左右]滚|展开|收起|点一下|提交|保存|导出)/u
  const positive = text.replace(
    /(?:不要|不必|不用|不需要|不得|禁止|别|勿|不)(?:再|尝试|自行|自动|替我|直接)?(?:点击|点|按下|提交|保存|导出|发送|确认|按钮|或|和|、|\s)+/gu,
    '',
  )
  const form = modify.test(positive)
  const step = action.test(positive)
  const view = observe.test(positive)
  if (!explicit && (!target || !(form || step || view))) return
  if (
    !explicit &&
    /(?:浏览器|页面|应用程序)?窗口(?:期|大小|尺寸|函数|模块|管理器|模式|样式|设计|图标|类名|句柄)/u.test(
      start,
    )
  )
    return
  if (/只(?:允许|能|需|要)?(?:查看|读取|看|观察)|仅读|仅查看/u.test(text)) return 'view'
  if (step) return 'full'
  if (form) return 'form'
  if (view) return 'view'
  return explicit ? 'full' : undefined
}
