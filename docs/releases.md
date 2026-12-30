# 打包与核对发布文件

## 下载后确认文件

一般用户可以在[灵元下载页](https://tonkenbyg.com/lingyuan/#download)选择已下载的 APK、EXE 或 ZIP，或从工作台的「获取灵元」进入校验。文件留在本机，不会提交到模型或服务器。

如果为实验室或办公室统一分发安装包，可用下方命令离线核对整套文件。使用可信来源的灵元源码和 Node.js 24 即可，校验工具无需安装 npm 依赖。

1. 从同一个 GitHub 版本下载六个文件，保持原名并放在同一文件夹。四个交付文件是 Android APK、Windows EXE、Windows ZIP 和离线 HTML 指南。另外两个是 `release.json` 和 `SHA256SUMS.txt`。
2. 在源码根目录运行下面的命令。最后一个参数为预期版本，用于防止拿错批次。

```powershell
node scripts/check-release.mjs "D:\Downloads\Lingyuan" 3.3.0
```

工具先用源码随附的公钥核对发布清单签名，再核对版本、四个文件的名称、长度、SHA-256 和摘要列表。签名或摘要不符时应停止安装，重新从可信渠道下载。只从同一来源取得文件和一份未签名的摘要列表，无法独立确认发布者。

Android APK 使用应用发行密钥签名。Windows 安装程序和可执行文件尚未做 Authenticode 签名，Windows 可能提示发布者未知。发布清单签名与操作系统检查的可执行文件签名是两项不同的验证。

## 从源码生成客户端

选定版本标签，在 Windows x64 上使用 Node.js 24 和 npm。首次构建需要联网下载依赖、运行环境、普通话转写模型和数据分析资源。

语音构建使用 [Vosk 的小型中文模型](https://alphacephei.com/vosk/models)。可预先下载 `vosk-model-small-cn-0.22.zip` 并通过 `LINGYUAN_SPEECH_MODEL` 指定本机 ZIP 的路径。默认缓存目录为 `.cache/speech`。打包前检查模型、运行时和加载器的 SHA-256。成品里的 `speech/NOTICE.txt` 与 `licenses/components.txt` 记录依赖和源码地址。安装完成后，转写不需要再下载文件。

```powershell
npm ci
npm run types
npm run build:manual
npm run build:win
```

默认产物在 `release/3.3.0/`。安装版为 EXE，免安装版 ZIP 内有整个运行目录和中文使用指南。解压全部文件后启动 `Lingyuan.exe`，请勿只复制主程序。若已经生成了 `win-unpacked`，单独运行 `npm run build:portable` 可以重新打包 ZIP 和离线指南。

Android 签名、SDK 和构建见 [Android 文档](android.md)。发布新版时，两端使用相同的 `LINGYUAN_VERSION`，Android 使用新的 `LINGYUAN_VERSION_CODE`。保留原应用 ID 和发行密钥，方可覆盖更新。个人开发时可以在本机生成调试包。

安卓发行脚本在签名校验之后使用同一套 Android SDK Build Tools 的 `dexdump.exe` 检查 APK。识字组件通过反射实例化注册类，仅检查类名和插件方法不足以确认可用。打包后还要使用正式 APK 实测离线文字识别和照片转工作簿。修改依赖时请同步核对合并清单和[精确保留规则](https://developer.android.com/topic/performance/app-optimization/keep-rules-overview)。

默认版本名与 Android 的版本号从根目录的 `package.json` 读取。发布时请同步锁文件最上方的主包版本。使用环境变量覆盖版本构建时，应用、Android 和站点手册应指向同一个发行版本。请在打包前重新生成站点手册，离线版会随 Windows 免安装包自动生成。

### Windows 的 Git 运行时

Windows x64 包内含上游 [Git for Windows MinGit 2.56.1.2](https://github.com/git-for-windows/git/releases/tag/v2.56.1.windows.2)。工作台优先使用系统已有的 Git。没有安装时会查找 `resources/git/cmd/git.exe`，无需写入系统 PATH。这个独立运行时不在 Android 客户端中提供。

构建脚本按完整 SHA-256 核对上游归档。在离线构建环境中，把 `LINGYUAN_MINGIT_ARCHIVE` 指向原始的 `MinGit-2.56.1.2-64-bit.zip`。签出源码后若没有本机缓存，打包 Windows 版本时会直接获取对应上游文件。免安装包会继续核对每个运行时文件，额外或有变化的 Git 文件不会被打入。

- 上游归档 SHA-256 为 `e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28`。
- Git 许可在安装目录 `resources/git/LICENSE.txt`。包清单在 `resources/git/etc/package-versions.txt`，各组件的许可文件及原说明一并保留。
- 分发前，应保留同版本[源码归档与构建配方](https://tonkenbyg.com/lingyuan/sources/mingit/2.56.1.2/)，核对 `SOURCES.txt`、归档清单、包名、版本和摘要。切换依赖版本时需一并更新。构建某些组件仍可能需要使用其上游工具链取得额外依赖。

## 发布端准备清单

将验签通过的正式 APK 命名为 `Lingyuan-3.3.0-Android.apk`，与另外三个交付文件放在同一版本目录。清单脚本使用仓库外的发行私钥，公钥需与 `src/catalog/signers.json` 匹配。已有版本的清单和安装包应按原版本号保留，以便核对旧文件。

```powershell
$env:LINGYUAN_MARKET_SIGNING_KEY = 'D:\Signing\catalog.pem'
$env:LINGYUAN_MIRRORED = 'apk,exe,zip,guide'
node scripts/release-index.mjs 3.3.0 33002 2026-12-29 '灵元工作台正式版'
npm run release:check -- release/3.3.0 3.3.0
```

只有准备好站点镜像的类型才应出现在 `LINGYUAN_MIRRORED` 中。其他类型从 GitHub 版本页获取。将六个文件上传到同一版本，并将站点要提供的交付文件放入 `downloads/`。核对公开下载后，最后更新站点的 `release.json`。这样用户收到更新提示时，安装包已经可以下载。

发行私钥、安卓签名配置、支付或站点凭据都不进入仓库。请将签名材料离线备份，单独部署时使用自己的公钥、渠道地址和应用标识。
