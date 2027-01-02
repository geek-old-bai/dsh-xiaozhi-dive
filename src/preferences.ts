// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { ClientLocale } from '#client-ui'
import {
  preferencePrefix as prefix,
  preferFastDesktop,
  previousKey,
  readSetting,
} from './settings-storage.ts'
import { bindTimingPanel, timingPanel } from './dsh/timing-panel.ts'
import { bindVisionSetting, visionSetting } from './dsh/vision-settings.ts'
import { bindPromptPanel, promptPanel } from './dsh/prompt-panel.ts'

const clientKeys = ['sidebar', 'composer', 'floating', 'reports'] as const
const keys = [...clientKeys, 'fastDesktop'] as const
type Key = (typeof keys)[number]
export type Preferences = Record<Key, boolean>
type PreferenceHost = EventTarget & { readonly localStorage: Pick<Storage, 'getItem' | 'setItem'> }
type Listener = (value: Readonly<Preferences>) => void

// The old shortcut was on by default. Only a new, explicit selection opts in.
// Keep the old Dive and Skydive values intact for users who roll back.
const composerKey = 'dsh-xiaozhi-dive.preferences.v2.composer'

// Separate entries let two DSH windows change different switches concurrently.
// Only XiaozhiDive overrides are persisted here. The client's own settings survive unload.
export function createPreferences(
  host: PreferenceHost | undefined = typeof window === 'undefined' ? undefined : window,
) {
  const listeners = new Set<Listener>()
  let closed = false
  let value: Readonly<Preferences> = Object.freeze({
    sidebar: true,
    composer: false,
    floating: true,
    reports: true,
    fastDesktop: true,
  })
  function refresh() {
    let next = { ...value }
    try {
      for (const key of clientKeys) {
        next[key] =
          key === 'composer'
            ? host?.localStorage.getItem(composerKey) === 'true'
            : !host || readSetting(host.localStorage, prefix + key) !== 'false'
      }
    } catch {
      // A transient read failure must not undo the client's existing choices.
      next = { ...value }
    }
    next.fastDesktop = !!host && preferFastDesktop(host)
    if (keys.every((key) => value[key] === next[key])) return
    value = Object.freeze(next)
    for (const listener of listeners) listener(value)
  }
  function sync(event: Event) {
    const change = event as StorageEvent
    if (
      change.key !== null &&
      !keys.some((key) =>
        key === 'composer'
          ? change.key === composerKey
          : change.key === prefix + key || change.key === previousKey(prefix + key),
      )
    )
      return
    // A delayed storage event may already be superseded. Read the current values.
    refresh()
  }
  refresh()
  host?.addEventListener('storage', sync)
  return {
    get: () => value,
    set(key: Key, enabled: boolean) {
      if (closed || !host || !keys.includes(key) || typeof enabled !== 'boolean') return false
      try {
        host.localStorage.setItem(key === 'composer' ? composerKey : prefix + key, String(enabled))
      } catch {
        return false
      }
      // The writing window never receives its own storage event.
      refresh()
      return value[key] === enabled
    },
    subscribe(listener: Listener) {
      if (!closed) listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      if (closed) return
      closed = true
      host?.removeEventListener('storage', sync)
      listeners.clear()
    },
  }
}

const titles = {
  sidebar: '显示小智客户端侧栏',
  composer: '显示输入框小智通话按钮',
  floating: '显示悬浮机器人',
  reports: '使用客户端任务回执',
  fastDesktop: '优先快速操作电脑',
} as const
const intro = '隐藏入口后，小智服务和已接通的通话继续运行。'
const upgrade = '侧栏和悬浮机器人开关需要小智客户端 0.6.9，当前由客户端控制。'
const reportNote = '关闭后停止自动播报。你仍可主动询问已关联会话的进度。'
const desktopNote = '明确的操作优先使用本地步骤。关闭后由 DSH 模型规划。两种方式均沿用 DSH 授权。'
const error = '设置未保存。请检查本地存储权限后重试。'

