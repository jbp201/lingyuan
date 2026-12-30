# 灵元 Android

应用包为 `com.lingyuan.workbench`，首版 `3.0.0` 的版本号为 `30000`。应用把 React 资源打包在本机，手机端可独立登录和使用模型。电脑配对由用户单独发起。

## 手机首页

没有电脑也可以使用。默认从「对话」开始，底部切换任务、工具和个人设置。点「＋」打开添加面板，顶部放拍照、相册、文件和扫描。需要关联项目、团队或多模型时，展开「更多操作」。布局可以在本机调整。

拍照或选图后，可选「问这张图」「提取文字」或「扫描成文档」。仅在发送任务后才会把所选内容提交给当前模型。可以先在本机核对文字，移除原图。长按启动图标进「拍照问灵元」会准备一条新草稿，原草稿仍可从草稿箱找回。

## 把几张照片一起整理

在首页点「相册」，或从输入框的加号选图。可以一次选多张，拍完一张后也能再拍。点击缩略图只改变当前预览，是否带入草稿由勾选决定。遇到漏页或倒置，先移动、旋转或换图，再按顺序识字。

- 选「提取文字」后逐张核对。系统会按顺序在本机识别，遇到模糊文字可以重试、补写、略过。中途停止会忽略迟到的识别结果。点「只加文字到草稿」不附原图，原草稿中已有的材料保留。
- 选「加入图片」时会按方向重新编码、使用中性文件名，长边最多 2400 像素。需要保留原始照片和元数据时请另外备份。照片本身可能仍有姓名、人脸、条码和位置等敏感信息。
- 选「扫描成文档」会把选中页面单独放入一份新扫描件，保留原来的扫描记录。可在扫描台继续校正和识别表格。

每批可整理 20 张照片。草稿中材料总数最多 10 份，单图最多 8 MiB，图片编码后总量最多 24 MiB。只加文字最多带入 64,000 个字符。尚未确认的图片暂存在当前处理页面，切换账号或系统结束应用后可能丢失。系统相册多选能力取决于设备和文件选择器。

## 本地构建

