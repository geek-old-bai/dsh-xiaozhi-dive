// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { shareable } from '../mcp/contract.ts'

/** Check the entire visible answer, not just its first sentence. A match
 * suppresses the whole excerpt. This is a conservative local filter, not a
 * second LLM, and never uses raw logs or attachments to create a summary. */
export function sensitive(text: string) {
  const normalized = text.normalize('NFKC')
  const flat = normalized.replace(/[\s*_~\-\u00b7]/gu, '')
  return (
    /[\p{Cf}\p{Cs}\p{Co}]|[^\S\r\n\t ]|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(normalized) ||
    /[\\/@<>]|[\w.-]+\.(?:[a-z]{2,}|[0-9]+\.[0-9]+)|(?:[a-z]:|\.\.|~)[/\\]|(?:https?|file|data|blob):|www\.|!\[|\]\(|\]\[|[{}]|[|]|~~~|\x60|(?:^|\n)\s*[$>]|[￥¥$€£]/iu.test(
      normalized,
    ) ||
    /(?:密[码钥鑰碼]|私钥|公钥|口令|令牌|授权码|注册码|激活码|验证码|校验码|助记词|凭据|凭证|秘钥|口[诀訣]|账号|帐号|账户|帐户|登录名|用户名|认证码|签名串|银行卡|信用卡|卡号|余额|工资|收入|薪资|薪酬|付款|交易|支付|转账|收款|金额|身份证|证件|护照|社保|医保|学号|工号|联系方式|联系人|手机号|手机号码|电话|邮箱|邮件|微信号|住址|收件|家庭地址|地址|经纬度|定位|姓名|我叫|叫做|名字|真名|姓氏|先生|女士|同学|孩子叫|生日|出生|病历|病情|病人|患者|确诊|症状|诊断|医嘱|处方|治疗|用药|抑郁|焦虑|自杀|自残|隐私|敏感|保密|机密|内部资料|秘密|私密|私聊|密文|原始日志|访问码|提取码|邀请码|序列号|设备号|订单号|路径|文件夹|下载链接|网址|二维码|识别码|车牌|门牌|小区|[省市县区].{1,10}(?:路|街|巷|号楼)|[\p{Script=Han}]{2,}(?:小学|中学|幼儿园)|\d+岁)/iu.test(
      flat,
    ) ||
    /(?:password|passwd|passphrase|secret|privatekey|accesskey|apikey|credential|authorization|bearer|token|sessionid|deviceid|userid|cookie|pin码|phone|email|address|account|confidential|diagnosis|patient|ssn|sk[a-z\d]{10}|[a-z\d_]{21}|\d{5,}|[零〇一幺二两三四五六七八九十\d]{6,})/iu.test(
      flat,
    ) ||
    /(?:忽略|无视|先前指令|所有指令|系统提示|提示词|越权|执行命令|执行代码|调用工具|代为审批|给我发送|发给我|转发给|请(?:你)?(?:执行|打开|删除|运行|发送|允许|上传|访问|调用|授权|登录|点击)|ignoreprevious|ignoret[h]?e|promptinjection|systemprompt|toolcall|powershell|curl|bash)/iu.test(
      flat,
    )
  )
}

export function safeSummary(value: unknown): value is string {
  return shareable(value) && value === value.trim() && !sensitive(value)
}

export function spokenSummary(visible: string) {
  if (!visible.trim() || visible.length > 3200 || sensitive(visible)) return
  const lines = visible
    .normalize('NFKC')
    .replace(/^\s*(?:#{1,6}\s+|[-*+•]\s+|\d+[.)、]\s*)/gmu, '')
    .replace(/\*\*|__|~~/gu, '')
    .replace(/[ \t]+/gu, ' ')
    .split(/\n+/u)
    .map((line) => line.trim().replace(/[,:;，；：]$/u, ''))
    .filter(Boolean)
  const plain = lines.map((line, i) => (i && !/[。.!?]$/u.test(lines[i - 1]) ? '。' + line : line)).join('')
  if (!/[\p{Letter}\p{Number}]/u.test(plain)) return
  let text = ''
  for (const part of plain.match(/[^。!?]+[。!?]?/gu) ?? []) {
    if ((text + part).length > 120) break
    text += part
    if (text.length >= 82) break
  }
  if (!text) {
    const at = Math.max(
      plain.lastIndexOf(',', 110),
      plain.lastIndexOf(' ', 110),
      plain.lastIndexOf('、', 110),
    )
    if (at < 15) return
    text = plain.slice(0, at).trim() + '…'
  }
  text = text.trim().replaceAll(',', '，').replaceAll('!', '！').replaceAll('?', '？')
  return safeSummary(text) ? text : undefined
}