// Client dictionary order: en, ja, es, fr, de, ru, pt, ko.
const labels = {
  小智客户端服务: [
    'Xiaozhi client service',
    '小智クライアントサービス',
    'Servicio del cliente Xiaozhi',
    'Service du client Xiaozhi',
    'Xiaozhi-Clientdienst',
    'Служба клиента Сяочжи',
    'Serviço do cliente Xiaozhi',
    '샤오즈 클라이언트 서비스',
  ],
  [titles.sidebar]: [
    'Show Xiaozhi in the sidebar',
    'サイドバーに小智クライアントを表示',
    'Mostrar Xiaozhi en la barra lateral',
    'Afficher Xiaozhi dans la barre latérale',
    'Xiaozhi in der Seitenleiste anzeigen',
    'Показывать Сяочжи на боковой панели',
    'Mostrar o Xiaozhi na barra lateral',
    '사이드바에 샤오즈 클라이언트 표시',
  ],
  [titles.composer]: [
    'Show the Xiaozhi call button in the message box',
    '入力欄に小智の通話ボタンを表示',
    'Mostrar el botón de llamada de Xiaozhi en el cuadro de mensaje',
    'Afficher le bouton d’appel Xiaozhi dans la zone de saisie',
    'Xiaozhi-Anruftaste im Eingabefeld anzeigen',
    'Показывать кнопку звонка Сяочжи в поле ввода',
    'Mostrar o botão de chamada do Xiaozhi no campo de mensagem',
    '입력창에 샤오즈 통화 버튼 표시',
  ],
  [titles.floating]: [
    'Show the floating robot',
    'フローティングロボットを表示',
    'Mostrar el robot flotante',
    'Afficher le robot flottant',
    'Schwebenden Roboter anzeigen',
    'Показывать плавающего робота',
    'Mostrar o robô flutuante',
    '플로팅 로봇 표시',
  ],
  [titles.reports]: [
    'Use client task reports',
    'クライアントのタスク報告を使用',
    'Usar los informes de tareas del cliente',
    'Utiliser les rapports de tâches du client',
    'Aufgabenberichte des Clients verwenden',
    'Использовать отчёты клиента о задачах',
    'Usar os relatórios de tarefas do cliente',
    '클라이언트의 작업 보고 사용',
  ],
  [titles.fastDesktop]: [
    'Prefer quick desktop actions',
    'パソコンのクイック操作を優先',
    'Preferir acciones rápidas en el equipo',
    'Privilégier les actions rapides sur ordinateur',
    'Schnellaktionen am Computer bevorzugen',
    'Предпочитать быстрые действия на компьютере',
    'Preferir ações rápidas no computador',
    '컴퓨터 빠른 작업 우선 사용',
  ],
  [intro]: [
    'Hiding these controls keeps the Xiaozhi service and active calls running.',
    '非表示にしても、小智のサービスと通話は継続します。',
    'Al ocultar estos controles, el servicio Xiaozhi y las llamadas en curso siguen activos.',
    'Le service Xiaozhi et les appels en cours restent actifs lorsque ces commandes sont masquées.',
    'Beim Ausblenden bleiben der Xiaozhi-Dienst und laufende Anrufe aktiv.',
    'Если скрыть эти элементы, служба Сяочжи и текущие звонки продолжат работу.',
    'O serviço Xiaozhi e as chamadas em andamento continuam ativos ao ocultar esses controles.',
    '이 항목을 숨겨도 샤오즈 서비스와 진행 중인 통화는 유지됩니다.',
  ],
  [upgrade]: [
    'Sidebar and floating robot controls require Xiaozhi Client 0.6.9. Your client manages them for now.',
    'サイドバーとフローティングロボットの切り替えには小智クライアント 0.6.9 が必要です。現在はクライアントが管理しています。',
    'Los controles de la barra lateral y del robot flotante requieren Xiaozhi Client 0.6.9. Por ahora los gestiona el cliente.',
    'Les réglages de la barre latérale et du robot flottant nécessitent Xiaozhi Client 0.6.9. Pour le moment, le client les gère.',
    'Die Schalter für Seitenleiste und schwebenden Roboter erfordern Xiaozhi Client 0.6.9. Aktuell verwaltet sie der Client.',
    'Для переключения боковой панели и плавающего робота нужен клиент Сяочжи 0.6.9. Сейчас ими управляет клиент.',
    'Os controles da barra lateral e do robô flutuante exigem o Xiaozhi Client 0.6.9. Por enquanto, o cliente os gerencia.',
    '사이드바와 플로팅 로봇을 전환하려면 샤오즈 클라이언트 0.6.9가 필요합니다. 현재는 클라이언트가 관리합니다.',
  ],
  [reportNote]: [
    'Turning this off stops automatic readouts. You can still ask about progress in the linked session.',
    'オフにすると自動読み上げが停止します。連携中のセッションの進捗は引き続き質問できます。',
    'Al desactivarlo, se detiene la lectura automática. Puedes seguir preguntando por el progreso de la sesión vinculada.',
    'La désactivation arrête la lecture automatique. Vous pouvez toujours demander où en est la session associée.',
    'Wenn diese Option aus ist, endet das automatische Vorlesen. Du kannst weiter nach dem Fortschritt der verknüpften Sitzung fragen.',
    'Отключает автоматическое озвучивание. По-прежнему можно спросить о ходе работы в связанной сессии.',
    'Desativar interrompe a leitura automática. Ainda pode perguntar sobre o progresso da sessão vinculada.',
    '끄면 자동 읽기가 중지됩니다. 연결된 세션의 진행 상황은 계속 물어볼 수 있습니다.',
  ],
  [desktopNote]: [
    'Use local steps first for clear requests. Turn this off to let the DSH model plan the steps. DSH permissions apply either way.',
    '明確な操作にはローカルの手順を優先します。オフにすると DSH モデルが手順を計画します。どちらも DSH の権限設定に従います。',
    'Para las solicitudes claras se priorizan los pasos locales. Si se desactiva, el modelo de DSH planifica los pasos. En ambos casos se aplican los permisos de DSH.',
    'Pour les demandes claires, les étapes locales sont prioritaires. Désactivez cette option pour laisser le modèle DSH planifier les étapes. Les autorisations DSH restent en vigueur dans les deux cas.',
    'Bei eindeutigen Anfragen werden lokale Schritte bevorzugt. Ist die Option deaktiviert, plant das DSH-Modell die Schritte. In beiden Fällen gelten die DSH-Berechtigungen.',
    'Для однозначных запросов сначала используются локальные шаги. Если отключить эту настройку, шаги спланирует модель DSH. В обоих случаях действуют разрешения DSH.',
    'Pedidos claros usam primeiro as etapas locais. Desative para que o modelo do DSH planeje as etapas. As permissões do DSH valem nos dois casos.',
    '명확한 요청에는 로컬 단계를 우선 사용합니다. 끄면 DSH 모델이 단계를 계획합니다. 두 방식 모두 DSH 권한 설정을 따릅니다.',
  ],
  [error]: [
    'Could not save the setting. Check local storage permissions and try again.',
    '設定を保存できませんでした。ローカルストレージの権限を確認して再度お試しください。',
    'No se guardó el ajuste. Revisa los permisos de almacenamiento local e inténtalo de nuevo.',
    'Enregistrement impossible. Vérifiez les autorisations de stockage local et réessayez.',
    'Einstellung nicht gespeichert. Prüfe den Zugriff auf den lokalen Speicher und versuche es erneut.',
    'Настройку сохранить не удалось. Проверьте доступ к локальному хранилищу и повторите попытку.',
    'Não foi possível salvar a configuração. Verifique as permissões de armazenamento local e tente novamente.',
    '설정을 저장하지 못했습니다. 로컬 저장소 권한을 확인하고 다시 시도하세요.',
  ],
} as const

