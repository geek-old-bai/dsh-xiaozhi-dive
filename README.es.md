<p align="center"><img src="./icon.svg" width="76" height="76" alt="XiaozhiDive"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <b>Español</b>
</p>

<h1 align="center">XiaozhiDive · Asistente de voz en tiempo real para DSH</h1>

<p align="center">
  Durante una llamada con Xiaozhi, puedes corregir una tarea de <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>, consultar su progreso y dejar el siguiente paso en cola.
</p>

<p align="center">
  <code>@geek-old-bai/dsh-xiaozhi-dive</code> · <code>0.1.14</code> · TypeScript · <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#install">Instalación</a> · <a href="#usage">Primera tarea</a> · <a href="#settings">Ajustes</a> · <a href="#privacy">Privacidad</a> · <a href="#development">Desarrollo</a>
</p>

XiaozhiDive es un complemento independiente de DSH creado por [geek-old-bai](https://github.com/geek-old-bai). Incluye el cliente Xiaozhi y el **Asistente DSH** para que puedas ajustar las tareas durante una llamada.

> **¿Por dónde empiezo?** Abre una conversación en DSH y pulsa **Llamar a Xiaozhi** en el robot de la parte superior. El interruptor **Robot de Xiaozhi** situado justo encima de tu cuenta solo controla su visibilidad. El robot aparece de forma predeterminada. Para elegir otra conversación, abre **XiaozhiDive → Asistente DSH** en la barra lateral. Usa una sola llamada a la vez.

El [cliente Xiaozhi](https://github.com/geek-old-bai/dsh-xiaozhi-client) integrado se ocupa de la vinculación del dispositivo, la conexión OTA, las palabras de activación y el audio. XiaozhiDive sigue el tema de DSH y muestra qué solicitudes ha aceptado la conversación elegida.

<a id="install"></a>

## Instalación

**XiaozhiDive 0.1.14 funciona por sí solo.** Puedes instalarlo desde Git o compilarlo desde el código fuente. Aún no está disponible en npm.

### Compilar la copia local

Con Node.js 24, Git y pnpm instalados, ejecuta estos comandos desde la carpeta raíz de XiaozhiDive.

```sh
pnpm install --frozen-lockfile
pnpm run test:release
```

`pnpm install` ejecuta `prepare` automáticamente. Para volver a compilar de forma manual, ejecuta `pnpm run build`. Mantén la carpeta del proyecto en su sitio mientras uses la instalación local.

### DSH de escritorio

Abre **Complementos → Añadir complemento → Instalar complemento de terceros**. Pega la URL de Git de Dive o introduce la ruta absoluta de la carpeta raíz del proyecto compilado.

```text
https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
```

Si DSH solicita permiso para compilar, autoriza solo los complementos de Git en los que confíes. Mantén activada la opción `blockExoticSubdeps`.

### DSH Web desde la línea de comandos

Elige un comando. Ejecuta el primero desde la carpeta que contiene el proyecto compilado o usa el segundo para instalar desde Git.

```sh
dsh plugin --profile web add ./dsh-xiaozhi-dive
```

**Instalar desde Git**

```sh
dsh plugin --profile web add "git+https://github.com/geek-old-bai/dsh-xiaozhi-dive.git"
```

### Cliente independiente opcional

Si ya usas el cliente Xiaozhi 0.6.11, déjalo habilitado en el mismo perfil de DSH. Dive comparte su barra lateral y el registro de herramientas MCP. Para probar esta configuración, puedes instalar por separado la revisión del cliente indicada aquí.

```text
https://github.com/geek-old-bai/dsh-xiaozhi-client.git#e1a59c26621db3abfaeff708fa2bd782cce442ee
```

Al deshabilitar o desinstalar el cliente independiente, Dive vuelve al servicio integrado. El cambio de cliente termina la llamada en curso. Vuelve a conectarte después del cambio.

<a id="usage"></a>

## Primera tarea

### Seguir la conversación actual con el robot de escritorio

1. Al pulsar **Llamar a Xiaozhi** por primera vez, una guía explica la vinculación, el acceso al micrófono y el control del equipo. Si aún no has activado el dispositivo, pulsa **Dispositivo** para vincularlo. Elige **Continuar y conectar** y permite el acceso al micrófono cuando se te solicite. DSH pedirá permiso para controlar aplicaciones cuando la tarea lo requiera.
2. Pulsa **Activar** o di «你好小智» cuando el robot espere la palabra de activación. Pulsa **Interrumpir** para hablar durante una respuesta. Si cambias del chat A al B, la llamada continúa y las nuevas instrucciones van al B. Las tareas enviadas al A siguen en curso.
3. Pulsa **×** para ocultar el robot sin terminar la llamada. Para apagar el micrófono, pulsa el botón rojo **Colgar**. Con el robot oculto, puedes colgar justo encima de tu cuenta.

**Ventana de escritorio.** Puedes arrastrar el robot y mantenerlo visible al cambiar de aplicación. Windows usa Windows PowerShell y WPF, incluidos en el sistema. En Mac se necesitan las herramientas de línea de comandos de Xcode con Swift. Si la ventana nativa no está disponible, el robot aparece en la parte superior de DSH.

**Audio en segundo plano.** Con el cliente integrado 0.6.11, el micrófono sigue activo por defecto durante una llamada al cambiar de aplicación o de espacio en macOS o al minimizar DSH. Si el cliente independiente está activo, Dive le da prioridad. Actualiza ambos complementos a la vez. Los clientes 0.6.8 y 0.6.9 solo admiten llamadas de Dive en primer plano. En Windows o Mac, abre **Ajustes de voz → Micrófono y eco → Micrófono** en el cliente Xiaozhi. Activa **Mantener la llamada al cambiar o minimizar ventanas** y guarda los cambios. Se aplican la próxima vez que actives el micrófono. Al bloquear la pantalla, suspender el equipo o colgar, el micrófono se apaga. Si no se puede verificar el estado del escritorio, se pausa la entrada de audio.

En macOS, un error al interpretar el estado del escritorio podía dejar el micrófono en pausa. La captura se reanuda automáticamente al verificar el escritorio.

### Elegir una conversación en la barra lateral

En **Asistente DSH**, la voz se vincula a la conversación que eliges en la barra lateral. Al cambiar esa selección, se borran el borrador y el vínculo de voz.

1. Para usar la voz, vincula el dispositivo en **Xiaozhi → Dispositivo → Activación** si aún no lo has hecho. Para probar con texto, entra directamente en **Asistente DSH**.
2. Elige una conversación principal existente. Escribe «Dibuja una manzana roja» y pulsa la flecha azul hacia arriba (**Enviar a DSH**) o Ctrl/Cmd + Enter. Si hay una tarea en curso, envía una corrección inmediata o pulsa **En cola** para dejarla para el siguiente turno.
3. Activa **Vincular DSH** y pulsa **Llamar a Xiaozhi**. Si el dispositivo espera la palabra de activación, di «你好小智» y espera la señal. En **Chat original ↗** puedes ver el historial y gestionar permisos.

La interfaz sigue el idioma de DSH. Estos ejemplos usan los comandos en chino que reconocen las reglas integradas. Algunos diagnósticos también se muestran en chino.

| Di | Resultado |
| --- | --- |
| 进度如何 | Consulta el progreso y el último resumen disponible. |
| 发给 DSH，把苹果改成绿色 | Pide a DSH que cambie la manzana a verde. |
| 做完再导出 | Deja la exportación en cola hasta que termine la tarea actual. |
| 停一下 | Interrumpe la lectura y sigue escuchando. |
| 取消任务 | Solicita a DSH que cancele la tarea. |

**Interrumpir** corta la reproducción. **Detener tarea** pide cancelar el trabajo. La etiqueta desplegable identifica la herramienta en la transcripción. Para comprobar si DSH recibió la solicitud, busca su confirmación.

<a id="settings"></a>

## Ajustes

**Servicio integrado.** De forma predeterminada verás **XiaozhiDive** en la barra lateral. Configura el cliente en **Ajustes de DSH → XiaozhiDive → Servicio del cliente Xiaozhi**. El servicio integrado carece de una página de ajustes independiente.

**Cliente independiente.** Su entrada en la barra lateral está visible de forma predeterminada. Abre **Cliente Xiaozhi → Asistente DSH**. El interruptor para mostrar el cliente en la barra lateral solo aparece en este modo.

En **Ajustes de DSH → XiaozhiDive**, el robot aparece de forma predeterminada y el acceso del cuadro de mensaje se oculta. Tras actualizar, vuelve a activar el botón manualmente con **Mostrar el botón de llamada de Xiaozhi en el cuadro de mensaje**. Las ventanas que comparten el almacenamiento local sincronizan los cambios.

| Control | Al desactivarlo |
| --- | --- |
| Mostrar Xiaozhi en la barra lateral | Oculta el icono y conserva el panel abierto, el borrador y la llamada. Puedes abrir el panel desde **Ajustes → Cliente Xiaozhi**. |
| Mostrar el botón de llamada de Xiaozhi en el cuadro de mensaje | Oculta el acceso y mantiene la llamada de escritorio en curso. |
| Mostrar el robot flotante | Se sincroniza con el interruptor situado encima de tu cuenta. La llamada continúa y puedes colgar allí. |
| Usar los informes de tareas del cliente | Detiene la lectura automática y vacía la cola de avisos. Puedes seguir preguntando por el progreso de la tarea vinculada. Al reactivarlo se aplicará a la próxima llamada. |
| Preferir acciones rápidas en el equipo | El modelo de DSH planifica las acciones como de costumbre. Los permisos de las aplicaciones se mantienen. |

XiaozhiDive conserva las preferencias del cliente. Al desactivar XiaozhiDive se desvincula la conversación y el cliente recupera su interfaz habitual si sigue activo.

### Reconocimiento de ventanas

Este ajuste solo se aplica a las consultas de la ventana indicada. No afecta al dibujo, la edición, las tareas web ni las comparaciones con la imagen original.

1. **Comprobar los controles.** Di «看看 Chrome 窗口里有没有下一页按钮» para comprobar si hay un botón de página siguiente en Chrome. Dive también reconoce el botón de guardar y el cuadro de búsqueda. El ajuste predeterminado es **Solo controles, sin capturas**. Se conserva la selección guardada.
2. **Usar el modelo preferido cuando haga falta.** Pulsa **Cargar modelos de visión** y elige un modelo configurado en DSH. Para el reconocimiento local, comprueba que el servicio se ejecuta en este equipo. La lista no indica dónde se ejecuta. Dive solo solicita una captura si los controles no bastan o si la pregunta requiere una imagen.
3. **Solicitar una segunda comprobación opcional.** En **Si el modelo preferido tiene dudas**, selecciona **Revisar con el modelo de visión actual de DSH**. Solo si el modelo preferido indica expresamente que no puede confirmar el resultado, Dive envía la misma captura y pregunta una sola vez al modelo de visión actual de DSH. Este modelo puede estar en la nube. La captura no se adjunta al chat.

La opción predeterminada es **Usar solo el modelo preferido** y se restablece al cambiar de modelo. Se omite si se deniega el permiso, se agota el tiempo de espera, la respuesta no es válida o ambos modelos coinciden.

También puedes elegir **Usar el modelo actual cuando sea necesario** de forma independiente o **Analizar la captura en el chat actual de DSH** para adjuntarla a la conversación.

**Localizar controles por nombre.** Usa órdenes de voz en chino para localizar hasta 3 controles a la vez. El modo predeterminado no hace capturas.

- «定位记事本窗口里的查找按钮» pregunta dónde está el botón Buscar en el Bloc de notas.
- «持续观察 Chrome 窗口里的下一页按钮是否出现» pide comprobar si aparece el botón Página siguiente en Chrome. Solo si lo pides expresamente, Dive repite la comprobación hasta un total de 3 veces a intervalos de 500 ms. Se detiene si no puede confirmar que sigue en la misma ventana. Añade «，最多 5 秒» para indicar un límite de 1 a 10 segundos enteros, incluida la espera de permisos. La comprobación termina al encontrar el objetivo.

Con **Controles y OCR local si hace falta**, Dive solo captura la ventana autorizada en DSH si no encuentra un control o desconoce su posición. Usa el reconocimiento de texto de Windows o macOS. Solo este modo permite capturas durante las comprobaciones repetidas. Dive no envía la imagen automáticamente a ningún modelo. Conserva en caché la referencia a la imagen y las posiciones durante un máximo de 8 segundos dentro de la tarea. DSH puede conservar las capturas adjuntas.

## Acciones de escritorio y tiempos

**Preferir acciones rápidas en el equipo** está activado de forma predeterminada. XiaozhiDive puede elegir en el equipo los pasos para abrir la Calculadora y algunas otras aplicaciones del sistema. El modelo de DSH planifica las tareas web complejas. DSH gestiona los permisos y la ejecución de las herramientas en ambos modos.

**Acciones rápidas con órdenes de voz en chino**

- «在记事本窗口点击查找按钮» hace clic en Buscar en el Bloc de notas.
- «在 Chrome 窗口向下滚动两次，然后点击下一页按钮» baja dos veces en Chrome y pulsa Página siguiente. Los navegadores compatibles de Windows y macOS admiten hasta 3 desplazamientos seguidos de 1 clic por solicitud. En Mac cada paso desplaza 4 líneas. Dive solo continúa si al menos dos elementos visibles de la misma ventana se mueven la misma distancia en el sentido indicado.
- «打开百度» abre la página de inicio de Baidu. «打开小红书搜索小熊» busca «小熊» en Xiaohongshu. El modo rápido permite abrir las páginas de inicio y hacer búsquedas sencillas en Baidu, Xiaohongshu y Bilibili. Dive necesita identificar una única ventana de Chrome o Edge ya abierta. Solo introduce la dirección de un sitio predefinido si la barra de direcciones de la pestaña nueva está vacía, tiene el foco y permite escribir. Comprueba el destino y no repite la acción automáticamente si el resultado es incierto.

El clic rápido requiere un único control habilitado que coincida y figure en la lista de permitidos. Dive nunca hace clic en coordenadas de OCR. El informe distingue entre el envío de la acción y la detección de un cambio en pantalla.

Las órdenes claras, como «Open Paint», omiten la clasificación con el modelo. Las tareas independientes esperan en la cola. Durante los 90 segundos posteriores a una respuesta de la herramienta del navegador, puedes decir «Scroll down» en la misma llamada. Tras una búsqueda, si la última respuesta de la página sigue vigente, puedes decir «打开第一个» (abrir el primer resultado) o «点下一页» (pulsar Página siguiente). Si cambias de ventana, conversación o tarea, vuelve a indicar el destino. En Windows, el modelo de DSH también puede desplazar una vez un documento identificado sin ambigüedad y comprobar el cambio.

En los ajustes de XiaozhiDive puedes consultar la mediana y el P95 o borrar los datos. El tiempo de las herramientas de CUA cuenta una sola vez los intervalos de llamadas simultáneas. El tiempo de transmisión del modelo suma los intervalos entre el primer bloque y el último de cada respuesta, sin la espera del primer bloque. La ejecución incluye la espera de tu respuesta y excluye la cola. Solo se guardan en el equipo las duraciones y los indicadores de resultado de las últimas 50 muestras.

Durante una tarea puedes preguntar «画的是什么动物» (qué animal se está dibujando) o «上一轮的结果是什么» (cuál fue el resultado anterior). Dive lee un resumen verificado del progreso actual o del turno inmediatamente anterior de la misma sesión, sin encolar otra tarea ni capturar la pantalla.

Si SenseVoice está disponible en modo automático o SenseVoice, Dive puede comprobar localmente una transcripción parcial de dibujo. Espera a que se estabilice el texto de Xiaozhi antes de actuar.

<a id="privacy"></a>

## Privacidad

- La llamada envía el audio al servicio Xiaozhi elegido. Al vincular una conversación, su modelo puede recibir nuevas transcripciones y resúmenes filtrados, incluso si se ejecuta en la nube. DSH guarda los mensajes enviados.
- La herramienta de solo lectura `dsh_task_report` puede incluir conversaciones en segundo plano. En llamadas oficiales, el cliente lee los resúmenes localmente de forma predeterminada. Un servidor propio podría guardar los resúmenes enviados para su lectura.
- La consulta independiente envía la captura y la pregunta actual al proveedor elegido, que puede estar en la nube. Omite el historial del chat y solo admite conclusiones predefinidas. Xiaozhi recibe una conclusión en texto.
- DSH gestiona el acceso a las aplicaciones y puede conservar las capturas adjuntas y los registros de herramientas. Si el modelo principal solo admite texto, DSH puede impedir la captura aunque elijas otro modelo de visión. Si cambia la ventana o la imagen no permite confirmar el cambio, comprueba el resultado en DSH.
- Si activas la reconexión al recibir informes, un informe nuevo puede volver a activar el micrófono tras un corte o un tiempo de espera por inactividad. Cuelga manualmente para mantener la desconexión.

<a id="development"></a>

## Desarrollo

Coloca el [código fuente del cliente Xiaozhi 0.6.11](https://github.com/geek-old-bai/dsh-xiaozhi-client) en la carpeta contigua `../dsh-xiaozhi-client`. Ejecuta estos comandos desde la raíz de XiaozhiDive.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run dev
pnpm test
```

Instala `.local/development` mediante su ruta absoluta en un perfil de prueba separado. La versión de desarrollo integra el código de la carpeta contigua y solo registra Dive. Si modificas el cliente, vuelve a ejecutar `pnpm run dev`. Para probar el uso compartido, habilita también el cliente independiente en ese perfil. Las pruebas automáticas simulan llamadas, conversaciones y capturas.

[Guía de extensiones en chino](docs/developers.md) · [API de TypeScript](types/api.d.ts)

## Licencia

La licencia MIT se aplica al código original de XiaozhiDive. Los materiales, las bibliotecas y los modelos de terceros conservan sus respectivas licencias.

Copyright (c) 2026 geek-old-bai · [MIT](LICENSE) · [Avisos de terceros](THIRD_PARTY_NOTICES.md)

[Repositorio en GitHub](https://github.com/geek-old-bai/dsh-xiaozhi-dive)
