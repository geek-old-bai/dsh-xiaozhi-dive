// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { ClientLocale } from '#client-ui'
import { desktopTimingStats, resetDesktopTimings } from './desktop-timings.ts'

// Client dictionary order: zh, en, ja, es, fr, de, ru, pt, ko.
const messages = {
  title: [
    '桌面任务耗时',
    'Desktop task timings',
    'デスクトップ操作の所要時間',
    'Tiempos de tareas de escritorio',
    'Durée des tâches sur le bureau',
    'Dauer von Desktopaufgaben',
    'Время задач на рабочем столе',
    'Tempos das tarefas no computador',
    '데스크톱 작업 소요 시간',
  ],
  note: [
    '本机仅保留最近 50 条匿名用时和结果。运行时间包含等待用户的时间，不含排队时间。',
    'Only the last 50 anonymous timings and outcomes are kept locally. Runtime includes time waiting for you and excludes queue time.',
    '直近 50 件の匿名の所要時間と結果のみを端末に保存します。実行時間にはユーザーの応答待ちを含み、キューの待ち時間は含みません。',
    'Solo se guardan en este equipo los últimos 50 tiempos y resultados anónimos. La ejecución incluye la espera de tu respuesta y excluye el tiempo en cola.',
    'Seuls les 50 derniers relevés anonymes de durée et de résultat sont conservés localement. La durée inclut l’attente de votre réponse et exclut la file d’attente.',
    'Nur die letzten 50 anonymen Zeiten und Ergebnisse werden lokal gespeichert. Die Laufzeit umfasst das Warten auf Ihre Antwort und schließt die Zeit in der Warteschlange aus.',
    'На устройстве хранятся только последние 50 обезличенных замеров и результатов. Время работы включает ожидание вашего ответа и не учитывает время в очереди.',
    'Apenas os últimos 50 tempos e resultados anônimos ficam neste dispositivo. A execução inclui a espera pela sua resposta e exclui o tempo na fila.',
    '최근 50건의 익명 소요 시간과 결과만 이 기기에 보관합니다. 실행 시간에는 사용자 응답 대기가 포함되며 대기열에서 기다린 시간은 제외됩니다.',
  ],
  counts: [
    '共 {n} 条 · 完成 {completed} · 失败 {failed} · 取消 {cancelled} · 工具出错 {toolFailed}',
    'Total {n} · Completed {completed} · Failed {failed} · Cancelled {cancelled} · With tool errors {toolFailed}',
    '全 {n} 件 · 完了 {completed} · 失敗 {failed} · キャンセル {cancelled} · ツールエラーあり {toolFailed}',
    'Total {n} · Completadas {completed} · Fallidas {failed} · Canceladas {cancelled} · Con errores de herramienta {toolFailed}',
    'Total {n} · Terminées {completed} · Échecs {failed} · Annulées {cancelled} · Avec erreur d’outil {toolFailed}',
    'Gesamt {n} · Abgeschlossen {completed} · Fehlgeschlagen {failed} · Abgebrochen {cancelled} · Mit Werkzeugfehlern {toolFailed}',
    'Всего {n} · Выполнено {completed} · Сбоев {failed} · Отменено {cancelled} · С ошибкой инструмента {toolFailed}',
    'Total {n} · Concluídas {completed} · Falhas {failed} · Canceladas {cancelled} · Com erros de ferramenta {toolFailed}',
    '전체 {n} · 완료 {completed} · 실패 {failed} · 취소 {cancelled} · 도구 오류 발생 {toolFailed}',
  ],
  empty: [
    '暂无桌面任务记录。',
    'No desktop tasks recorded yet.',
    'デスクトップ操作の記録はありません。',
    'Aún no hay tareas de escritorio registradas.',
    'Aucune tâche enregistrée.',
    'Noch keine Desktopaufgaben erfasst.',
    'Пока нет записей о задачах.',
    'Nenhuma tarefa registrada.',
    '아직 기록된 데스크톱 작업이 없습니다.',
  ],
  stage: ['阶段', 'Stage', '段階', 'Etapa', 'Étape', 'Phase', 'Этап', 'Etapa', '단계'],
  samples: ['样本', 'Samples', '件数', 'Muestras', 'Mesures', 'Anzahl', 'Замеры', 'Amostras', '건수'],
  classifiedMs: [
    '意图识别',
    'Intent detection',
    '意図判定',
    'Detección de intención',
    'Détection de l’intention',
    'Absichtserkennung',
    'Распознавание намерения',
    'Identificação da intenção',
    '의도 파악',
  ],
  acceptedMs: [
    '提交至接收',
    'Submit to acceptance',
    '送信から受付まで',
    'Del envío a la aceptación',
    'De l’envoi à l’acceptation',
    'Versand bis Annahme',
    'От отправки до приёма',
    'Do envio à aceitação',
    '제출부터 접수까지',
  ],
  queueMs: [
    '排队',
    'Queue',
    'キュー待ち',
    'En cola',
    'En file d’attente',
    'Warteschlange',
    'В очереди',
    'Na fila',
    '대기열',
  ],
  modelStreamMs: [
    '模型输出（首包至末包）',
    'Model stream, first to last chunk',
    'モデル出力（最初から最後のチャンク）',
    'Modelo, del primer al último bloque',
    'Modèle, du premier au dernier bloc',
    'Modell, erster bis letzter Block',
    'Модель, от первого до последнего блока',
    'Modelo, do primeiro ao último bloco',
    '모델 출력 (첫 청크부터 마지막 청크까지)',
  ],
  firstToolMs: [
    '开始至首次 CUA 调用',
    'Start to first CUA call',
    '開始から最初の CUA 呼び出しまで',
    'Inicio a primera llamada a CUA',
    'Du début au premier appel CUA',
    'Start bis zum ersten CUA-Aufruf',
    'От начала до вызова CUA',
    'Início até a primeira chamada de CUA',
    '시작부터 첫 CUA 호출까지',
  ],
  firstReturnMs: [
    '开始至首次 CUA 返回',
    'Start to first CUA result',
    '開始から最初の CUA 結果まで',
    'Inicio a primer resultado de CUA',
    'Du début au premier résultat CUA',
    'Start bis zum ersten CUA-Ergebnis',
    'От начала до первого результата CUA',
    'Início até o primeiro resultado de CUA',
    '시작부터 첫 CUA 결과까지',
  ],
  toolMs: [
    'CUA 工具耗时（并行去重）',
    'CUA time, overlaps counted once',
    'CUA 実行時間（重複を除く）',
    'Tiempo de CUA sin solapamientos',
    'Durée CUA sans chevauchement',
    'CUA-Zeit ohne Überschneidungen',
    'Время CUA без пересечений',
    'Tempo de CUA sem sobreposições',
    'CUA 실행 시간 (중복 제외)',
  ],
  waitingMs: [
    '等待用户',
    'Waiting for you',
    '応答待ち',
    'Espera de tu respuesta',
    'Attente de votre réponse',
    'Warten auf Ihre Antwort',
    'Ожидание ответа',
    'Espera pela sua resposta',
    '사용자 응답 대기',
  ],
  runMs: [
    '运行时间',
    'Runtime',
    '実行時間',
    'Ejecución',
    'Durée d’exécution',
    'Laufzeit',
    'Время работы',
    'Execução',
    '실행 시간',
  ],
  totalMs: [
    '提交至本轮结束',
    'Submission to turn end',
    '送信からターン終了まで',
    'Del envío al fin del turno',
    'De l’envoi à la fin du tour',
    'Vom Senden bis zum Rundenende',
    'От отправки до конца хода',
    'Do envio até o fim do turno',
    '제출부터 턴 종료까지',
  ],
  detail: [
    '模型输出只累计有用量记录的流，不含首包前等待。各阶段可能重叠，缺少数据时显示“—”。',
    'Only metered model streams count. Time before the first chunk is excluded. Stages may overlap. A dash means no data.',
    '使用量の記録があるモデル出力のみを集計し、最初のチャンクまでの待ち時間は含めません。各段階は重複する場合があります。「—」はデータなしです。',
    'Solo se suman flujos medidos, sin la espera del primer bloque. Las etapas pueden solaparse. «—» indica que no hay datos.',
    'Seuls les flux mesurés sont cumulés, hors attente du premier bloc. Les étapes peuvent se chevaucher. « — » indique une donnée absente.',
    'Nur erfasste Modellstreams zählen, ohne Wartezeit auf den ersten Block. Phasen können sich überschneiden. „—“ steht für fehlende Daten.',
    'Учитываются только потоки с данными об использовании, без ожидания первого блока. Этапы могут пересекаться. «—» означает отсутствие данных.',
    'Somam-se apenas fluxos medidos, sem a espera pelo primeiro bloco. As etapas podem se sobrepor. “—” indica dados ausentes.',
    '사용량 기록이 있는 모델 출력만 합산하며 첫 청크 대기는 제외합니다. 단계가 겹칠 수 있습니다. “—”는 데이터가 없음을 뜻합니다.',
  ],
  refresh: [
    '刷新',
    'Refresh',
    '更新',
    'Actualizar',
    'Actualiser',
    'Aktualisieren',
    'Обновить',
    'Atualizar',
    '새로 고침',
  ],
  clear: [
    '清除耗时记录',
    'Clear timings',
    '所要時間の記録を消去',
    'Borrar tiempos',
    'Effacer les mesures',
    'Messungen löschen',
    'Очистить замеры',
    'Limpar tempos',
    '소요 시간 기록 삭제',
  ],
  retry: [
    '仍有记录，请刷新后重试。',
    'Records remain. Refresh and try again.',
    '記録が残っています。更新してやり直してください。',
    'Quedan registros. Actualiza y vuelve a intentarlo.',
    'Il reste des relevés. Actualisez et réessayez.',
    'Es sind noch Daten vorhanden. Aktualisieren und erneut versuchen.',
    'Остались записи. Обновите и повторите попытку.',
    'Ainda há registros. Atualize e tente novamente.',
    '기록이 남아 있습니다. 새로 고친 후 다시 시도하세요.',
  ],
} as const
const dictionary = Object.fromEntries(Object.values(messages).map(([key, ...row]) => [key, row]))
const stages = [
  'classifiedMs',
  'acceptedMs',
  'queueMs',
  'modelStreamMs',
  'firstToolMs',
  'firstReturnMs',
  'toolMs',
  'waitingMs',
  'runMs',
  'totalMs',
] as const