// Keep the switch and page geometry in step with DSH's Switch and GeneralSection.
// DSH theme properties cross the shadow boundary, its component styles do not.
const settingsStyle = `<style>
  :host {
    --line:var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 12%,transparent));
    --muted:var(--dsw-alias-label-tertiary,GrayText);
    --secondary:var(--dsw-alias-label-secondary,CanvasText);
    --hover:var(--dsw-alias-interactive-bg-hover,color-mix(in srgb,currentColor 6%,transparent));
    --danger:var(--dsw-alias-state-error-primary,CanvasText);
    display:block;min-width:0;container-type:inline-size;
    font:inherit;color:var(--dsw-alias-label-primary,CanvasText)
  }
  section {
    --inset:16px;
    padding:8px 0;overflow-wrap:anywhere;font-size:14px;line-height:22px;
    display:grid;grid-template-columns:minmax(0,1fr);gap:24px
  }
  h2 {font-size:18px;line-height:28px;font-weight:500;margin:0}
  p,small {margin:0;font-size:12px;line-height:18px;color:var(--muted)}
  #intro {margin-top:4px}
  [role=alert] {color:var(--danger)}
  .switches,details {
    min-width:0;background:var(--dsw-alias-settings-card-fill,transparent);
    border:.5px solid var(--dsw-alias-settings-card-stroke,var(--line));border-radius:var(--dsw-radius-xl,14px)
  }
  .switches {padding:0 var(--inset)}
  #client-service {padding:0 var(--inset)}
  #client-service summary {font-weight:500;padding:16px 0;cursor:pointer}
  #client-service[open] {padding-bottom:var(--inset)}
  label {
    display:grid;grid-template-columns:18px minmax(0,1fr) auto;gap:4px 10px;
    align-items:center;cursor:pointer;padding:16px 0
  }
  label+label {border-top:.5px solid var(--line)}
  label small {grid-column:2}
  #error {padding-bottom:16px}
  svg {width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;
    stroke-linecap:round;stroke-linejoin:round;color:var(--secondary)}
  input {
    appearance:none;box-sizing:border-box;cursor:pointer;margin:0;padding:2px;border:0;
    width:36px;height:20px;border-radius:999px;corner-shape:round;
    background:var(--dsw-alias-border-l3,color-mix(in srgb,currentColor 18%,transparent))
  }
  input::before {
    content:"";display:block;width:16px;height:16px;border-radius:50%;corner-shape:round;
    background:var(--dsw-alias-switch-thumb,Canvas)
  }
  input:checked {background:var(--dsw-alias-brand-primary,CanvasText)}
  input:checked::before {transform:translateX(16px);background:var(--dsw-alias-label-primary-foreground,Canvas)}
  label:has(input:disabled),input:disabled {cursor:default;color:var(--muted)}
  input:disabled,label:has(input:disabled) svg {opacity:.5}
  :focus-visible {
    outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,Highlight));
    outline-offset:2px
  }
  @container (max-width:380px) {
    section {--inset:12px;gap:16px}
    label {padding:12px 0;column-gap:8px}
    label small {grid-column:2/-1}
  }
  @media (prefers-reduced-motion:no-preference) {input::before {transition:transform 120ms ease}}
  @media (forced-colors:active) {input {appearance:auto} input::before {display:none}}
</style>`

