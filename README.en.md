<p align="center"><img src="./icon.svg" width="76" height="76" alt="XiaozhiDive"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a>
</p>

<h1 align="center">XiaozhiDive · Real-time voice assistant for DSH</h1>

<p align="center">
  Use a Xiaozhi call to change a running task, check progress or queue the next step in <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>.
</p>

<p align="center">
  <code>@geek-old-bai/dsh-xiaozhi-dive</code> · <code>0.1.11</code> · TypeScript · <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#install">Install</a> · <a href="#usage">First task</a> · <a href="#settings">Settings</a> · <a href="#privacy">Privacy</a> · <a href="#development">Development</a>
</p>

XiaozhiDive is an independent DSH plugin by [geek-old-bai](https://github.com/geek-old-bai). It adds **DSH Assistant** to the Xiaozhi client so you can adjust tasks during a call.

> **Where do I start?** Open **Xiaozhi client → DSH Assistant** in the sidebar to pick a conversation. Already in the right chat? Use **Call Xiaozhi** beside its message box. Use one call at a time.

XiaozhiDive uses the DSH theme and extends the existing [Xiaozhi client](https://github.com/geek-old-bai/dsh-xiaozhi-client). The client handles device activation, OTA, wake words and audio. XiaozhiDive connects your instructions to a DSH conversation and shows what DSH actually accepted.

<a id="install"></a>

## Install

**XiaozhiDive 0.1.11 is a separate Git plugin.** It uses the Xiaozhi client in the same DSH profile. This version is available on GitHub and has not been published to npm.

### DSH Desktop

Open **Plugins → Add plugin → Install third-party plugin**. Paste one Git URL at a time.

**1. Install and enable Xiaozhi client 0.6.9.** Skip this step if it is already enabled. Paired devices stay activated.

```text
https://github.com/geek-old-bai/dsh-xiaozhi-client.git#11be46ee8f9f28c54c6dd0ed193672c25fc95e8c
```

**2. Install and enable XiaozhiDive in the same profile.**

```text
https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
```

If DSH asks for build permission, approve only Git plugins you trust. Keep `blockExoticSubdeps` enabled.

### DSH Web CLI

Install both plugins in the `web` profile with one command.

```sh
dsh plugin --profile web add "git+https://github.com/geek-old-bai/dsh-xiaozhi-client.git#11be46ee8f9f28c54c6dd0ed193672c25fc95e8c" "git+https://github.com/geek-old-bai/dsh-xiaozhi-dive.git"
```

### Build XiaozhiDive from source (optional)

Enable the client in the target profile first. With Node.js 24, Git and pnpm installed, run the following commands. If you already have the source, start in the XiaozhiDive root and skip the first two lines.

```sh
git clone https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
cd dsh-xiaozhi-dive
pnpm install --frozen-lockfile
pnpm run test:release
```

`pnpm install` runs `prepare` automatically. To rebuild manually, run `pnpm run build`. In the DSH plugin installer, enter the absolute path of the built project root and keep that directory in place.

<a id="usage"></a>

## First task

1. For voice, pair the device under **Xiaozhi → Device → Activation** if needed. To try text first, go directly to **DSH Assistant**.
2. Select an existing top-level conversation. Type “Draw a red apple” and click the blue up arrow (**Send to DSH**) or press Ctrl/Cmd + Enter. During a task, send a correction immediately or choose **Queue next** to wait for the next turn.
3. Enable **Link DSH**, then **Call Xiaozhi**. When wake mode is active, say “你好小智” and wait for the cue. Use **Original chat ↗** for history and permission requests. Changing the target clears the draft and voice link.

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

All five switches under **DSH Settings → XiaozhiDive** start on. Windows sharing the same local storage stay in sync.

| Switch | When off |
| --- | --- |
| Show Xiaozhi in the sidebar | Hides the icon and keeps the open panel, draft and call. Reopen it from **Settings → Xiaozhi client**. |
| Show the Xiaozhi call button in the message box | Hides the idle shortcut. The hang-up control stays available during a call. |
| Show the floating robot | Hides the robot. A compact control remains for background calls. |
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
- “持续观察 Chrome 窗口里的下一页按钮是否出现” asks Dive to watch for the Next Page button in Chrome. Only an explicit request to watch triggers repeated checks, up to 3 times at 500 ms intervals. Dive stops if it cannot confirm the same window.

With **Controls, then local OCR if needed**, Dive captures the window authorized in DSH only if it cannot find a control or determine its position. It uses the built-in text recognition in Windows or macOS. Only this mode allows screenshots during repeated checks. Dive never sends the image to a model automatically. It caches the image reference and locations for up to 8 seconds within the task. DSH may retain screenshot attachments.

## Desktop tasks and timings

**Prefer quick desktop actions** is on by default. Where supported, XiaozhiDive can choose the steps locally to open Calculator and a few other system apps. For web tasks it can preload the DSH computer use rules. The DSH model still plans browsing and other complex actions. DSH manages app permissions and tool execution in both modes.

**Quick actions by voice in Chinese**

- “在记事本窗口点击查找按钮” requests a single click on Find in Notepad. On macOS, quick actions support only button and link clicks.
- “在 Chrome 窗口向下滚动两次，然后点击下一页按钮” scrolls down twice in Chrome, then clicks Next Page. A Windows browser can handle up to 3 scrolls followed by 1 click per request.

Quick clicks require a unique, enabled control on the allowlist. Dive never clicks OCR coordinates. The receipt distinguishes sending an action from observing a change on screen.

Clear commands such as “Open Paint” skip a separate intent model request. Independent actions queue behind running work. After a browser tool receipt, try “Scroll down” within 90 seconds in the same call. On Windows, a supported DSH agent can request one verified scroll on a uniquely identified browser document. Uncertain results are never retried automatically.

Expand **Desktop task timings** in XiaozhiDive settings to see medians and P95. Only durations and outcome flags for the last 50 samples are stored locally. You can clear them here. Run time includes waiting for your response and excludes queue time.

<a id="privacy"></a>

## Privacy

- Calls send audio to the selected Xiaozhi service. When linked, new transcripts and filtered context summaries may reach the DSH conversation’s model, including a cloud model. DSH stores submitted messages.
- The client’s read-only `dsh_task_report` tool can include background conversations. Official calls default to local readouts. A self-hosted server may store summaries sent for playback.
- A separate vision request sends the window screenshot and current question to the selected provider, which may be a cloud service. It omits chat history and accepts only predefined conclusions. Xiaozhi receives a text conclusion.
- DSH manages app access and may retain screenshot attachments and tool records. A text-only main model can prevent capture even when you select a separate vision model. If the window changes or the image cannot confirm an edit, verify the result in DSH.
- If the client’s reconnect-on-report option is active, an incoming report can reopen the microphone after an idle timeout or a dropped call. Hang up manually to stay disconnected.

<a id="development"></a>

## Development

Build [Xiaozhi client 0.6.9](https://github.com/geek-old-bai/dsh-xiaozhi-client) in the sibling folder `../dsh-xiaozhi-client`. From the XiaozhiDive root, run the following commands.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run dev
pnpm test
```

Install the absolute path of `.local/development` only in a separate test profile with neither plugin installed. The development build links to the sibling client and registers both plugins automatically. Rebuild both projects after changing the client. The tests simulate calls, DSH sessions and screenshots. Verify live behavior separately.

## License

The MIT license covers XiaozhiDive’s original code. Third-party materials, libraries and models retain their respective licenses.

Copyright (c) 2026 geek-old-bai · [MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

[GitHub repository](https://github.com/geek-old-bai/dsh-xiaozhi-dive)