按 [Capacitor 9 Android 要求](https://capacitorjs.com/docs/updating/9-0) 准备 Node.js 24、JDK 21 或兼容版本、Android SDK Platform 37 和 Build Tools 36.0.0。设置 `JAVA_HOME` 和 `ANDROID_HOME`。最低系统为 Android 8.0，建议先更新 Android System WebView。应用使用 Gradle Wrapper，首次构建会下载依赖。

在仓库根目录运行以下 PowerShell 命令。

```powershell
npm ci
npm run android:sync
.\android\gradlew.bat -p android :app:assembleDebug
```

调试 APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。修改前端后重新执行 `npm run android:sync`，确保打包使用当前的 `dist`。应用在设备上使用本地 HTTPS 源，开发机地址不会写入正式版。

## 发布签名

保留应用原签名以便后续更新。首次创建独立发行版时，在仓库外的受限目录内用 `keytool` 生成 PKCS12 文件。通过交互提示输入密码，避免把密码写进命令行历史。

```powershell
keytool -genkeypair -keystore lingyuan-release.p12 -storetype PKCS12 -alias lingyuan -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 12000
```

在密钥文件旁创建 `signing.properties`，将下面两处占位内容替换为实际口令。`storeFile` 使用相对于配置所在目录的文件名。签名文件与配置都应离线备份，避免同步到代码托管平台。

```properties
storeFile=lingyuan-release.p12
keyAlias=lingyuan
storePassword=<keystore password>
keyPassword=<key password>
```

回到仓库根目录，设置外部配置路径并构建。仅在需要应用商店用的 AAB 时添加 `-Bundle`。

```powershell
$env:LINGYUAN_ANDROID_SIGNING = 'E:\AndroidSigning\signing.properties'
.\scripts\android-release.ps1 -Bundle
```

脚本会校验产物签名并输出 SHA-256 校验值。APK 位于 `android/app/build/outputs/apk/release/app-release.apk`，AAB 位于 `android/app/build/outputs/bundle/release/app-release.aab`。调试签名无法直接覆盖正式版，卸载前请先备份本机数据。

默认从仓库根目录的 `package.json` 读取 `version` 和 `androidVersionCode`。构建时可以用环境变量 `LINGYUAN_VERSION` 和 `LINGYUAN_VERSION_CODE` 分别覆盖这两个值。发布更新要保持包名和签名一致，并使用递增的整数版本号，确保候选版可直接升级到正式版。

## 设备行为

- 登录在独立窗口打开 `https://tonkenbyg.com/sign-in`。页面没有工作台 JavaScript 桥。仅读取当前站点对刷新路径生效、带 HttpOnly 属性的 `new_api_refresh`，退出窗口会清理该登录环境。过旧的 WebView 缺少 Cookie 属性检查能力时，可更新 WebView 或使用访问令牌。
- 存储通过 [Android Keystore](https://developer.android.com/privacy-and-security/keystore) 生成设备专属 AES 密钥，每条记录使用独立随机 IV 与 GCM 认证。密钥不可随工作台备份转移。更换设备后需要重新登录和配对。
- 首次查找或连接电脑时，Android 17 会请求[局域网权限](https://developer.android.com/privacy-and-security/local-network-permission)。拒绝后仍可使用公网服务。扫描二维码需要相机权限，也可以选择相册图片。
- 自动发现使用 `_lingyuan._tcp.`。手动探测仅发送不含业务凭据的 `GET /v1/hello`。发现结果不能证明身份，请与电脑显示的指纹核对。配对后每个请求都会校验桌面端证书的 SHA-256 指纹，证书变化应重新配对。
- 公网请求使用系统 HTTPS 信任库。模型和站点请求均关闭自动跳转与自动重试。流式响应按需读取，停止时关闭底层连接。
- 保存文件通过系统文档选择器。分享只向用户选中的目标授予临时只读权限，接收分享时使用应用缓存，不申请整个文件系统的访问权。相册二维码识别在本机完成。
- 在系统文件管理器中点“打开方式”并选择灵元，可以打开 Office、PDF、CSV、日历、图片、灵元作品等文件。接收端只读取这次打开的 `content://` 文件。若来源未提供[显示名称](https://developer.android.com/reference/android/provider/OpenableColumns#DISPLAY_NAME)，会尝试单文件标题、文件链接末尾的名称和 MIME 类型。点文件名旁的铅笔可修正副本名称和扩展名，原件不变。
- 从其他应用[分享](https://developer.android.com/training/sharing/receive)时，文件和文字按批次排队。处理或关闭当前批次后即可查看下一批。文字可先编辑，再选择追加到当前草稿、另起对话、保存笔记或打开为文稿。接收不会自动发送给模型。
- 同一批重复的文件链接只读取一次，按来源顺序最多处理 48 份，共 64 MB。部分文件无法访问或超过上限时，会说明未读入的数量，保留已成功读取的文件。可先把云端文件下载到本机，再分批分享。待处理队列仅在当前账号和应用进程中保留，切换账号前请先处理。
- 长按启动图标可直接进入新对话、拍照问灵元、任务中心、随手扫描或设备接力。可见条目数由[系统桌面](https://developer.android.com/develop/ui/views/launch/shortcuts/creating-shortcuts)决定。快捷方式可打开页面或相机，接收、批准或停止任务仍需手动确认。Android 13 起会隐藏最近任务中的工作台缩略图，仍可主动截取普通工作页面。
- 主动拍照、扫描或扫码时才会用到相机。扫描底图和修订内容保存在当前空间的本机加密存储中。PDF 以图像方式导出，文字可另存、送到科研办公或带入对话。
- 图片识字使用随包发布的 [ML Kit 中文识别模型](https://developers.google.com/ml-kit/vision/text-recognition/v2/android)。它同时支持中文和拉丁文字，首次使用无需额外下载模型。处理时会按照片方向旋转，限制解码尺寸，结束后删除临时文件。根据 [ML Kit 数据处理说明](https://developers.google.com/ml-kit/terms)，图片和识别结果在设备上处理，SDK 仍可能连接 Google 获取更新，并发送性能和功能使用指标。
- 语音输入可选普通话或英语。点开始听写时才申请麦克风权限，离开听写窗口会停止录音。Android 12 及以上优先使用设备端识别。没有设备端模型时，可选择系统语音服务。[系统的离线偏好](https://developer.android.com/reference/android/speech/RecognizerIntent#EXTRA_PREFER_OFFLINE) 由识别服务自行处理，仍可能联网。灵元不保存录音，确认后仅将识别出的文字插入输入框。

## 在聊天框离线口述

在安卓本机对话里点「＋ → 离线口述」。允许麦克风后，点「开始口述」，说完点「结束并转写」。单次最长两分钟，用灵元内置的普通话模型在本机识别。口述页离开前台或锁屏时会停止并取消本次口述，原草稿保留。

转写完成后，文字会追加到刚才的输入框，不会自动发送、附上录音或新建文字稿。请核对标点、人名、时间和数字。转写前切换账号、对话或改动原草稿会取消这次追加。成功使用后，下次点麦克风直接使用相同方式。要改回系统听写，在「＋」选「系统语音输入」，系统服务可能联网。

## 前台录音和离线转写

从系统录音机或文件管理器可以选音频、SRT 和 VTT「分享 → 灵元」或选择「打开方式」。打开后请检查文件名，再选「录音整理」。系统会按来源应用提供的文件类型决定有哪些入口。若音轨被标记为普通视频，请在灵元中点「选择音频」。文件分享上限为每批 64 MB，较长的音轨可以从应用内直接选择。

学习卡片和文字稿的文件名要保留完整的 `.lycards.json` 或 `.lytranscript.json`。来自其他应用的 JSON 没有明确名称时，不会猜测它的用途。可在对应工具中直接选择，或先在系统中核对名称。

「录音整理」通过独立的本机录音界面生成 16 kHz 单声道 WAV。单次最长 45 分钟，需先告知参与者并取得同意。第一次授予麦克风权限后，仍需点开始。暂停、切出前台或锁屏会停止采集，回到界面需手动继续。完成后点「使用这段录音」或「使用已录部分」，及时另存 WAV。临时录音不用于断电恢复。

普通话识别使用随包的本机模型。导入已有音频或字幕不需要麦克风。输入框的系统听写使用另一条路径。转写、校对和交付方法见[录音整理](listen.md)和[字幕交付](captions.md)。

## 在其他应用中选中文字

在浏览器、邮件或编辑器里长按选中文字，点“交给灵元”。有些应用会把[选文操作](https://developer.android.com/reference/android/content/Intent#ACTION_PROCESS_TEXT)放在“更多”里。如果没有这个入口，可以使用系统“分享”并选择灵元。

“接收选中的文字”会显示可修改的副本。选“解释”“校对”或“整理待办”只会准备提问草稿，点发送后才会交给模型。也可以追加到当前输入框、保存为笔记、带入双语精读、记录为待办或打开为文稿。不想继续时关闭即可。连续选文和普通分享按到达顺序排队。

灵元只从这次操作的 [`EXTRA_PROCESS_TEXT`](https://developer.android.com/reference/android/content/Intent#EXTRA_PROCESS_TEXT) 取出纯文字，保留缩进和换行，不读取剪贴板或附带的文件。即使原文可以编辑，灵元也不会回写或替换原文。

## 把分享内容发到另一台设备

先在“设备接力”里配对。收到其他应用分享的文字、图片或文件后，点“发送到配对设备”。选中的文字可以先修改，多份文件可以逐项勾选。核对设备名和局域网或账号通道，点“确认发送”后才开始投递。对方在“设备接力”里接收，整个过程不会创建模型任务。

每份文件限 1 字节至 16 MB，文字最多 60000 字。文件按原样发送，请先检查其中的个人信息。随附文字需要单独勾选，会作为一条消息排队。空文件、过大的文件和未发送的内容留在当前收件页。中途可以停止后续投递，正在发送的一项可能已经发出。重试只处理尚未确认发出的项目，网络中断时请先在接收设备核对。

在支持[系统分享快捷目标](https://developer.android.com/develop/ui/compose/sharing/direct-share-targets)且有空余名额的 Android 10 及以上设备上，可以在“设备接力”的配对设备下开启“系统分享常用设备”。一次只能选择一台。系统面板可能显示“常用设备”，具体排序和展示由安卓决定。点它直接进入该设备的发送确认页。解除配对后旧入口不能投递，仍可返回选择其他去处。

## 主屏小组件

在“我的 → 使用偏好 → 灵元快捷办公”点“添加到主屏”。如果桌面弹出确认框，可选择添加或取消。应用只负责[发出添加请求](<https://developer.android.com/reference/android/appwidget/AppWidgetManager#requestPinAppWidget(android.content.ComponentName,%20android.os.Bundle,%20android.app.PendingIntent)>)，请返回主屏查看结果。桌面不支持直接添加时，长按主屏空白处，打开“小组件 → 灵元”，拖放“灵元快捷办公”。

“提问”打开新对话，“扫描”打开随手扫描，“笔记”进入空白笔记，“任务”打开任务中心。点入口不会自动提交提问、启动相机或批准任务。没有输入内容就离开笔记时，不会留下空白记录。

组件默认使用一行四格，支持[调整大小](https://developer.android.com/develop/ui/views/appwidgets/layouts)。较高的组件分两排显示，较矮时保留图标和读屏名称。如果宽高都不足以放下四个按钮，会保留提问和笔记，拉宽或拉高即可恢复全部入口。组件跟随系统浅色或深色外观，只显示固定操作，不展示账号、任务标题、消息或笔记，也没有定时刷新。

## 限时后台接力

先配对一台允许对话接力的设备，保持电脑端灵元运行。在手机前台进入“设备接力 → 限时后台接力”，选择 15、30、60 或 120 分钟，再点“开启”。灵元要求先允许通知，方便随时查看接力状态和停止按钮。若系统已允许通知却仍无法启动，请在灵元的通知设置中检查“灵元任务”和“限时后台接力”两个频道。

切换应用或锁屏后，手机会尝试收发本人已配对设备之间的加密文字消息与任务进度。新任务等你确认，文件和日程留到前台处理。通知显示截止时间，点通知可打开任务中心，展开后点“停止接力”即可结束。当系统允许单独划掉这条通知时，划掉也会结束接力。切换账号、解除配对、从最近任务中移除应用或工作台进程结束后，不会自动恢复。

这项功能使用 Android [跨设备消息前台服务](https://developer.android.com/develop/background-work/services/fgs/service-types#remote-messaging)，只在用户手动开启的时段内运行。应用声明 [前台服务权限](https://developer.android.com/develop/background-work/services/fgs/declare) `FOREGROUND_SERVICE` 和 `FOREGROUND_SERVICE_REMOTE_MESSAGING`。服务复用当前工作台的加密消息通道，退到后台时立即尝试收发，随后约每 12 秒触发一次。服务不额外保存账号、配对凭据或聊天记录。

Android 可能[暂停后台页面的网络回调](https://developer.chrome.com/docs/web-platform/page-lifecycle-api#frozen)。如果电脑或账号服务支持限时提醒，手机会在开启时为对应通道申请只读的短期票据。某个通道超过 24 秒没有确认收发时，原生服务会在系统允许的情况下核对该通道的最新收件序号。序号增加时只提示“配对设备有新消息，点此继续接收”。同一通道的提醒会合并，最多每分钟一次。点通知回到应用后，工作台才继续接收和处理消息。

序号检查不读取正文、不标记已读。局域网仍需校验已配对电脑的证书指纹，账号提醒只访问固定的灵元服务地址。手机仅在内存中保留本次提醒票据。停止接力会取消进行中的检查并清除票据。若电脑或账号服务明确撤销授权，手机会停止该通道的检查。所有参与接力的通道都支持原生提醒且授权均被撤销时，本次接力会自动结束。临时断网或部分通道不支持原生提醒时，其他通道仍可继续接力。

接力会使用电量和流量。通知中的时间表示本次会话的上限，不能保证对端在线或消息实时送达。灵元不申请电池优化豁免，也不持有唤醒锁。[系统休眠](https://developer.android.com/training/monitoring-device-state/doze-standby)、网络中断、厂商省电策略或 WebView 暂停都可能延迟收发。休眠中到期时，系统恢复调度后会先检查截止时间并结束过期会话。回到前台后可查看最新消息。
