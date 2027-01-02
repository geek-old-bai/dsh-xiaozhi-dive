// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { ClientLocale } from '#client-ui'
import {
  choiceKey,
  choices,
  fallbackAllowed,
  modelKey,
  readChoice,
  saveChoice,
  setFallback,
} from './vision-choice.ts'

// Client dictionary order: zh, en, ja, es, fr, de, ru, pt, ko.
const messages = {
  title: [
    '窗口视觉识别',
    'Window recognition',
    'ウィンドウの画像認識',
    'Reconocimiento de ventanas',
    'Analyse visuelle des fenêtres',
    'Fenstererkennung',
    'Распознавание окон',
    'Reconhecimento de janelas',
    '창 시각 인식',
  ],
  auto: [
    '按需识别，使用当前模型',
    'Use the current model on demand',
    '必要なときだけ現在のモデルで認識',
    'Usar el modelo actual cuando sea necesario',
    'Utiliser le modèle actuel si nécessaire',
    'Bei Bedarf das aktuelle Modell nutzen',
    'Текущая модель по мере необходимости',
    'Usar o modelo atual quando necessário',
    '필요할 때 현재 모델 사용',
  ],
  controls: [
    '只查控件，不截图',
    'Controls only, no screenshots',
    'コントロールのみ確認、撮影なし',
    'Solo controles, sin capturas',
    'Commandes uniquement, sans capture',
    'Nur Bedienelemente, keine Screenshots',
    'Только элементы управления, без снимков',
    'Apenas controles, sem capturas',
    '컨트롤만 확인, 화면 캡처 안 함',
  ],
  ocr: [
    '先查控件，必要时用本机 OCR',
    'Controls, then local OCR if needed',
    'コントロールを確認し、必要時に端末で OCR',
    'Controles y OCR local si hace falta',
    'Commandes puis OCR local si nécessaire',
    'Bedienelemente, bei Bedarf lokale OCR',
    'Элементы и локальное OCR при необходимости',
    'Controles e OCR local se necessário',
    '컨트롤 확인 후 필요 시 로컬 OCR',
  ],
  locateScope: [
    '只读检查指定窗口，不影响绘图或编辑。默认先查控件，一次可按名称定位最多 3 个控件。',
    'Checks are read-only for the window you specify. Drawing and editing stay unchanged. By default, Dive can locate up to 3 controls by name at once.',
    '指定したウィンドウを読み取り専用で確認します。描画や編集には影響しません。標準では名前で一度に最大 3 個のコントロールを探せます。',
    'La consulta de la ventana indicada es de solo lectura y no afecta al dibujo ni a la edición. De forma predeterminada puedes localizar hasta 3 controles por nombre a la vez.',
    'La consultation de la fenêtre indiquée est en lecture seule et ne change ni le dessin ni la modification. Par défaut, recherchez jusqu’à 3 commandes par leur nom à la fois.',
    'Das angegebene Fenster wird nur gelesen. Zeichnen und Bearbeiten bleiben unverändert. Standardmäßig lassen sich bis zu 3 Bedienelemente gleichzeitig nach Namen suchen.',
    'Указанное окно доступно только для чтения. Рисование и редактирование не меняются. По умолчанию можно найти по названию до 3 элементов сразу.',
    'A consulta da janela indicada é somente leitura e não afeta o desenho ou a edição. Por padrão, você pode localizar até 3 controles por nome de uma só vez.',
    '지정한 창을 읽기 전용으로 확인합니다. 그리기와 편집에는 영향이 없습니다. 기본적으로 이름을 지정해 컨트롤을 한 번에 최대 3개까지 찾을 수 있습니다.',
  ],
  ocrNote: [
    '仅当找不到控件或缺少位置时，才截取 DSH 已授权的窗口，在本机识别文字。Dive 只在本次任务内短暂缓存画面，不会自动发给模型。',
    'Dive captures the window authorized in DSH only when a control or its position is missing. It reads text locally, caches the image briefly for this task only and never sends it to a model automatically.',
    'コントロールが見つからないか位置が不明な場合に限り、DSH で許可したウィンドウを撮影し、端末で文字を認識します。Dive はこのタスク中のみ画像を短時間保持し、モデルに自動送信しません。',
    'Solo si falta un control o su posición, Dive captura la ventana autorizada en DSH y lee el texto localmente. Guarda la imagen brevemente para esta tarea y no la envía automáticamente a ningún modelo.',
    'Si une commande ou sa position est introuvable, Dive capture la fenêtre autorisée dans DSH et lit le texte en local. L’image reste brièvement en cache pour cette tâche uniquement, sans envoi automatique à un modèle.',
    'Nur wenn ein Bedienelement oder seine Position fehlt, erfasst Dive das in DSH freigegebene Fenster und liest den Text lokal. Das Bild wird nur für diese Aufgabe kurz zwischengespeichert und nicht automatisch an ein Modell gesendet.',
    'Только если элемент или его положение не найдены, Dive делает снимок разрешённого в DSH окна и распознаёт текст на устройстве. Снимок ненадолго остаётся в кэше этой задачи и автоматически не передаётся модели.',
    'Só quando falta um controle ou sua posição, o Dive captura a janela autorizada no DSH e lê o texto localmente. A imagem fica em cache por pouco tempo apenas nesta tarefa e não é enviada automaticamente a nenhum modelo.',
    '컨트롤이나 위치를 찾을 수 없을 때만 DSH에서 허용한 창을 캡처해 이 기기에서 글자를 읽습니다. Dive는 이번 작업 중에만 잠시 이미지를 캐시하며 모델에 자동으로 보내지 않습니다.',
  ],
  dialogue: [
    '由当前 DSH 对话看图',
    'Show the screenshot in the current DSH chat',
    '現在の DSH チャットで画像を確認',
    'Analizar la captura en el chat actual de DSH',
    'Analyser la capture dans la conversation DSH en cours',
    'Screenshot im aktuellen DSH-Chat auswerten',
    'Анализ в текущем чате DSH',
    'Analisar a captura na conversa atual do DSH',
    '현재 DSH 대화에서 이미지 분석',
  ],
  load: [
    '加载视觉模型',
    'Load vision models',
    '画像モデルを取得',
    'Cargar modelos de visión',
    'Charger les modèles de vision',
    'Bildmodelle laden',
    'Загрузить модели зрения',
    'Carregar modelos de visão',
    '시각 모델 불러오기',
  ],
  loading: [
    '正在加载…',
    'Loading…',
    '読み込み中…',
    'Cargando…',
    'Chargement…',
    'Wird geladen…',
    'Загрузка…',
    'Carregando…',
    '불러오는 중…',
  ],
  models: [
    'DSH 已配置的视觉模型',
    'Vision models configured in DSH',
    'DSH で設定済みの画像モデル',
    'Modelos de visión configurados en DSH',
    'Modèles de vision configurés dans DSH',
    'In DSH konfigurierte Bildmodelle',
    'Модели зрения, настроенные в DSH',
    'Modelos de visão configurados no DSH',
    'DSH에 설정된 시각 모델',
  ],
  saved: [
    '已保存的视觉模型',
    'Saved vision model',
    '保存済みの画像モデル',
    'Modelo de visión guardado',
    'Modèle de vision enregistré',
    'Gespeichertes Bildmodell',
    'Сохранённая модель зрения',
    'Modelo de visão salvo',
    '저장된 시각 모델',
  ],
  missing: [
    '已选模型不在列表中，请重新选择。',
    'The selected model is missing. Choose another model.',
    '選択したモデルが見つかりません。選び直してください。',
    'El modelo seleccionado no aparece. Elige otro.',
    'Le modèle sélectionné est introuvable. Choisissez-en un autre.',
    'Das gewählte Modell fehlt. Bitte ein anderes auswählen.',
    'Выбранной модели нет в списке. Выберите другую.',
    'O modelo selecionado não está na lista. Escolha outro.',
    '선택한 모델이 목록에 없습니다. 다시 선택하세요.',
  ],
  empty: [
    'DSH 中没有可用的视觉模型。',
    'No vision models are available in DSH.',
    'DSH に利用可能な画像モデルがありません。',
    'No hay modelos de visión disponibles en DSH.',
    'Aucun modèle de vision disponible dans DSH.',
    'In DSH sind keine Bildmodelle verfügbar.',
    'В DSH нет доступных моделей зрения.',
    'O DSH não tem modelos de visão disponíveis.',
    'DSH에 사용 가능한 시각 모델이 없습니다.',
  ],
  loaded: [
    '可在上方列表选择视觉模型。',
    'Choose a vision model from the list above.',
    '上の一覧から画像モデルを選択できます。',
    'Elige un modelo de visión de la lista.',
    'Choisissez un modèle de vision dans la liste.',
    'Ein Bildmodell kann jetzt aus der Liste gewählt werden.',
    'Теперь можно выбрать модель зрения из списка.',
    'Escolha um modelo de visão na lista acima.',
    '위 목록에서 시각 모델을 선택할 수 있습니다.',
  ],
  retry: [
    '模型列表加载失败，请重试。',
    'Could not load the model list. Try again.',
    'モデル一覧を読み込めませんでした。再試行してください。',
    'No se pudo cargar la lista. Vuelve a intentarlo.',
    'Impossible de charger la liste. Réessayez.',
    'Modellliste konnte nicht geladen werden. Bitte erneut versuchen.',
    'Не удалось загрузить список моделей. Повторите попытку.',
    'Falha ao carregar a lista de modelos. Tente novamente.',
    '모델 목록을 불러오지 못했습니다. 다시 시도하세요.',
  ],
  error: [
    '未能保存选择，请检查本地存储权限。',
    'Could not save your choice. Check local storage permissions.',
    '設定を保存できませんでした。ローカルストレージの権限を確認してください。',
    'No se guardó la selección. Revisa los permisos de almacenamiento local.',
    'Impossible d’enregistrer ce choix. Vérifiez les autorisations de stockage local.',
    'Auswahl konnte nicht gespeichert werden. Lokale Speicherrechte prüfen.',
    'Не удалось сохранить выбор. Проверьте доступ к локальному хранилищу.',
    'Não foi possível salvar a opção. Verifique as permissões de armazenamento local.',
    '선택 사항을 저장하지 못했습니다. 로컬 저장소 권한을 확인하세요.',
  ],
  scope: [
    '仅用于只读检查你指定的窗口，不影响绘图或编辑。按需识别会先查控件，信息不足时再单独调用视觉模型。',
    'Applies only to read-only checks of the window you specify. Drawing and editing are unaffected. On demand, Dive checks controls first and calls a vision model separately only if needed.',
    '指定したウィンドウの読み取り専用確認に適用され、描画や編集には影響しません。オンデマンドではまずコントロールを調べ、情報が足りない場合にだけ画像モデルを別途呼び出します。',
    'Solo se aplica a las consultas de la ventana indicada. No afecta al dibujo ni a la edición. El modo bajo demanda comprueba primero los controles y consulta un modelo de visión aparte si falta información.',
    'Ce réglage concerne uniquement la consultation de la fenêtre indiquée. Le dessin et la modification restent inchangés. À la demande, Dive vérifie les commandes puis interroge séparément un modèle de vision si nécessaire.',
    'Gilt nur für die schreibgeschützte Prüfung des angegebenen Fensters. Zeichnen und Bearbeiten bleiben unverändert. Bei Bedarf prüft Dive zuerst die Bedienelemente und ruft nur bei fehlenden Angaben ein Bildmodell separat auf.',
    'Только для просмотра указанного окна. Рисование и редактирование не меняются. В режиме по требованию Dive сначала проверяет элементы управления и при нехватке данных отдельно вызывает модель зрения.',
    'Aplica-se apenas à consulta da janela indicada. Não afeta o desenho ou a edição. No modo sob demanda, o Dive verifica os controles primeiro e consulta um modelo de visão separadamente se necessário.',
    '지정한 창의 읽기 전용 확인에만 적용됩니다. 그리기와 편집에는 영향을 주지 않습니다. 필요 시 인식 모드에서는 먼저 컨트롤을 확인하고 정보가 부족할 때만 시각 모델을 별도로 호출합니다.',
  ],
  privacy: [
    '如需本机识别，请加载列表，选择你已确认在本机运行的模型。使用云端模型时，窗口截图会发送给对应服务。',
    'For local recognition, load the list and choose a model you know runs on this device. Cloud models send screenshots to their provider.',
    '端末内で認識するには、一覧を読み込み、この端末で動作すると確認したモデルを選んでください。クラウドモデルでは画像が提供元に送信されます。',
    'Para el reconocimiento local, carga la lista y elige un modelo que sepas que se ejecuta en este dispositivo. Con modelos en la nube, las capturas se envían al proveedor.',
    'Pour une analyse locale, chargez la liste et choisissez un modèle dont vous avez vérifié le fonctionnement sur cet appareil. Avec un modèle cloud, les captures sont envoyées au fournisseur.',
    'Laden Sie die Liste und wählen Sie für die lokale Erkennung ein Modell, das nachweislich auf diesem Gerät läuft. Bei Cloud-Modellen erhält der Anbieter die Screenshots.',
    'Для локального распознавания загрузите список и выберите модель, которая точно работает на этом устройстве. При выборе облачной модели снимки передаются её поставщику.',
    'Para reconhecimento local, carregue a lista e escolha um modelo que você sabe que roda neste dispositivo. Com modelos na nuvem, as capturas são enviadas ao provedor.',
    '로컬 인식을 사용하려면 목록을 불러오고 이 기기에서 실행되는지 확인한 모델을 선택하세요. 클라우드 모델을 사용하면 캡처가 해당 서비스로 전송됩니다.',
  ],
  fallbackTitle: [
    '首选模型无法确认时',
    'When the preferred model is unsure',
    '優先モデルが判断できない場合',
    'Si el modelo preferido tiene dudas',
    'En cas de doute du modèle préféré',
    'Bei Unsicherheit des bevorzugten Modells',
    'Если основная модель не уверена',
    'Se o modelo preferido tiver dúvidas',
    '기본 모델이 확신하지 못할 때',
  ],
  off: [
    '只用首选模型',
    'Use only the preferred model',
    '優先モデルのみを使用',
    'Usar solo el modelo preferido',
    'Utiliser uniquement le modèle préféré',
    'Nur bevorzugtes Modell verwenden',
    'Только основная модель',
    'Usar apenas o modelo preferido',
    '기본 모델만 사용',
  ],
  dsh: [
    '交给当前 DSH 视觉模型复核',
    'Ask the current DSH vision model to review',
    'DSH の現在の画像モデルで再確認',
    'Revisar con el modelo de visión actual de DSH',
    'Vérifier avec le modèle de vision actuel de DSH',
    'Mit aktuellem DSH-Bildmodell prüfen',
    'Перепроверить текущей моделью зрения DSH',
    'Revisar com o modelo de visão atual do DSH',
    '현재 DSH 시각 모델로 재확인',
  ],
  reviewNote: [
    '开启后，只有首选模型回答“不确定”才会发送同一张截图复核。当前 DSH 视觉模型可能在云端，截图不会加入主对话。',
    'If enabled, the same screenshot goes to the current DSH vision model only when the preferred model answers “uncertain”. The reviewer may run in the cloud. The image stays out of the main chat.',
    '有効にすると、優先モデルが「不明」と答えた場合のみ、同じ画像を DSH の現在の画像モデルに送ります。クラウドで処理される場合があります。画像はメインの会話には追加されません。',
    'Si activas la revisión, solo se enviará la misma captura si el modelo preferido responde «no estoy seguro». El modelo actual de DSH puede estar en la nube. La imagen queda fuera del chat principal.',
    'Si vous activez la vérification, la même capture ne sera envoyée que si le modèle préféré répond « incertain ». Le modèle actuel de DSH peut être dans le cloud. La capture reste hors de la conversation principale.',
    'Bei aktivierter Prüfung erhält das aktuelle DSH-Bildmodell denselben Screenshot nur bei der Antwort „unsicher“. Es kann in der Cloud laufen. Das Bild erscheint nicht im Hauptchat.',
    'При включённой проверке тот же снимок отправляется только при ответе основной модели «не уверен». Текущая модель DSH может работать в облаке. Снимок не попадёт в основной чат.',
    'Se a revisão estiver ativa, a mesma captura só será enviada se o modelo preferido responder “incerto”. O modelo atual do DSH pode estar na nuvem. A imagem fica fora da conversa principal.',
    '재확인을 켜면 기본 모델이 “불확실”이라고 답할 때만 같은 캡처를 현재 DSH 시각 모델로 보냅니다. 이 모델은 클라우드에서 실행될 수 있습니다. 캡처는 기본 대화에 추가되지 않습니다.',
  ],
  reload: [
    '请先加载列表，确认首选模型后再开启复核。',
    'Load the list to verify your preferred model before enabling review.',
    '再確認を有効にするには、一覧を読み込んで優先モデルを確認してください。',
    'Carga la lista para verificar el modelo preferido antes de activar la revisión.',
    'Chargez la liste pour vérifier le modèle préféré avant d’activer la vérification.',
    'Laden Sie zuerst die Liste und prüfen Sie das bevorzugte Modell.',
    'Перед включением перепроверки загрузите список и проверьте основную модель.',
    'Carregue a lista para verificar o modelo preferido antes de ativar a revisão.',
    '재확인을 켜기 전에 목록을 불러와 기본 모델을 확인하세요.',
  ],
} as const
const dictionary = Object.fromEntries(Object.values(messages).map(([key, ...row]) => [key, row]))
const modes = ['controls', 'ocr', 'auto', 'dialogue'] as const

