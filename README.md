<p align="center"><img src="./icon.svg" width="76" height="76" alt="XiaozhiDive"></p>

<p align="center">
  <b>简体中文</b> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a>
</p>

<h1 align="center">XiaozhiDive · 小智实时语音助手</h1>

<p align="center">
  和小智通话时，随时给 <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> 补充要求、查询进度，或者把下一件事排到后面。
</p>

<p align="center">
  <code>@geek-old-bai/dsh-xiaozhi-dive</code> · <code>0.1.9</code> · TypeScript · <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#install">安装插件</a>　·　<a href="#usage">开始使用</a>　·　<a href="#settings">管理入口</a>　·　<a href="#privacy">数据与隐私</a>　·　<a href="#development">开发联调</a>
</p>

XiaozhiDive 是由 geek-old-bai 独立开发的第三方插件，兼容小智 AI 通信协议。项目与小智 AI 官方及 OpenAI 均无隶属关系，也未获得双方背书。

![把苹果改成浅绿色会插入当前任务。画完再导出会排到下一轮。问进度会读取最近可用的摘要。](docs/assets/xiaozhi-dive-overview.svg)

> **从哪里开始？** 已经打开目标会话时，点输入框旁的「小智通话」。想指定其他会话时，打开侧栏「小智客户端 → DSH 助手」，在「工作会话」中选择目标。用语音控制时再打开「关联 DSH」。两个入口一次用一个。

