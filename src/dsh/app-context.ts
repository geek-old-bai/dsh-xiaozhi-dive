// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

// Names can come from a native window or the user. Only a static identifier
// crosses the classifier boundary. Never retain a window title or its text.
const apps = {
  calculator: ['计算器', 'Calculator'],
  notepad: ['记事本', 'Notepad'],
  textedit: ['文本编辑', 'TextEdit'],
  notes: ['备忘录', 'Notes'],
  word: ['Word', 'Microsoft Word'],
  pages: ['Pages'],
  excel: ['Excel', 'Microsoft Excel'],
  numbers: ['Numbers'],
} as const
export type AppId = keyof typeof apps
export type AppView = 'calculator' | 'editor' | 'spreadsheet'
export type AppAction = 'calculate' | 'type' | 'aggregate'
export type AppContext = { app: AppId; until: number }

export function appId(name?: string): AppId | undefined {
  if (!name) return
  const value = name.trim().toLowerCase()
  return (Object.keys(apps) as AppId[]).find((id) =>
    apps[id].some((alias) => alias.toLowerCase() === value),
  )
}

export function appView(app: AppId): AppView {
  if (app === 'calculator') return 'calculator'
  if (app === 'excel' || app === 'numbers') return 'spreadsheet'
  return 'editor'
}

// Restrict automatic continuation to complete operations with a literal
// operand. In particular “怎么算”, a song title or a number alone is not input.
const number =
  '(?:[0-9]{1,4}(?:[.点][0-9]{1,4})?|[零〇一二两三四五六七八九十百千]{1,7}(?:点[零〇一二三四五六七八九]{1,4})?)'
const arithmetic = new RegExp(
  '^(?:计算|算算|算|输入)?(?:一下|下)?(?:负|-)?' +
    number +
    '(?:(?:加上?|减去?|乘以?|除以?|[+×÷*x-])(?:负|-)?' +
    number +
    '){1,5}' +
    '(?:[,、]?的?结果(?:是什么)?)?(?:[,、]?(?:等于多少|等于几|是多少|是几|等于))?(?:呢|啊|吧)?[?]?$',
  'iu',
)
function operation(app: AppId, clause: string): AppAction | undefined {
  const text = clause
    .replace(/^(?:然后|接着|继续|再|现在)? *(?:帮我|给我|替我)? *(?:再)? */u, '')
    .replace(/^(?:在里面|在上面|在这里)[,、 ]*/u, '')
  switch (appView(app)) {
    case 'calculator':
      if (arithmetic.test(text.replaceAll(' ', ''))) return 'calculate'
      break
    case 'editor': {
      const literal =
        /^(?:输入|写入|键入|写下|写一句|写上|打上)(?:一下)? *([\p{Script=Han}a-z0-9 ]{1,32})$/iu
          .exec(text)?.[1]
          ?.trim()
      if (
        literal &&
        !/不|别|没|怎么|如何|如果|还是|或者|然后|接着|顺便|并|再|之后|打开|启动|权限|命令|执行|运行|发送|提交|粘贴|复制|下载|删除|保存|替换|关闭|取消|停止|回车|点击|代码|脚本|密码|[吗呢]$/u.test(
          literal,
        ) &&
        !/\b(?:and|or|then|if|not|no|open|run|command|save|send|enter|delete|close|click|submit|paste|execute)\b/iu.test(
          literal,
        )
      )
        return 'type'
      break
    }
    case 'spreadsheet':
      if (
        /^(?:把|将|对|给)?(?:第[一二三四五六七八九十1-9]|[a-z])(?:列|行)(?:的?数据)?(?:进行)?(?:求和|求平均值|求平均数|加起来|合计)(?:一下)?$/iu.test(
          text.replaceAll(' ', ''),
        )
      )
        return 'aggregate'
      break
  }
}

// Parse a complete app-directed utterance. A question mark on the result
// is safe only after matching an entire calculation, not a generic command.
export function appOperation(body: string) {
  const computer =
    /^(?:在|用|使用|通过) *(?:我的?|这台)?(?:电脑|本机|Mac|Windows)(?:上|里)?[,、 ]*(?:来)? */iu.exec(body)
  if (
    computer &&
    !body.includes('输入') &&
    operation('calculator', body.slice(computer[0].length)) === 'calculate'
  )
    return { kind: 'application' as const, action: 'calculate' as const }
  const start =
    /^(?:在|用|使用|通过) *(?:(?:我的?|这台)?(?:电脑|系统|Mac|Windows)(?:上)?(?:自带|内置)?的?)? *(?:刚才(?:打开)?的)? */iu.exec(
      body,
    )
  if (!start) return
  const rest = body.slice(start[0].length)
  for (let i = 1; i <= Math.min(rest.length, 24); i++) {
    const name = rest.slice(0, i)
    const app = appId(name)
    if (!app) continue
    const action = operation(app, rest.slice(i).replace(/^ *(?:上面?|里面?|中)?[,、 ]*(?:来)? */u, ''))
    if (action) return { kind: 'application' as const, target: name, action }
  }
}

// A repeated name after a spoken correction must still be the same app.
// “我需要你打开计算器，电脑的计算器” is one request, not a second task.
export function appOpening(body: string) {
  const match =
    /^(?:我(?:需要|想让|要)你)?(?:帮我)?(?:打开|启动|调出)(?:一下)? *(?:(?:电脑|系统)(?:上)?(?:自带|内置)?的?)?([^,、]+?)(?:[,、] *(?:电脑|系统)(?:上)?(?:自带|内置)?的? *([^,、]+))?$/u.exec(
      body,
    )
  if (!match) return
  const app = appId(match[1])
  if (app && (!match[2] || appId(match[2]) === app)) return match[1].trim()
}

export function appContinuation(app: AppId, body: string) {
  if (!operation(app, body)) return
  return '在刚才的' + apps[app][0] + '里' + body
}

export function assistantCalculation(body: string) {
  const math = body.replace(/^(?:小智|你)?(?:自己|直接|口算|心算|直接告诉我)[,、 ]*/u, '')
  return operation('calculator', math) === 'calculate'
}

export function leavesApp(app: AppId, body: string) {
  if (app === 'calculator' && /^(?:你自己|自己|口算|心算|直接告诉我)/u.test(body)) return true
  const target = /^(?:别|不要|不用|停止)(?:再)?(?:用|使用|操作|打开)?(?:刚才的)?(.+)$/u.exec(body)?.[1]
  return (
    !!target &&
    (/^(?:这个软件|这个应用)/u.test(target) ||
      apps[app].some((name) => target.toLowerCase().startsWith(name.toLowerCase())))
  )
}
