<p align="center"><img src="./icon.svg" width="76" height="76" alt="XiaozhiDive"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a>
</p>

<h1 align="center">XiaozhiDive · Real-time voice assistant for DSH</h1>

<p align="center">
  Use a Xiaozhi call to change a running task, check progress or queue the next step in <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>.
</p>

<p align="center">
  <code>@geek-old-bai/dsh-xiaozhi-dive</code> · <code>0.1.14</code> · TypeScript · <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#install">Install</a> · <a href="#usage">First task</a> · <a href="#settings">Settings</a> · <a href="#privacy">Privacy</a> · <a href="#development">Development</a>
</p>

XiaozhiDive is an independent DSH plugin by [geek-old-bai](https://github.com/geek-old-bai). It includes a Xiaozhi client and **DSH Assistant** so you can adjust tasks during a call.

> **Where do I start?** Open a DSH conversation and select **Call Xiaozhi** on the robot at the top. The **Xiaozhi robot** switch just above your account controls visibility only. The robot is visible by default. To target a specific conversation, open **XiaozhiDive → DSH Assistant** in the sidebar. Use one call at a time.

The built-in [Xiaozhi client](https://github.com/geek-old-bai/dsh-xiaozhi-client) handles device pairing, OTA, wake words and audio. XiaozhiDive follows the DSH theme and shows which requests the selected conversation accepted.

<a id="install"></a>

## Install

**XiaozhiDive 0.1.14 works on its own.** Install it from Git or build from source. The plugin has no npm release.

### Build the local copy

With Node.js 24, Git and pnpm installed, run these commands from the XiaozhiDive source root.

```sh
pnpm install --frozen-lockfile
pnpm run test:release
```

`pnpm install` runs `prepare` automatically. Run `pnpm run build` to rebuild manually. Keep the project directory in place while using this local installation.

### DSH Desktop

Open **Plugins → Add plugin → Install third-party plugin**. Paste the Dive Git URL below or enter the absolute path to the built project root.

```text
https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
```

If DSH asks for build permission, approve only Git plugins you trust. Keep `blockExoticSubdeps` enabled.

### DSH Web CLI

Choose one command. Run the first from the parent directory of the built project, or use the second to install from Git.

```sh
dsh plugin --profile web add ./dsh-xiaozhi-dive
```

**Install from Git**

```sh
dsh plugin --profile web add "git+https://github.com/geek-old-bai/dsh-xiaozhi-dive.git"
```

### Optional standalone client

If you already use Xiaozhi client 0.6.11, leave it enabled in the same DSH profile. Dive uses its sidebar and MCP registry. To test this setup, you can install the pinned client separately.

```text
https://github.com/geek-old-bai/dsh-xiaozhi-client.git#e1a59c26621db3abfaeff708fa2bd782cce442ee
```

Disabling or removing the standalone client restores the built-in service. Switching between clients ends the current call. Reconnect after the switch.

<a id="usage"></a>

## First task

### Follow the current conversation with the desktop robot

1. The first time you select **Call Xiaozhi**, the guide explains device pairing, microphone access and computer control. If needed, choose **Device** to activate first. Select **Connect now** and allow microphone access when prompted. DSH asks for app permissions as needed for each task.
2. Select **Wake up** or say “你好小智” when prompted. Select **Interrupt** to speak over a reply. If you switch from chat A to B during the call, new instructions go to B and work already submitted in A continues.
3. Select **×** to hide the robot and keep talking. Use the red **Hang up** button to turn off the mic. When the robot is hidden, you can still hang up just above your account.

**Desktop window.** The draggable robot stays on top when you switch apps. Windows uses the built-in Windows PowerShell and WPF. On Mac, it requires the Xcode Command Line Tools with Swift. If the native window is unavailable, the robot appears at the top of the DSH window.

**Background calls** are on by default with the built-in Xiaozhi client 0.6.11. The mic stays active during a call when you switch apps or macOS Spaces, or minimize DSH. If a standalone client is enabled, Dive uses it first. Update both plugins together. Standalone clients 0.6.8 and 0.6.9 support foreground Dive calls only. On Windows or Mac desktop, open **Voice settings → Mic & echo → Microphone processing** in the Xiaozhi client. Enable **Keep calls active when switching or minimizing windows** and save. Changes apply the next time the mic starts. Locking the screen, putting the computer to sleep or hanging up turns off the mic. Input pauses if the client cannot verify desktop status.

On macOS, a misread desktop status could leave the mic paused. Audio input now resumes automatically once the desktop check succeeds.

### Pick a conversation in the sidebar

In **DSH Assistant**, the voice link follows the conversation you select there. Changing this selection clears the sidebar draft and voice link.

1. For voice, pair the device under **Xiaozhi → Device → Activation** if needed. To try text first, go directly to **DSH Assistant**.
2. Select an existing top-level conversation. Type “Draw a red apple” and click the blue up arrow (**Send to DSH**) or press Ctrl/Cmd + Enter. During a task, send a correction immediately or choose **Queue next** to wait for the next turn.
3. Enable **Link DSH**, then **Call Xiaozhi**. When wake mode is active, say “你好小智” and wait for the cue. Use **Original chat ↗** for history and permission requests.

The interface follows DSH’s language. The examples below use the Chinese voice commands recognized by the built-in rules. Some diagnostics are also in Chinese.

| Say | What happens |
| --- | --- |
| 进度如何 | Check progress and read the latest available summary. |
| 发给 DSH，把苹果改成绿色 | Ask DSH to change the apple to green. |
| 做完再导出 | Queue the export after the current step. |
| 停一下 | Interrupt speech and keep listening. |
| 取消任务 | Request cancellation of the DSH task. |

**Interrupt** stops playback. **Stop task** requests cancellation. Check the DSH acknowledgment before assuming the task was submitted. An expandable tool label in the transcript only identifies a tool.

<a id="settings"></a>

## Settings

**Built-in service.** The default sidebar entry is **XiaozhiDive**. Open **DSH Settings → XiaozhiDive → Xiaozhi client service** to configure the client. The built-in service has no separate settings entry.

**Standalone client.** Its sidebar entry is visible by default. Open **Xiaozhi client → DSH Assistant**. The sidebar switch below appears only when Dive uses the standalone client.

Under **DSH Settings → XiaozhiDive**, the robot is visible by default and the message box shortcut starts hidden. After upgrading, turn it back on manually with **Show the Xiaozhi call button in the message box**. Windows sharing the same local storage stay in sync.

| Switch | When off |
| --- | --- |
| Show Xiaozhi in the sidebar | Hides the icon and keeps the open panel, draft and call. Reopen it from **Settings → Xiaozhi client**. |
| Show the Xiaozhi call button in the message box | Hides the shortcut and keeps the current desktop call connected. |
| Show the floating robot | Mirrors the switch above your account. The call continues and you can still hang up there. |
| Use client task reports | Stops automatic readouts and clears queued announcements. You can still ask about the linked task. Re-enable for your next call. |
| Prefer quick desktop actions | The DSH model plans desktop actions as usual. App permissions stay the same. |

XiaozhiDive preserves the client’s own preferences. Disabling XiaozhiDive releases its conversation link and restores the client interface if the client stays active.

### Window recognition

This setting applies only to read-only checks of a window you name. Drawing, editing, web tasks and checks against an original image are unaffected.

1. **Check controls first.** Try “看看 Chrome 窗口里有没有下一页按钮” to check for a Next Page button in Chrome. Dive can also check for a Save button or a search box. **Controls only, no screenshots** is the default. Existing selections are preserved.
2. **Use a preferred model when needed.** Click **Load vision models** and choose a model configured in DSH. For local recognition, verify that its service runs on this computer. The list cannot tell you where it runs. Dive requests a screenshot only if controls are inconclusive or the question requires an image.
3. **Optionally request a second check.** Under **When the preferred model is unsure**, choose **Ask the current DSH vision model to review**. Only an explicit “uncertain” answer triggers one separate request with the same screenshot and question. The current DSH vision model may run in the cloud. The screenshot stays out of the chat.

The setting defaults to **Use only the preferred model** and resets to that option when you change models. Dive skips it after a permission denial, timeout or invalid response, and when both models are the same.

You can also choose **Use the current model on demand** on its own or **Show the screenshot in the current DSH chat** to attach the image to the conversation.

**Locate controls by name.** Use Chinese voice commands to locate up to 3 controls at once. The default mode takes no screenshots.

- “定位记事本窗口里的查找按钮” asks where the Find button is in Notepad.
- “持续观察 Chrome 窗口里的下一页按钮是否出现” asks Dive to watch for the Next Page button in Chrome. Only an explicit request to watch triggers repeated checks, up to 3 times at 500 ms intervals. Dive stops if it cannot confirm the same window. Append “，最多 5 秒” to set a time limit of 1 to 10 whole seconds, including permission prompts. Checks stop when the target appears.

With **Controls, then local OCR if needed**, Dive captures the window authorized in DSH only if it cannot find a control or determine its position. It uses the built-in text recognition in Windows or macOS. Only this mode allows screenshots during repeated checks. Dive never sends the image to a model automatically. It caches the image reference and locations for up to 8 seconds within the task. DSH may retain screenshot attachments.

## Desktop tasks and timings

**Prefer quick desktop actions** is on by default. XiaozhiDive can plan how to open Calculator and a few other system apps locally. The DSH model plans complex web tasks. DSH manages app permissions and tool execution in both modes.

**Quick actions by voice in Chinese**

- “在记事本窗口点击查找按钮” clicks Find in Notepad.
- “在 Chrome 窗口向下滚动两次，然后点击下一页按钮” scrolls down twice in Chrome, then clicks Next Page. Supported Windows and macOS browsers allow up to 3 scrolls followed by 1 click. On Mac, each step scrolls 4 lines. Dive proceeds only if at least two visible elements in the same window move by the same amount in the expected direction.
- “打开百度” opens Baidu. “打开小红书搜索小熊” searches Xiaohongshu for bears. Quick mode supports home pages and simple searches on Baidu, Xiaohongshu and Bilibili. Dive needs a single matching Chrome or Edge window already open. It enters a preset site URL only after verifying that the new tab’s address bar is empty, focused and writable. It checks the destination and never retries automatically if the outcome is unclear.

Quick clicks require a unique, enabled control on the allowlist. Dive never clicks OCR coordinates. The receipt distinguishes sending an action from observing a change on screen.

Clear commands such as “Open Paint” skip a separate intent model request. Independent actions queue behind running work. Within 90 seconds of a browser tool receipt, try “Scroll down” in the same call. After a search, if the latest page result is still valid, say “打开第一个” (open the first result) or “点下一页” (click Next Page). Specify the target again if the window, conversation or task changes. On Windows, the DSH model can also request a single verified scroll in a uniquely identified browser document.

Expand **Desktop task timings** in XiaozhiDive settings to see medians and P95. CUA tool time counts overlapping calls only once. Model streaming time adds up the intervals from the first to the last chunk of each response, excluding the wait for the first chunk. Run time includes waiting for your response and excludes queue time. Only durations and outcome flags for the last 50 samples are stored locally. You can clear them here.

While a task runs, ask “画的是什么动物” (which animal is being drawn) or “上一轮的结果是什么” (what was the previous result). Dive reads a verified summary of the current progress or the immediately preceding turn in this session without queuing work or capturing the screen.

If SenseVoice is ready in Auto or SenseVoice mode, Dive can check a truncated drawing caption locally while waiting for Xiaozhi’s transcript to settle. It never acts on that preliminary check alone.

<a id="privacy"></a>

## Privacy

- Calls send audio to the selected Xiaozhi service. When linked, new transcripts and filtered context summaries may reach the DSH conversation’s model, including a cloud model. DSH stores submitted messages.
- The client’s read-only `dsh_task_report` tool can include background conversations. Official calls default to local readouts. A self-hosted server may store summaries sent for playback.
- A separate vision request sends the window screenshot and current question to the selected provider, which may be a cloud service. It omits chat history and accepts only predefined conclusions. Xiaozhi receives a text conclusion.
- DSH manages app access and may retain screenshot attachments and tool records. A text-only main model can prevent capture even when you select a separate vision model. If the window changes or the image cannot confirm an edit, verify the result in DSH.
- If the client’s reconnect-on-report option is active, an incoming report can reopen the microphone after an idle timeout or a dropped call. Hang up manually to stay disconnected.

<a id="development"></a>

## Development

Place the [Xiaozhi client 0.6.11 source](https://github.com/geek-old-bai/dsh-xiaozhi-client) in the sibling folder `../dsh-xiaozhi-client`. Run these commands from the XiaozhiDive root.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run dev
pnpm test
```

Install `.local/development` by absolute path in a separate test profile. This build embeds the sibling source and registers only Dive. Run `pnpm run dev` again after editing the client. To test client sharing, also enable the standalone client in the test profile. The automated tests simulate calls, sessions and screenshots.

[Extension guide in Chinese](docs/developers.md) · [TypeScript API](types/api.d.ts)

## License

The MIT license covers XiaozhiDive’s original code. Third-party materials, libraries and models retain their respective licenses.

Copyright (c) 2026 geek-old-bai · [MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

[GitHub repository](https://github.com/geek-old-bai/dsh-xiaozhi-dive)
