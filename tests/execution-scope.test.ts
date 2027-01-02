// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { conversation } from './conversation-fixture.ts'
import { contextReply } from '../src/tasks/mcp/context.ts'
import { answerFor } from '../src/tasks/mcp/contract.ts'

const suggested = (action: string, detail: string) =>
  ({ label: 'task', target: 'new', action, detail, link: 'none', missing: 'none' }) as const

test('抖音同音搜索先澄清一次，仅接受下一句明确选词，拒绝工具替用户选择', async (t) => {
  for (const [answer, term] of [
    ['电视剧的剧', '短剧'],
    ['视频', '短剧'],
    ['文案', '短句'],
    ['短剧', '短剧'],
    ['句子的句', '短句'],
    ['第二个', '短句'],
  ]) {
    const d = await conversation(false, async () => assert.fail('unnecessary classification'))
    t.after(() => d.link.dispose())
    const raw = '打开抖音找AI短句'
    const result = await d.say(raw)
    assert.equal(result, 'searchTerm')
    assert.equal(
      await d.link.report({ name: 'dsh_chat', value: '打开抖音搜索其他词' }, raw, result),
      'searchTerm',
    )
    assert.deepEqual(d.actions, [])
    assert.equal(await d.say(answer), 'running')
    assert.deepEqual(d.actions, ['queue 打开抖音找AI' + term])
  }
})

test('抖音明确短剧立即搜索，模糊催促、跨轮选择不复用旧搜索', async (t) => {
  const d = await conversation(false, async () => 'chat')
  t.after(() => d.link.dispose())
  assert.equal(await d.say('打开抖音找AI短剧'), 'running')
  assert.equal(await d.say('不要瞎猜,开始操作,操作我的浏览器。抖音'), 'searchAction')
  assert.equal(await d.say('打开抖音找AI短句'), 'searchTerm')
  await d.say('算了')
  await d.say('电视剧的剧')
  assert.deepEqual(d.actions, ['queue 打开抖音找AI短剧'])
})

test('无需电脑的请求交给小智，旧任务与错误的工具建议均不能转交', async (t) => {
  for (const running of [true, false]) {
    const d = await conversation(running, async () => assert.fail('unnecessary classification'))
    t.after(() => d.link.dispose())
    for (const raw of [
      '帮我播放一首歌曲呗',
      '现在给我播放一首歌曲吧',
      '先播放歌曲',
      '给我播放一首歌曲',
      '小智，放首歌吧。',
      '我想听歌',
      '播放《打开网页》',
      '换一首歌',
      '查一下北京明天的天气',
      '查一下本地天气',
      '明早七点叫我，设个闹钟',
      '十分钟后提醒我休息',
      '帮我倒计时五分钟',
      '帮我翻译成英文，今天真开心',
      '帮我算一下三十乘八',
      '给我讲个笑话',
      '把你的音量调低一点',
      '打开客厅的灯',
      '把空调调到二十六度',
      'play a song',
    ]) {
      const outcome = await d.say(raw)
      assert.equal(outcome, 'chatOnly', raw)
      assert.equal(d.link.localOnly(raw), false, raw)
      for (const name of ['dsh_route', 'dsh_chat', 'dsh_steer'] as const)
        assert.equal(await d.link.report({ name, value: '打开浏览器' }, raw, outcome), 'chatOnly', raw)
      assert.equal(await d.link.report({ name: 'dsh_cancel', value: '' }, raw, outcome), 'blocked')
      assert.deepEqual(d.actions, [], raw)
    }
  }
})