XiaozhiDive 使用 [小智客户端](https://github.com/geek-old-bai/dsh-xiaozhi-client) 提供的设备激活、OTA、通话、唤醒和语音前端，在同一侧栏增加任务控制。界面跟随 DSH 主题。单独安装基础客户端也可以使用小智对话。

XiaozhiDive 负责连接当前会话、区分插话与新任务、核对回执，以及按 DSH 授权复核应用窗口。具体业务的数据、技能和工具由相应应用自行提供。XiaozhiDive 可以把“在画图里画一个苹果”交给 DSH，实际由 DSH 操作获准的应用。

<a id="usage"></a>

## 第一次给 DSH 发任务

1. 先试文字。打开「DSH 助手」，选择工作区内的主会话，输入“画一个红苹果，保存为 SVG”，点右下角的蓝色上箭头「发给 DSH」或按 Ctrl / Cmd + Enter。文字直接进入 DSH，提交确认后清空输入框。
2. 再试语音。到「小智设备 → 设备激活」完成绑定，回到「DSH 助手」，打开「关联 DSH」并点「小智通话」。如果显示待唤醒，先单独说“你好小智”，等到提示再说要求。
3. 任务执行时可以说“把苹果改成绿色”。要等它画完再做下一步，可以说“做完再导出”。点击「原会话 ↗」查看详细结果或处理授权。切换目标会清除这边的草稿和关联。

**怎样确认任务真的发出去了？** 以 DSH 的接收回执和原会话为准。小智的口头回复或字幕中的工具标签不能单独证明 DSH 已接收任务。

选中已有会话后，「DSH 最新进展」会显示本轮状态和可用的脱敏摘要。查看已有回执不会触发播报。用左右方向键切换顶部两个标签会保留草稿和关联。切换工作会话会清空两者。

## 运行时怎样插话

| 你说的话 | XiaozhiDive 的处理 |
| --- | --- |
| “帮我画一只……”接着说“小熊” | 只保留未完成的短句，等待下一次开口约 1.1 秒。两段能组成明确指令才提交一次。超时后请说完整要求 |
| “进度如何” | 只读查询。没有可核实的摘要时，只说明状态 |
| “改成蓝色” | 正在画图且对象明确时，插入当前任务 |
| “做完再导出”或“另外画一只小熊” | 交给 DSH 排到后面，当前工作继续 |
| “停一下”或“打断” | 停止播报，继续听你说 |
| “取消任务？”或“那就取消吧” | 先澄清。要停止运行中的工作，明确说“取消任务”或点击「停任务」 |

换会话、解除关联或出现新的授权请求后，之前的半句话不会拼进新指令。需要应用授权时，请在 DSH 原会话处理。小智不会代你点允许。

任务结束后仍可在同一会话提出修改。应用授权、提问和工具确认保留在 DSH 原会话内。需要停止工作时用「停任务」，只想停播时用「打断」。手动挂断通话后，已提交的 DSH 任务可以继续执行。

<a id="settings"></a>

## 控制小智入口

在 **DSH 设置 → XiaozhiDive** 中可以独立调整以下四项。首次安装默认全部开启。同一配置下共享本地存储的窗口会同步设置。

| 开关 | 关闭后的效果 |
| --- | --- |
| 显示小智客户端侧栏 | 隐藏侧栏图标。已打开的面板、草稿和语音关联继续保留，也可以从「设置 → 小智客户端」打开面板 |
| 显示输入框小智通话按钮 | 隐藏空闲时的通话入口。已开始的通话保留挂断控件，结束后自动隐藏 |
| 显示悬浮机器人 | 隐藏机器人。离开侧栏时，正在进行的客户端通话仍保留精简控制按钮 |
| 使用客户端任务回执 | 停止自动播报并清除待播内容，仍可主动询问已关联会话的进度。重新开启后，下一次通话按原配置接收回执 |

关闭入口不会停用小智服务。XiaozhiDive 不改写客户端原有的机器人和回执偏好。停用 XiaozhiDive 后，如果基础客户端仍启用，其入口恢复原状。侧栏通话可以继续，XiaozhiDive 的会话关联会立即解除。

<a id="install"></a>

## 安装插件

**0.1.9 通过 GitHub 提供源码，尚未发布到 npm。**

已有构建好的项目目录时，直接在 DSH 的「插件 → 添加插件 → 安装第三方插件」中填入项目根目录的绝对路径。使用源码包时先解压并完成下面的构建。请保留安装目录。

| 使用方式 | 小智客户端来源 | 在 DSH 中选择 |
| --- | --- | --- |
| 发行构建 | [GitHub 0.6.9 · 固定提交 11be46e](https://github.com/geek-old-bai/dsh-xiaozhi-client/commit/11be46ee8f9f28c54c6dd0ed193672c25fc95e8c) | 本项目根目录 |
| 开发联调 | 同级目录 `../dsh-xiaozhi-client` 下的 0.6.9 | `.local/development` |

清单依次加载客户端和 XiaozhiDive。若现有配置已单独加载小智客户端或其他集成版本，请使用独立测试配置，避免重复注册同一服务。

### 从源码构建发行版

从 GitHub 获取源码时，在准备存放项目的目录执行以下命令。已有源码可直接进入项目根目录，跳过这一步。

```sh
git clone https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
cd dsh-xiaozhi-dive
```

准备 Node.js 24、Git、npm 和 pnpm，以下命令在 XiaozhiDive 项目根目录执行。此版本使用 pnpm 12.4.1 验证。

```powershell
npm ci --prefix tools --ignore-scripts
pnpm install --frozen-lockfile
npm run build
npm run test:release
(Resolve-Path .).Path
```

根目录安装时要允许固定客户端的 prepare 构建。项目的 pnpm-workspace.yaml 仅允许指定来源。Git 仓库不含 dist，首次构建还会检出相同的提交到 .cache 并校验客户端接口与产物。此目录为源码工程，直接把未构建的目录交给 DSH 会缺少入口。

如果 macOS 在添加插件时报告 `ERR_PNPM_UNEXPECTED_STORE`，请检查报错路径。只有 `~/.dsh/profiles/desktop/node_modules` 从 `v10` 切换到 `v11` 的情形适用以下步骤。保存工作，按 ⌘Q 退出 DSH，备份桌面插件目录，再用 DSH 桌面版自带的命令重建依赖。完成后重试安装，无需调整全局 pnpm 设置。

```bash
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop install --frozen-lockfile --ignore-scripts
```

## 电脑操作与耗时

「帮我打开小红书」「打开小红书搜索小熊」「打开画图」等明确口令可跳过单独的意图分类请求，把原话交给 DSH。已有任务时，独立操作会排队。例如画小熊时说“打开画图”会等当前任务结束，说“改成蓝色”则会插入当前任务。DSH 仍负责规划、工具执行和应用授权。

在同一通话里，收到浏览器任务的 CUA 回执后，90 秒内可接着说“向下滚动”。窗口、会话或任务变化后请重新指定目标。Windows 上，若 DSH 提供 `cua_run_code` 且观察到唯一浏览器文档，模型可调用单次滚动工具，通过系统辅助功能滚动并核对位移。未确认位移时不会自动重试。“返回上一页”仍由 DSH 单独判断。

在 XiaozhiDive 设置中展开「桌面任务耗时」查看各阶段的中位数和 P95。最近 50 条样本只在本机保存耗时与结果标记，可单独清除。运行时间包含等用户确认的时间，不含排队。工具返回时间只表示收到工具回执，页面是否达到要求仍需核实。

<a id="privacy"></a>

## 数据与隐私

- 通话音频发往选定的小智服务。关联后，新的语音转写和脱敏上下文摘要可能发往所选 DSH 会话的模型，包括云端模型。提交的消息由 DSH 保存。旧字幕不会重新触发指令。
- 客户端只读工具 `dsh_task_report` 可查询其他工作区及后台会话。官方通话默认使用本机朗读回执。自建服务可能在历史记录中保存用于播报的摘要。可在「小智设备 → 任务回执」调整。
- 开启回执重连后，空闲超时或意外掉线时，新回执可能触发重连并重新打开麦克风。手动断开会结束等待。
- 检查指定应用时，DSH 通过原生授权获取操作前后的画面。截图可进入 DSH 附件和所选视觉模型的上下文。XiaozhiDive 给小智的复核回执只包含文字结论。窗口变化、超时或截图无法证明结果时，请回原会话核对。

<a id="development"></a>

## 开发联调

将两个源码项目放在同一父目录。先按客户端 README 构建同级 `dsh-xiaozhi-client`，确保其 `dist` 产物与源码一致。然后回到 XiaozhiDive 根目录运行以下命令。

```powershell
npm ci --prefix tools --ignore-scripts
npm run dev
npm test
(Resolve-Path .local/development).Path
```

将最后一行打印的目录装入开发用 DSH。这里会创建直接指向同级客户端的目录链接，无需在 XiaozhiDive 根目录安装 Git 依赖。修改客户端后先重建客户端，再运行 `npm run dev`。此命令单次构建，不监听文件变化，也不会改写发行版的清单或产物。

## 验证和适用范围

两套构建都检查客户端来源、许可和程序入口。自动测试覆盖语音授权、分句、任务分流、停止、迟到回执、窗口复核和本地化。使用模拟设备和会话，未验证所有真实服务端及操作系统组合。

主要界面跟随 DSH，词表含简体中文、英语、日语、西班牙语、法语、德语、俄语、葡萄牙语和韩语。内置语音口令以中文为主。用户输入、任务内容保留原文，部分底层诊断仍可能显示中文。

## 许可与来源

自有代码由 geek-old-bai 以 [MIT](LICENSE) 许可提供。分发时请保留许可证和[第三方声明](THIRD_PARTY_NOTICES.md)。客户端依赖及另行下载的模型保留各自的许可。

[更新记录](CHANGELOG.md) · [小智客户端](https://github.com/geek-old-bai/dsh-xiaozhi-client)

[GitHub 仓库](https://github.com/geek-old-bai/dsh-xiaozhi-dive)