// The markup is static. Only localized labels and numbers enter text nodes.
export const timingPanel = `<style>
  summary {
    display:flex;gap:10px;align-items:center;cursor:pointer;list-style:none;
    padding:16px var(--inset);border-radius:inherit
  }
  summary::-webkit-details-marker {display:none}
  summary::after {
    content:"";width:6px;height:6px;flex:none;margin:0 5px 0 auto;color:var(--secondary);
    border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)
  }
  details[open] summary::after {transform:rotate(45deg)}
  .diagnostics {min-width:0;padding:0 var(--inset) var(--inset);font-size:13px;line-height:20px}
  #timing-counts {margin:12px 0;color:var(--secondary);font-variant-numeric:tabular-nums}
  .scroll {overflow-x:auto;overscroll-behavior-inline:contain}
  table {width:100%;font-size:12px;line-height:18px;border-collapse:collapse;font-variant-numeric:tabular-nums}
  th,td {padding:7px 8px;text-align:end;border-bottom:.5px solid var(--line);font-weight:400}
  th:first-child {text-align:start;min-width:6em}
  thead {background:var(--dsw-alias-bg-module-platform,var(--hover));color:var(--secondary)}
  thead th {font-weight:500}
  th:nth-child(n+3),td {white-space:nowrap}
  .actions {display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:12px}
  button {
    appearance:none;cursor:pointer;font:inherit;color:inherit;padding:5px 12px;
    border-radius:var(--dsw-radius-md,9px);background:transparent;border:1px solid var(--dsw-alias-border-l3,var(--line))
  }
  button:disabled {opacity:.5;cursor:default}
  #timing-clear:enabled {color:var(--danger)}
  #timing-retry {margin-top:8px}
  @media (hover:hover) {
    summary:hover,button:hover:enabled {background:var(--hover)}
    #timing-clear:hover:enabled {background:var(--dsw-alias-interactive-bg-hover-danger,var(--hover))}
  }
  @container (max-width:380px) {
    summary {padding:12px var(--inset);gap:8px}
    th,td {padding:6px 4px}
    th:first-child {min-width:4em}
  }
</style>
<details id="desktop-timings">
  <summary>
    <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="11" r="7"/><path d="M8 2h4m-2 0v2m5 2 1.5-1.5M10 11V7m0 4 2 1"/></svg>
    <span id="timing-title"></span>
  </summary>
  <div class="diagnostics">
    <p id="timing-note"></p>
    <div role="status" id="timing-counts"></div>
    <div class="scroll"><table id="timing-data" aria-labelledby="timing-title" aria-describedby="timing-note" hidden>
      <thead><tr><th scope="col" id="timing-stage"></th><th scope="col" id="timing-samples"></th><th scope="col">P50 (ms)</th><th scope="col">P95 (ms)</th></tr></thead>
      <tbody>${stages.map((key) => `<tr><th scope="row" id="timing-${key}"></th>${['n', 'p50', 'p95'].map((col) => `<td id="timing-${key}-${col}"></td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <p id="timing-detail" hidden></p>
    <div class="actions"><button type="button" id="timing-refresh"></button><button type="button" id="timing-clear" disabled></button></div>
    <p id="timing-retry" role="alert" hidden></p>
  </div>
</details>`

export function bindTimingPanel(
  root: Pick<ShadowRoot, 'getElementById'>,
  locale: Pick<ClientLocale, 'text' | 'current'>,
  store?: Parameters<typeof desktopTimingStats>[0],
) {
  const element = (id: string) => root.getElementById('timing-' + id)!
  const text = (id: keyof typeof messages) => locale.text(messages[id][0], dictionary)
  const details = root.getElementById('desktop-timings') as HTMLDetailsElement
  const clear = element('clear') as HTMLButtonElement
  const refresh = element('refresh') as HTMLButtonElement

  function update(clearing = false) {
    const stats = desktopTimingStats(store)
    const numbers = new Intl.NumberFormat(locale.current())
    element('retry').hidden = !(clearing && stats.n)
    clear.disabled = !stats.n
    element('data').hidden = !stats.n
    element('detail').hidden = !stats.n
    let counts = text(stats.n ? 'counts' : 'empty')
    for (const key of ['n', 'completed', 'failed', 'cancelled', 'toolFailed'] as const)
      counts = counts.replace('{' + key + '}', numbers.format(stats[key]))
    element('counts').textContent = counts
    for (const key of stages) {
      const row = stats.durations[key]
      for (const col of ['n', 'p50', 'p95'] as const) {
        const value = row[col]
        element(key + '-' + col).textContent = value === undefined ? '—' : numbers.format(value)
      }
    }
  }
  details.ontoggle = () => {
    if (details.open) update()
  }
  refresh.onclick = () => update()
  clear.onclick = () => {
    // Removing the last record disables this button. Keep keyboard users in the panel.
    const hadFocus = clear.matches(':focus')
    resetDesktopTimings(store)
    update(true)
    if (hadFocus && clear.disabled) refresh.focus({ preventScroll: true })
  }
  return {
    translate() {
      for (const key of [
        'title',
        'note',
        'detail',
        'stage',
        'samples',
        'refresh',
        'clear',
        'retry',
        ...stages,
      ] as const)
        element(key).textContent = text(key)
      if (details.open) update()
    },
    dispose() {
      details.ontoggle = refresh.onclick = clear.onclick = null
    },
  }
}