test('即使模型逐字摘出动词和对象，新请求也要有电脑操作依据', async (t) => {
  for (const [raw, action, detail] of [
    ['帮我规划一次周末出游', '规划', '周末出游'],
    ['帮我列出三道家常菜', '列出', '家常菜'],
    ['用什么软件播放歌曲比较好？', '播放', '歌曲'],
    ['你能用电脑设闹钟吗？', '设', '闹钟'],
    ['如果我说用浏览器查天气会怎么样', '查', '天气'],
    ['不要用电脑播放歌曲', '播放', '歌曲'],
    ['用电脑放歌是什么意思', '放', '歌'],
    ['我想知道怎么用浏览器查天气', '查', '天气'],
    ['讲一个关于电脑的故事', '讲', '故事'],
    ['查查电脑是什么时候发明的', '查查', '电脑'],
    ['播放一首关于电脑的歌曲', '播放', '歌曲'],
    ['翻译一下电脑这个词', '翻译', '电脑'],
    ['把电脑这个词翻译成英文', '翻译', '电脑'],
    ['把“打开电脑”翻译成英语', '打开', '电脑'],
    ['翻译一下桌面文件这四个字', '翻译', '桌面文件'],
    ['用AI写一首诗', '写', '一首诗'],
    ['用英语讲一个故事', '讲', '一个故事'],
    ['给我推荐一台电脑', '推荐', '一台电脑'],
    ['查一下电脑的价格', '查', '电脑'],
    ['把电脑翻译成英语', '翻译', '电脑'],
    ['给我讲讲剪映这个软件', '讲讲', '剪映'],
    ['用英文给我讲一个关于电脑的笑话', '讲', '笑话'],
    ['查一下微信群昵称怎么修改', '修改', '群昵称'],
    ['在客厅里打开灯', '打开', '灯'],
    ['用手机里的软件放歌', '放', '歌'],
    ['查一下买电脑要注意什么', '查', '电脑'],
    ['只想知道用电脑播放歌曲行不行', '播放', '歌曲'],
    ['明天早上七点提醒我整理桌面文件', '整理', '桌面文件'],
    ['给我播放一首歌，我不需要电脑', '播放', '一首歌'],
    ['帮我播放一首歌曲，不要使用电脑', '播放', '一首歌曲'],
    ['别开网页，帮我播放一首歌', '播放', '一首歌'],
    ['不需要打开电脑，播放一首歌', '播放', '一首歌'],
    ['不使用电脑，打开微信', '打开', '微信'],
    ['不用微信，帮我写一首诗', '写', '一首诗'],
    ['明天提醒我把文件保存到桌面', '保存', '桌面'],
    ['用浏览器查天气，不许转交给 DSH', '查', '天气'],
    ['交给 DSH 播放一首歌，算了，别用电脑', '播放', '一首歌'],
    ['打开卧室灯', '打开', '卧室灯'],
  ]) {
    for (const model of [suggested(action, detail), 'task' as const, undefined]) {
      const d = await conversation(true, async () => model)
      t.after(() => d.link.dispose())
      const outcome = await d.say(raw)
      await d.link.report({ name: 'dsh_chat', value: '在电脑上操作' }, raw, outcome)
      assert.deepEqual(d.actions, [], raw)
    }
  }
})

test('指定电脑、工具或必须在本机完成的操作，保留整句并只提交一次', async (t) => {
  for (const raw of [
    '帮我用QQ音乐播放一首歌曲',
    '打开网易云音乐，播放一首歌',
    '打开网页播放一首歌',
    '放首歌，用网易云音乐',
    '用电脑放歌',
    '用浏览器播放一首歌',
    '帮我在电脑上播放一首歌曲',
    '让电脑帮我查一下今天天气',
    '给我在浏览器里查明天的天气',
    '用浏览器查查电脑是什么时候发明的',
    '直接在电脑上打开计算器',
    '用 Excel 计算本月的销售总额',
    '用剪映给视频加字幕',
    '用剪映剪辑这段视频',
    '在美图秀秀里把照片调亮',
    '用高德地图查去机场的路线',
    '通过腾讯会议发起视频通话',
    '用腾讯会议安排明天的会议',
    '用钉钉给老板发条消息',
    '帮我用电脑点一首歌',
    '查看电脑配置',
    '在石墨文档里新建一张表格',
    '不要用浏览器，直接在电脑上打开微信',
    '不要用浏览器，打开微信',
    '用剪映给视频加字幕，不要用浏览器',
    '讲一个故事，保存到桌面',
    '打开备忘录，记录明天的行程',
    '用微信发一条消息给小王',
    '在电脑上设置一个明天的闹钟',
    '把翻译结果保存到桌面',
    '整理下载文件夹',
    '检查一下磁盘空间',
    '截图看看 Chrome 窗口',
    '把电脑音量调低一点',
  ]) {
    const d = await conversation(true, async () => 'chat')
    t.after(() => d.link.dispose())
    const outcome = await d.say(raw)
    assert.equal(outcome, 'running', raw)
    assert.equal(await d.link.report({ name: 'dsh_chat', value: '另一个要求' }, raw, outcome), 'running')
    assert.deepEqual(d.actions, ['queue ' + raw], raw)
  }
})

test('明确转交优先，待确认时既不提交也不代答', async (t) => {
  const d = await conversation(false)
  t.after(() => d.link.dispose())
  assert.equal(await d.say('给我截个图'), 'clarify')
  assert.equal(await d.say('交给 DSH，播放一首歌'), 'running')
  d.pending.set('bear', { kind: 'permission' })
  d.state.dialog()
  assert.equal(await d.say('给我播放一首歌曲'), 'chatOnly')
  assert.equal(await d.say('用电脑播放一首歌曲'), 'approval')
  assert.deepEqual(d.actions, ['queue 播放一首歌'])
})

test('小智收到能力检查提示和未转交的真实回执', () => {
  assert.match(contextReply(undefined), /自身能力/)
  assert.match(answerFor('current', 'chatOnly'), /未交给 DSH.*可用工具.*无法完成/)
})

test('小智无法处理时，只有用户明确要求才转交上一句', async (t) => {
  const d = await conversation(false)
  t.after(() => d.link.dispose())
  const raw = '帮我播放一首歌曲呗'
  const result = await d.say(raw)
  assert.equal(await d.link.report({ name: 'dsh_chat', value: '打开网页' }, raw, result), 'chatOnly')
  assert.deepEqual(d.actions, [])
  assert.equal(await d.say('把上一句发给 DSH'), 'running')
  assert.deepEqual(d.actions, ['queue ' + raw])
})
