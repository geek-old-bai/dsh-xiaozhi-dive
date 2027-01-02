// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { ClientLocale } from '#client-ui'
import { agentPrompt } from '../agent-prompt.ts'

const title = '小智智能体提示词'
const note = '请将这份中文模板手动应用到小智智能体。复制不会自动修改小智官方配置。'
const copy = '复制提示词'
const copied = '已复制，请前往小智智能体粘贴并保存。'
const failed = '无法自动复制，请选中上方文本手动复制。'

// Client dictionary order: en, ja, es, fr, de, ru, pt, ko.
const labels = {
  [title]: [
    'Xiaozhi agent prompt',
    '小智エージェントのプロンプト',
    'Instrucciones del agente de Xiaozhi',
    'Instructions de l’agent Xiaozhi',
    'Prompt für den Xiaozhi-Agenten',
    'Инструкция для агента Сяочжи',
    'Instruções do agente Xiaozhi',
    '샤오즈 에이전트 프롬프트',
  ],
  [note]: [
    'Apply this Chinese template manually in your Xiaozhi agent. Copying it does not change the official Xiaozhi settings.',
    'この中国語のテンプレートは小智エージェントに手動で適用してください。コピーしても小智公式の設定は変更されません。',
    'Aplica esta plantilla en chino manualmente en tu agente de Xiaozhi. Copiarla no cambia la configuración oficial de Xiaozhi.',
    'Appliquez ce modèle en chinois manuellement dans votre agent Xiaozhi. Le copier ne modifie pas les paramètres officiels de Xiaozhi.',
    'Übernimm diese chinesische Vorlage manuell in deinen Xiaozhi-Agenten. Das Kopieren ändert die offiziellen Xiaozhi-Einstellungen nicht.',
    'Примените этот шаблон на китайском языке вручную в агенте Сяочжи. Копирование не меняет настройки официального сервиса Сяочжи.',
    'Aplique este modelo em chinês manualmente no seu agente Xiaozhi. Copiá-lo não altera as configurações oficiais do Xiaozhi.',
    '이 중국어 템플릿은 샤오즈 에이전트에 직접 적용하세요. 복사해도 샤오즈 공식 설정은 변경되지 않습니다.',
  ],
  [copy]: [
    'Copy prompt',
    'プロンプトをコピー',
    'Copiar instrucciones',
    'Copier les instructions',
    'Prompt kopieren',
    'Скопировать инструкцию',
    'Copiar instruções',
    '프롬프트 복사',
  ],
  [copied]: [
    'Copied. Paste the prompt into your Xiaozhi agent and save.',
    'コピーしました。小智エージェントに貼り付けて保存してください。',
    'Instrucciones copiadas. Pégalas en tu agente de Xiaozhi y guarda los cambios.',
    'Instructions copiées. Collez-les dans votre agent Xiaozhi et enregistrez.',
    'Kopiert. Füge den Prompt in deinen Xiaozhi-Agenten ein und speichere die Änderungen.',
    'Скопировано. Вставьте инструкцию в настройки агента Сяочжи и сохраните изменения.',
    'Instruções copiadas. Cole no seu agente Xiaozhi e salve.',
    '복사했습니다. 샤오즈 에이전트에 붙여넣고 저장하세요.',
  ],
  [failed]: [
    'Couldn’t copy automatically. Select the text above and copy it manually.',
    'コピーできませんでした。上のテキストを選択して手動でコピーしてください。',
    'No se pudo copiar. Selecciona el texto de arriba y cópialo manualmente.',
    'Échec de la copie. Sélectionnez le texte ci-dessus et copiez-le manuellement.',
    'Kopieren fehlgeschlagen. Markiere den Text oben und kopiere ihn manuell.',
    'Не удалось скопировать. Выделите текст выше и скопируйте его вручную.',
    'Não foi possível copiar. Selecione o texto acima e copie manualmente.',
    '복사하지 못했습니다. 위의 텍스트를 선택해 직접 복사하세요.',
  ],
} as const

export const promptPanel = `<style>
  #prompt-template {
    display:block;box-sizing:border-box;width:100%;min-height:8em;resize:vertical;margin-top:12px;
    background:var(--dsw-alias-bg-module-platform,transparent);color:inherit;font:inherit;
    line-height:1.6;padding:10px 12px;border:1px solid var(--line);border-radius:var(--dsw-radius-md,9px);
    user-select:text;cursor:text
  }
  #agent-prompt .actions {align-items:center}
  #prompt-status {margin-inline-end:auto;color:var(--secondary)}
  #prompt-status:empty {display:none}
</style>
<details id="agent-prompt">
  <summary>
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3h12q2 0 2 2v8q0 2-2 2H9l-4 3v-3H4q-2 0-2-2V5q0-2 2-2Zm2 4h8m-8 4h5"/></svg>
    <span id="prompt-title"></span>
  </summary>
  <div class="diagnostics">
    <p id="prompt-note"></p>
    <textarea id="prompt-template" lang="zh-CN" rows="8" readonly spellcheck="false"
      aria-labelledby="prompt-title" aria-describedby="prompt-note"></textarea>
    <div class="actions">
      <p id="prompt-status" role="status" aria-live="polite"></p>
      <button id="prompt-copy" type="button"></button>
    </div>
  </div>
</details>`

export function bindPromptPanel(
  root: Pick<ShadowRoot, 'getElementById'>,
  locale: Pick<ClientLocale, 'text'>,
  write = (value: string) => navigator.clipboard.writeText(value),
) {
  const details = root.getElementById('agent-prompt') as HTMLDetailsElement
  const field = root.getElementById('prompt-template') as HTMLTextAreaElement
  const button = root.getElementById('prompt-copy') as HTMLButtonElement
  const status = root.getElementById('prompt-status')!
  let feedback: typeof copied | typeof failed | undefined
  let revision = 0
  // Set the value once. A language change must preserve selection and scroll.
  field.value = agentPrompt
  function translate() {
    root.getElementById('prompt-title')!.textContent = locale.text(title, labels)
    root.getElementById('prompt-note')!.textContent = locale.text(note, labels)
    button.textContent = locale.text(copy, labels)
    status.textContent = feedback ? locale.text(feedback, labels) : ''
  }
  details.ontoggle = () => {
    if (details.open) return
    revision++
    feedback = undefined
    status.textContent = ''
    button.disabled = false
  }
  button.onclick = async () => {
    if (button.disabled || !details.open) return
    const token = ++revision
    button.disabled = true
    status.textContent = ''
    feedback = undefined
    try {
      await write(agentPrompt)
      if (token === revision) feedback = copied
    } catch {
      if (token === revision) feedback = failed
    } finally {
      if (token === revision) {
        button.disabled = false
        translate()
      }
    }
  }
  return {
    translate,
    dispose() {
      revision++
      details.ontoggle = null
      button.onclick = null
    },
  }
}
