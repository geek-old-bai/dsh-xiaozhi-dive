<!-- SPDX-FileCopyrightText: 2026 geek-old-bai
SPDX-License-Identifier: MIT
https://github.com/geek-old-bai/dsh-xiaozhi-dive -->

# 给 XiaozhiDive 添加扩展

在同一份 DSH 配置中启用 XiaozhiDive 和你的插件。前端负责显示状态和准备草稿，宿主负责注册 MCP 工具。两个入口的服务都叫 `xiaozhiDive`，接口不同。

只装 Dive 时，内置客户端服务由 Dive 私有管理。独立客户端就绪后，Dive 复用它的设备接口、侧栏和 MCP 注册表。你的插件只需依赖 `xiaozhiDive`。切换来源时 DSH 会先释放旧作用域，再重新注入。请在注入回调中注册，使用该作用域的 `effect` 返回清理函数，避免缓存失效的服务对象。

[独立类型声明](../types/api.d.ts)通过 `@geek-old-bai/dsh-xiaozhi-dive/api` 导出。只使用 `import type`。如果插件项目没有安装 Dive 的类型，可在自己的 TypeScript 配置中将该路径映射到同级源码的 `types/api.d.ts`。运行时由 DSH 提供服务，无需把 Git 地址写进插件的生产依赖。

## 检查内置客户端

开发构建使用同级客户端源码。正式构建先校验固定版本和工作区，再对客户端的临时副本应用集成改动。独立客户端与内置副本分别执行类型检查。分别执行 `pnpm run dev && pnpm test` 和 `pnpm run build && pnpm run test:release`，确认单装 Dive 和复用独立客户端时行为一致。

## 在助手侧栏添加快捷草稿

前端插件须在自身 `package.json` 中声明 `dsh.client`，并提供 `./client` 入口。下例使用启动时加载的 Web 模块。将包名与入口替换为自己的值。

```json
{
  "name": "@example/dive-extension",
  "exports": { ".": "./dist/index.js", "./client": "./dist/client.js", "./package.json": "./package.json" },
  "dsh": { "client": { "platform": "web", "immediately": true, "inject": [] } }
}
```

下面是前端插件工厂返回的对象。用 `ctx.inject` 等待服务就绪，其余功能可以独立启动。将 `api.openAssistant()` 绑定到自己的按钮，即可打开「DSH 助手」标签。打开标签不会拨号、选定会话或发送消息。

```ts
import type { XiaozhiDiveUIApi } from '@geek-old-bai/dsh-xiaozhi-dive/api'

type Frontend = {
  xiaozhiDive: XiaozhiDiveUIApi
  effect(setup: () => () => void): void
}

export const extension = {
  inject: [],
  apply(ctx: { inject(keys: string[], setup: (scope: Frontend) => void): unknown }) {
    ctx.inject(['xiaozhiDive'], scope => {
      const api = scope.xiaozhiDive
      scope.effect(() => api.registerDraftAction({
        id: 'example.summary',
        label: '整理要点',
        text: '请把当前结果整理成三点，并列出待确认事项。',
      }))
    })
  },
}
```

在助手侧栏选定工作会话后，点击「整理要点」会把文字放入空草稿。你可以编辑，再点击「发给 DSH」或「下一轮」。已有文字会保留。扩展无法通过这个接口读取草稿、自动提交、批准操作或停止任务。

每个按钮只接受 `id`、`label` 和 `text` 三个静态字段。标识以英文字母开头，最长 64 个字符，可包含英文字母、数字、点、下划线和短横线。建议加插件名前缀。标签最长 40 个字符，草稿最长 480 个字符。每个 Dive 界面实例最多注册 12 个快捷操作。重复标识会抛错。按钮文字由扩展提供，切换语言时先注销旧按钮，再用新文案注册。

## 在自定义界面显示状态

```ts
import type { XiaozhiDiveUIApi } from '@geek-old-bai/dsh-xiaozhi-dive/api'

export function bindAssistant(api: XiaozhiDiveUIApi, button: HTMLButtonElement) {
  const refresh = () => {
    const state = api.snapshot()
    button.textContent = state.linked ? '查看已关联会话' : '打开 DSH 助手'
  }
  const open = () => api.openAssistant()
  button.addEventListener('click', open)
  refresh()
  const unsubscribe = api.subscribe(refresh)
  return () => {
    unsubscribe()
    button.removeEventListener('click', open)
  }
}
```

在界面卸载时调用返回的清理函数。订阅只通知后续变化，同一时段内的连续更新可能合并。快照只读，包含以下字段。

| 字段 | 含义 |
| --- | --- |
| `mode` | `embedded` 使用内置客户端，`external` 复用独立客户端。 |
| `call` | 桌面通话阶段，例如 `idle`、`ready`、`speaking`。 |
| `assistant` | 助手侧栏选定的 DSH 会话状态。尚未选定或无法核实时为 `unavailable`。 |
| `linked` | 侧栏是否开启「关联 DSH」。桌面通话可关联另一会话。 |
| `route` | 可选。侧栏本次关联的最近语音判断，含 `layer`、`label` 和 `elapsedMs`。取消关联或切换会话会清空。 |

路由只表示意图判断。任务受理和完成要以 DSH 回执为准。快照不提供会话编号、语音原文、截图、激活码或任务摘要。

## 在宿主注册只读 MCP 工具

下例放在 DSH 宿主插件的 TypeScript 入口。工具只对传入的数字做计算。

```ts
import type { XiaozhiDiveHostApi } from '@geek-old-bai/dsh-xiaozhi-dive/api'

export const name = 'example-dive-units'
export const inject = ['xiaozhiDive']

export function apply(ctx: {
  xiaozhiDive: XiaozhiDiveHostApi
  effect(setup: () => () => void): void
}) {
  ctx.effect(() => ctx.xiaozhiDive.mcp.registerTool({
    name: 'example.minutes_to_seconds',
    description: '将非负整数分钟换算成秒',
    inputSchema: {
      type: 'object',
      properties: { minutes: { type: 'integer' } },
      required: ['minutes'],
      additionalProperties: false,
    },
  }, ({ minutes }, { signal }) => {
    signal.throwIfAborted()
    if (typeof minutes !== 'number' || minutes < 0 || !Number.isSafeInteger(minutes * 60))
      throw RangeError('Invalid minutes')
    return String(minutes * 60) + ' 秒'
  }))
}
```

重新连接后，在下一次 `tools/list` 检查是否出现 `example.minutes_to_seconds`。若小智选择该工具，传入 `{"minutes":3}` 会得到 `180 秒`。扩展卸载时 DSH 调用注销函数，Dive 停用也会释放通过该接口注册的工具。

- 同一宿主共享小智客户端的 MCP 注册表。已在基础客户端注册的工具无需重复注册。Dive 保留 `self.`、`dsh_`、`dsh.` 和 `dsh-` 前缀。
- 使用单层对象参数，最多 16 个字段。客户端校验标量类型、枚举和必填项。工具应在 5 秒内返回 1 到 2048 个字符的文本，并将 `signal` 传入异步操作。
- 工具说明、参数定义和返回文本可能发送给小智。只返回必要且已脱敏的信息。自定义工具需要独立校验用户权限。涉及文件修改、电脑操作或对外发送时，先通过 DSH 正常授权流程取得确认。中止请求无法撤回已经执行的操作。
