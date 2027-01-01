<p align="center"><img src="./icon.svg" width="76" height="76" alt="XiaozhiDive"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a>
</p>

<h1 align="center">XiaozhiDive · Real-time voice assistant for DSH</h1>

<p align="center">
  Use a Xiaozhi call to change a running task, check progress or queue the next step in <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>.
</p>

<p align="center">
  <code>@geek-old-bai/dsh-xiaozhi-dive</code> · <code>0.1.10</code> · TypeScript · <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#install">Install</a> · <a href="#usage">First task</a> · <a href="#settings">Settings</a> · <a href="#privacy">Privacy</a> · <a href="#development">Development</a>
</p>

XiaozhiDive is a third-party plugin developed independently by geek-old-bai. It supports the XiaoZhi AI communication protocol and is neither affiliated with nor endorsed by XiaoZhi AI or OpenAI.

> **Where do I start?** Open **Xiaozhi client → DSH Assistant** in the sidebar to pick a conversation. Already in the right chat? Use **Call Xiaozhi** beside its message box. Use one call at a time.

XiaozhiDive uses the DSH theme and extends the existing [Xiaozhi client](https://github.com/geek-old-bai/dsh-xiaozhi-client). The client handles device activation, OTA, wake words and audio. XiaozhiDive connects your instructions to a DSH conversation and shows what DSH actually accepted.

<a id="install"></a>

## Install

**XiaozhiDive 0.1.10 is a separate Git plugin.** It uses the Xiaozhi client in the same DSH profile. This version is available on GitHub and has not been published to npm.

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

All four switches under **DSH Settings → XiaozhiDive** start on. Windows sharing the same local storage stay in sync.

| Switch | When off |
| --- | --- |
| Sidebar | Hides the icon and keeps the open panel, draft and call. Reopen it from **Settings → Xiaozhi client**. |
| Call button | Hides the idle shortcut. The hang-up control stays available during a call. |
| Floating robot | Hides the robot. A compact control remains for background calls. |
| Client task reports | Stops automatic readouts and clears queued announcements. You can still ask about the linked task. Re-enable for your next call. |

XiaozhiDive preserves the client’s own preferences. Disabling XiaozhiDive releases its conversation link and restores the client interface if the client stays active.

## Desktop tasks and timings

Clear commands such as “Open Paint” skip a separate intent model request. Independent actions queue behind running work. DSH still handles planning, application consent and execution. After a browser tool receipt, try “Scroll down” within 90 seconds in the same call. On Windows, a supported DSH agent can request one verified scroll on a uniquely identified browser document. Uncertain results are never retried automatically.

Expand **Desktop task timings** in XiaozhiDive settings to see medians and P95. Only durations and outcome flags for the last 50 samples are stored locally. You can clear them here. Run time includes waiting for your response and excludes queue time.

<a id="privacy"></a>

## Privacy

- Calls send audio to the selected Xiaozhi service. When linked, new transcripts and filtered context summaries may reach the DSH conversation’s model, including a cloud model. DSH stores submitted messages.
- The client’s read-only `dsh_task_report` tool can include background conversations. Official calls default to local readouts. A self-hosted server may store summaries sent for playback.
- DSH handles app access. Screenshots of an authorized window may go to the selected vision model. XiaozhiDive sends Xiaozhi a text conclusion for the check. If the window changes or the image cannot confirm the edit, verify the result in DSH.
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