export const visionSetting = `<style>
  .vision {display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:var(--inset)}
  .vision-head,.vision-options {display:flex;align-items:center;gap:10px;min-width:0}
  .vision-options {flex-wrap:wrap;font-size:13px}
  .vision-options select {
    flex:1 1 14em;min-width:0;max-width:100%;text-overflow:ellipsis;
    font:inherit;color:inherit;background:var(--dsw-alias-settings-card-fill,transparent);
    border:1px solid var(--dsw-alias-border-l3,var(--line));border-radius:var(--dsw-radius-md,9px);
    padding:5px 8px;cursor:pointer
  }
  .vision-options option,.vision-options optgroup {background:Canvas;color:CanvasText}
  .vision-options select:disabled {cursor:default;color:var(--muted)}
  #vision-load {max-width:100%;white-space:normal;overflow-wrap:anywhere}
  #vision-review {border-top:.5px solid var(--line);padding-top:10px}
  #vision-fallbackTitle {font-size:14px}
  #vision-reviewNote {margin-top:6px}
  #vision-scope,#vision-privacy {overflow-wrap:anywhere}
  #vision-status,#vision-privacy {color:var(--secondary)}
  @container (max-width:380px) {
    .vision-options select {flex-basis:100%}
  }
</style>
<div class="switches vision" role="group" aria-labelledby="vision-title">
  <div class="vision-head">
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1.5 10Q10 -3 18.5 10Q10 23 1.5 10Z"/><circle cx="10" cy="10" r="3"/></svg>
    <span id="vision-title"></span>
  </div>
  <p id="vision-scope"></p>
  <div class="vision-options">
    <select id="vision-choice" aria-labelledby="vision-title" aria-describedby="vision-scope vision-privacy">
      ${modes.map((key) => `<option id="vision-${key}" value="${key}"></option>`).join('')}
      <option id="vision-saved" disabled hidden></option>
      <optgroup id="vision-models" hidden></optgroup>
    </select>
    <button type="button" id="vision-load" aria-controls="vision-choice" aria-describedby="vision-privacy"></button>
  </div>
  <p id="vision-status" role="status" hidden></p>
  <p id="vision-privacy" aria-live="polite"></p>
  <div id="vision-review" hidden>
    <div class="vision-options">
      <span id="vision-fallbackTitle"></span>
      <select id="vision-fallback" aria-labelledby="vision-fallbackTitle" aria-describedby="vision-reviewNote" disabled>
        <option id="vision-off" value="off"></option>
        <option id="vision-dsh" value="dsh"></option>
      </select>
    </div>
    <p id="vision-reviewNote"></p>
  </div>
  <p id="vision-error" role="alert" hidden></p>
</div>`