const paths = {
  sidebar: 'M4 3h12q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM7 3v14',
  composer: 'M3 11v-1a7 7 0 1 1 14 0v3q0 4-4 4h-2M3 10h3v5H5q-2 0-2-2Zm14 0h-3v5h2',
  floating: 'M10 3v3M9 3h2M5 6h10q2 0 2 2v6q0 2-2 2H5q-2 0-2-2V8q0-2 2-2ZM7 10v2m6-2v2M1 10v2m18-2v2',
  reports: 'M5 3h10q1 0 1 1v12q0 1-1 1H5q-1 0-1-1V4q0-1 1-1Zm2 5 1 1 2-2m2 1h1m-6 5h6',
  fastDesktop: 'M4 3h12q2 0 2 2v8q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM10 15v3m-4 0h8M11 5 8 9h4l-3 4',
} as const

function switchRow(key: Key) {
  const note = key === 'reports' ? 'reportNote' : key === 'fastDesktop' ? 'desktopNote' : 'intro'
  return `<label>
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="${paths[key]}"/></svg>
    <span id="${key}-title"></span>
    <input type="checkbox" role="switch" id="${key}" aria-labelledby="${key}-title"
      aria-describedby="${note}">
    ${note === 'intro' ? '' : `<small id="${note}"></small>`}
  </label>`
}

