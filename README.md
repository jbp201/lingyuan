<p align="center">
  <img src="./public/lingyuan.svg" width="88" alt="灵元" />
</p>
<h1 align="center">灵元 Lingyuan</h1>
<p align="center">电脑上发起任务，手机上跟进。两台设备都可以单独使用。</p>

<p align="center">
  <a href="https://tonkenbyg.com/lingyuan/#download">下载灵元</a>　·　
  <a href="https://github.com/jbp201/lingyuan/releases">GitHub 版本</a>　·　
  <a href="https://tonkenbyg.com/lingyuan/guide.html">使用指南</a>　·　
  <a href="https://tonkenbyg.com/lingyuan/samples.html">练习材料</a>　·　
  <a href="https://tonkenbyg.com/lingyuan/privacy.html">数据与隐私</a>
</p>

![灵元桌面工作台](./site/media/home.webp)

灵元是一款面向 Windows 和 Android 的个人智能工作台。两个客户端共用智能体、对话和作品编辑能力，模型可连接灵元站点、个人 DeepSeek 或兼容服务。内置智能体无需单独的 AI 桌面端或命令行工具。

**第一次体验**　安装后打开「科研办公」并选一个模板，或在「Python 实验室」运行内置的观测数据示例。两者都可以离线使用。选择「登录」后可在「模型与分组」里选择令牌和模型并启用方案，在线调用由对应服务计费。

## 一份工作，两种入口

| 场景 | 在灵元里完成 |
| --- | --- |
| 日常对话 | 保留草稿与附件，在长对话中定位原句，联网查证后保存来源，比较多个模型或让不同角色协作。 |
| 智能体任务 | 选择对话、规划或执行。运行命令和写入项目之前可以查看差异、确认或拒绝。 |
| 科研论文 | 逐篇筛选研究，摘录原句与页码，核对引用，导出综述矩阵。支持导师批注、版本对照、可编辑公式与 LaTeX 源项目。 |
| 办公与教学 | 导出可编辑的 Word、Excel、PPT 和可检索的中文 PDF。支持名单套打、批量归档、工作表转演示和答辩计时。 |
| 编程与数据 | 编辑真实项目或本机沙盒，查看网页预览，运行 JavaScript，使用随包的 Python、NumPy、pandas 分析数据。 |
| 三维与创作 | 编辑曲线与车削轮廓、排布部件、检查网格，导出模型、配色包、多视图或细节分级资源。 |
| 日程和扫描 | 从回复创建待办，跟踪里程碑，处理日历文件。照片与 PDF 可选页、遮挡、手写标注和本机识字。 |
| 灵元账号 | 切换分组、模型和令牌，按上下文与调用次数比价，核对流水、账单与预算提醒。 |
| 技能与工作流 | 32 个内置技能、64 个可安装扩展和 10 个专题包。可导入 `SKILL.md`、创建个人副本和组合多步任务。 |

## 设备接力

<table>
<tr>
<td width="33%"><img src="./site/media/phone.webp" alt="灵元安卓工作台"></td>
<td width="33%"><img src="./site/media/mobileTask.webp" alt="手机上审核模拟的桌面任务"></td>
<td width="33%"><img src="./site/media/mobileCreative.webp" alt="在手机中调整三维模型"></td>
</tr>
</table>

**局域网**　电脑打开「设备接力」，点击「开始配对」。手机端扫码，或手动填写地址、核对指纹并输入临时配对码。两端数字一致后在电脑确认。可在没有灵元账号时使用。

**不同网络**　在两台设备登录同一个灵元账号，分别开启账号连接。主动邀请并核验设备后，客户端将消息加密并通过独立设备服务转发。可在手机回复桌面任务，也可在电脑继续手机对话。

**任务和成果**　选择目标设备与技能，在任务中心查看回执、补充要求、取回未执行的排队消息或停止任务。收到作品卡片后可以申请可编辑副本，发送方逐次确认。单条待办也能邀请另一台设备联动，遇到冲突时手动选取保留的版本。

**权限**　默认接收新任务时需要确认。自动执行请求和代为审批可以逐设备设置。对话接力不自动携带原始附件，发送文件时请自行核对。原设备需保持运行，离线、睡眠或系统挂起会影响任务处理。

## 可以带走的成果

![从模板准备论文、表格与演示](./site/media/office.webp)

[科研与办公](docs/studio.md) · [知识库与综述](docs/knowledge.md) · [可复现分析](docs/python.md) · [导出 PDF](docs/pdf-export.md) · [扫描与遮挡](docs/scan.md)

[日程联动](docs/planner.md) · [文件整理](docs/organize.md) · [加密备份](docs/backup.md) · [三维创作](docs/creative.md) · [技能市场](https://tonkenbyg.com/lingyuan/#skills) · [产品调研](docs/research.md) · [视觉素材](docs/art.md)

常规导入以可编辑内容为主，复杂格式、原始公式、宏和动画可能变化。请保留原件，正式交稿前复核文献、模型输出和图片识别结果。已有软件项目的编译或版本控制仍需该项目的工具链。

## 开发

开发使用 Node.js 24 和 npm。首次构建需联网拉取锁定依赖和离线 Python 所需的已校验资源，应用安装完成后无需在线安装 Python 包。

```sh
npm ci
npm run types
npm run build
npm start
```

- Windows 打包使用 `npm run build:win`。安装版及免安装版尚未做 Windows 代码签名。请核对发布页的 SHA-256。
- Android 构建和签名见 [Android 文档](docs/android.md)。签名配置、访问令牌和发布密钥需保存在仓库外。
- 部署跨网接力见 [设备服务说明](services/link/README.md)。服务通过 New API 身份接口验证账号，不需要数据库口令或管理员令牌。
- 最新开发代码可能含已发布版本之后的更改。重建已发布版本时请使用对应 Git 标签。

灵元的应用代码采用 [MIT 许可证](LICENSE)，依赖遵循其各自的许可。界面示例使用演示资料。报告问题时请在[反馈页](https://github.com/jbp201/lingyuan/issues)提供系统、版本和已脱敏的操作步骤。