type Model = { key: string; label: string }
const source = { choices, readChoice, saveChoice, fallbackAllowed, setFallback }

export function bindVisionSetting(
  root: ShadowRoot,
  locale: Pick<ClientLocale, 'text'>,
  api = source,
  events: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = globalThis,
) {
  const el = (key: string) => root.getElementById('vision-' + key)!
  const text = (key: keyof typeof messages) => locale.text(messages[key][0], dictionary)
  const select = el('choice') as HTMLSelectElement
  const button = el('load') as HTMLButtonElement
  const saved = el('saved') as HTMLOptionElement
  const group = el('models') as HTMLOptGroupElement
  const review = el('review')
  const fallback = el('fallback') as HTMLSelectElement
  const status = el('status')
  const error = el('error')
  const controller = new AbortController()
  let models: readonly Model[] | undefined
  let loading = false
  let failed = false
  let unsaved = false

  function message(missing: boolean, current: string) {
    if (loading) return 'loading'
    if (failed) return 'retry'
    if (!models) return missing && fallback.disabled ? 'reload' : undefined
    if (missing) return 'missing'
    if (!models.length) return 'empty'
    if (modes.some((mode) => mode === current)) return 'loaded'
  }
  function available(key: string) {
    return modes.some((mode) => mode === key) || models?.some((model) => model.key === key)
  }
  function canEnable(choice: string) {
    return !loading && !failed && !!available(choice)
  }
  function sync() {
    const choice = api.readChoice()
    const missing = !available(choice)
    saved.hidden = !missing
    saved.value = missing ? choice : ''
    select.value = choice
    el('scope').textContent = text(choice === 'controls' || choice === 'ocr' ? 'locateScope' : 'scope')
    el('privacy').textContent = text(choice === 'ocr' ? 'ocrNote' : 'privacy')
    const selected = modelKey(choice)
    const enabled = selected && api.fallbackAllowed(choice)
    review.hidden = !selected
    fallback.value = enabled ? 'dsh' : 'off'
    // A saved model may no longer be in the catalog. Keep revocation
    // available even if the user has not loaded the catalog yet.
    fallback.disabled = !selected || (!enabled && !canEnable(choice))
    button.disabled = loading
    button.textContent = text(loading ? 'loading' : 'load')
    const info = message(missing, choice)
    status.hidden = !info
    status.textContent = info ? text(info) : ''
    error.hidden = !unsaved
  }
  async function load() {
    if (loading || controller.signal.aborted) return
    loading = true
    failed = false
    sync()
    try {
      const list = await api.choices(controller.signal)
      if (controller.signal.aborted) return
      // Provider labels are data. Never interpret them as markup.
      const options = list.map((model) => {
        const option = root.ownerDocument.createElement('option')
        option.value = model.key
        option.textContent = model.label
        return option
      })
      group.replaceChildren(...options)
      group.hidden = options.length === 0
      models = list
    } catch {
      failed = true
    } finally {
      loading = false
      if (!controller.signal.aborted) sync()
    }
  }
  function refresh(event: Event) {
    const key = (event as StorageEvent).key
    if (key !== null && key !== choiceKey) return
    unsaved = false
    sync()
  }
  button.onclick = load
  select.onchange = () => {
    const key = select.value
    unsaved = !available(key) || !api.saveChoice(key)
    sync()
  }
  fallback.onchange = () => {
    const key = select.value
    const enable = fallback.value === 'dsh'
    unsaved =
      !modelKey(key) ||
      key !== api.readChoice() ||
      (enable ? !canEnable(key) : fallback.value !== 'off') ||
      !api.setFallback(key, enable)
    sync()
  }
  events.addEventListener?.('storage', refresh)
  return {
    translate() {
      for (const key of [
        'title',
        ...modes,
        'saved',
        'fallbackTitle',
        'off',
        'dsh',
        'reviewNote',
        'error',
      ] as const)
        el(key).textContent = text(key)
      group.label = text('models')
      sync()
    },
    dispose() {
      controller.abort()
      events.removeEventListener?.('storage', refresh)
      button.onclick = select.onchange = fallback.onchange = null
    },
  }
}