type React = Pick<typeof import('react'), 'createElement' | 'useRef' | 'useEffect'>
export function settingsComponent(
  react: React,
  locale: ClientLocale,
  prefs: ReturnType<typeof createPreferences>,
  supportsVisibility = true,
  embedded?: {
    mount(host: HTMLElement, open: () => void): () => void
    open(): void
  },
) {
  const visibleKeys = keys.filter((key) => !embedded || key !== 'sidebar')
  return function XiaozhiDiveSettings({ close }: { close?: () => void } = {}) {
    const ref = react.useRef<HTMLDivElement>(null)
    const closeDialog = react.useRef(close)
    closeDialog.current = close
    react.useEffect(() => {
      const host = ref.current
      if (!host) return
      const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
      root.innerHTML = `${settingsStyle}
      <section aria-labelledby="settings-heading">
        <header><h2 id="settings-heading">XiaozhiDive</h2><p id="intro"></p></header>
        <div class="switches">${visibleKeys.map(switchRow).join('')}<p role="alert" id="error" hidden></p></div>
        ${embedded ? '<details id="client-service"><summary id="client-title"></summary><div id="client-controls"></div></details>' : ''}
        ${promptPanel}
        ${visionSetting}
        ${timingPanel}
      </section>`
      const timings = bindTimingPanel(root, locale)
      const vision = bindVisionSetting(root, locale)
      const prompt = bindPromptPanel(root, locale)
      const unmount = embedded?.mount(root.getElementById('client-controls')!, () => {
        closeDialog.current?.()
        embedded.open()
      })
      const alert = root.getElementById('error')!
      const input = (key: Key) => root.getElementById(key) as HTMLInputElement
      function sync() {
        for (const key of visibleKeys) input(key).checked = prefs.get()[key]
      }
      function translate() {
        if (embedded)
          root.getElementById('client-title')!.textContent = locale.text('小智客户端服务', labels)
        for (const key of visibleKeys)
          root.getElementById(key + '-title')!.textContent = locale.text(titles[key], labels)
        root.getElementById('intro')!.textContent = locale.text(
          supportsVisibility ? intro : upgrade,
          labels,
        )
        root.getElementById('reportNote')!.textContent = locale.text(reportNote, labels)
        root.getElementById('desktopNote')!.textContent = locale.text(desktopNote, labels)
        alert.textContent = locale.text(error, labels)
        timings.translate()
        vision.translate()
        prompt.translate()
      }
      for (const key of visibleKeys) {
        if (!supportsVisibility && (key === 'sidebar' || key === 'floating')) {
          input(key).disabled = true
          continue
        }
        input(key).onchange = () => {
          alert.hidden = prefs.set(key, input(key).checked)
          sync()
        }
      }
      translate()
      sync()
      const off = prefs.subscribe(sync)
      const offLocale = locale.subscribe(translate)
      return () => {
        offLocale()
        off()
        timings.dispose()
        vision.dispose()
        prompt.dispose()
        unmount?.()
        root.replaceChildren()
      }
    }, [])
    return react.createElement('div', { ref, 'data-xiaozhi-dive': 'settings' })
  }
}
