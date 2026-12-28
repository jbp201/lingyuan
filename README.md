<p align="center"><img src="./public/lingyuan.svg" width="86" alt="灵元" /></p>

<h1 align="center">灵元 Lingyuan</h1>

<p align="center">在 Windows 和 Android 上继续同一件事。</p>

这里是灵元 3.0 的独立工程。目标是在手机上接收资料、提问与写作，在电脑上处理项目、审阅修改和导出成果。两个客户端分别运行自己的智能体。设备在同一局域网时，可以按需连接。

当前为开发中的主分支。可安装版本将在[发布页](https://github.com/jbp201/lingyuan/releases)提供，正式构建与源代码以对应版本标签为准。

## 设计与实现

- `src/engine` 实现模型协议、灵元账号、工具调用和任务记录。
- `src/platform` 定义原生网络、文件、登录、密钥管理和局域网操作。
- `src/studio` 负责研究资料、文稿、表格和演示文稿。
- `electron` 与 `android` 分别负责桌面和手机上的系统集成。

[设计参考](docs/research.md) · [项目许可](LICENSE)

贡献代码时请用虚构数据。不要提交访问令牌、签名文件、个人文稿或本机配置。
