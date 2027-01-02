<p align="center"><img src="./icon.svg" width="76" height="76" alt="XiaozhiDive"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <b>Español</b>
</p>

<h1 align="center">XiaozhiDive · Asistente de voz en tiempo real para DSH</h1>

<p align="center">
  Durante una llamada con Xiaozhi, puedes corregir una tarea de <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>, consultar su progreso y dejar el siguiente paso en cola.
</p>

<p align="center">
  <code>@geek-old-bai/dsh-xiaozhi-dive</code> · <code>0.1.11</code> · TypeScript · <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#install">Instalación</a> · <a href="#usage">Primera tarea</a> · <a href="#settings">Ajustes</a> · <a href="#privacy">Privacidad</a> · <a href="#development">Desarrollo</a>
</p>

XiaozhiDive es un complemento independiente de DSH creado por [geek-old-bai](https://github.com/geek-old-bai). Añade el **Asistente DSH** al cliente Xiaozhi para que puedas ajustar tus tareas durante una llamada.

> **¿Por dónde empiezo?** Abre **Cliente Xiaozhi → Asistente DSH** en la barra lateral para elegir una conversación. Si ya estás en el chat que buscas, pulsa **Llamar a Xiaozhi** junto al cuadro de mensaje. Usa una sola llamada a la vez.

XiaozhiDive sigue el tema de DSH y amplía el [cliente Xiaozhi](https://github.com/geek-old-bai/dsh-xiaozhi-client). El cliente se ocupa de la activación del dispositivo, la conexión OTA, las palabras de activación y el audio. XiaozhiDive dirige tus instrucciones a DSH y muestra qué solicitudes ha aceptado.

<a id="install"></a>

## Instalación

**XiaozhiDive 0.1.11 se instala como complemento independiente desde Git.** Utiliza el cliente Xiaozhi del mismo perfil de DSH. Esta versión está disponible en GitHub y aún no se ha publicado en npm.

### DSH de escritorio

Abre **Complementos → Añadir complemento → Instalar complemento de terceros**. Pega cada URL de Git por separado.

**1. Instala y habilita el cliente Xiaozhi 0.6.9.** Omite este paso si ya está habilitado. Los dispositivos vinculados conservan su activación.

```text
https://github.com/geek-old-bai/dsh-xiaozhi-client.git#11be46ee8f9f28c54c6dd0ed193672c25fc95e8c
```

**2. Instala y habilita XiaozhiDive en el mismo perfil.**

```text
https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
```

Si DSH solicita permiso para compilar, autoriza solo los complementos de Git en los que confíes. Mantén activada la opción `blockExoticSubdeps`.

### DSH Web desde la línea de comandos

Instala ambos complementos en el perfil `web` con un solo comando.

```sh
dsh plugin --profile web add "git+https://github.com/geek-old-bai/dsh-xiaozhi-client.git#11be46ee8f9f28c54c6dd0ed193672c25fc95e8c" "git+https://github.com/geek-old-bai/dsh-xiaozhi-dive.git"
```

### Compilar XiaozhiDive desde el código fuente (opcional)

Habilita primero el cliente en el perfil de destino. Con Node.js 24, Git y pnpm instalados, ejecuta estos comandos. Si ya tienes el código fuente, abre la carpeta raíz de XiaozhiDive y omite las dos primeras líneas.

```sh
git clone https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
cd dsh-xiaozhi-dive
pnpm install --frozen-lockfile
pnpm run test:release
```

`pnpm install` ejecuta `prepare` automáticamente. Para volver a compilar manualmente, ejecuta `pnpm run build`. En el instalador de complementos de DSH, introduce la ruta absoluta de la carpeta raíz del proyecto compilado y mantenla en esa ubicación.

<a id="usage"></a>

## Primera tarea

1. Para usar la voz, vincula el dispositivo en **Xiaozhi → Dispositivo → Activación** si aún no lo has hecho. Para probar con texto, entra directamente en **Asistente DSH**.
2. Elige una conversación principal existente. Escribe «Dibuja una manzana roja» y pulsa la flecha azul hacia arriba (**Enviar a DSH**) o Ctrl/Cmd + Enter. Si hay una tarea en curso, envía una corrección inmediata o pulsa **En cola** para dejarla para el siguiente turno.
3. Activa **Vincular DSH** y pulsa **Llamar a Xiaozhi**. Si el dispositivo espera la palabra de activación, di «你好小智» y espera la señal. En **Chat original ↗** puedes ver el historial y gestionar permisos. Al cambiar de conversación se borra el borrador y se desvincula la voz.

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

Los cinco controles de **Ajustes de DSH → XiaozhiDive** están activados de forma predeterminada. Las ventanas que comparten el almacenamiento local sincronizan los cambios.

| Control | Al desactivarlo |
| --- | --- |
| Mostrar Xiaozhi en la barra lateral | Oculta el icono y conserva el panel abierto, el borrador y la llamada. Puedes abrir el panel desde **Ajustes → Cliente Xiaozhi**. |
| Mostrar el botón de llamada de Xiaozhi en el cuadro de mensaje | Oculta el acceso cuando no hay llamada. Durante la llamada puedes seguir colgando. |
| Mostrar el robot flotante | Oculta el robot y conserva un control compacto para las llamadas en segundo plano. |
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
- «持续观察 Chrome 窗口里的下一页按钮是否出现» pide comprobar si aparece el botón Página siguiente en Chrome. Solo si lo pides expresamente, Dive repite la comprobación hasta un total de 3 veces a intervalos de 500 ms. Se detiene si no puede confirmar que sigue en la misma ventana.

Con **Controles y OCR local si hace falta**, Dive solo captura la ventana autorizada en DSH si no encuentra un control o desconoce su posición. Usa el reconocimiento de texto de Windows o macOS. Solo este modo permite capturas durante las comprobaciones repetidas. Dive no envía la imagen automáticamente a ningún modelo. Conserva en caché la referencia a la imagen y las posiciones durante un máximo de 8 segundos dentro de la tarea. DSH puede conservar las capturas adjuntas.

## Acciones de escritorio y tiempos

**Preferir acciones rápidas en el equipo** está activado de forma predeterminada. En sistemas compatibles, XiaozhiDive puede elegir los pasos en el equipo para abrir la Calculadora y algunas otras aplicaciones del sistema. Para tareas web, puede cargar de antemano las reglas de DSH para controlar el equipo. El modelo de DSH sigue planificando la navegación y otras acciones complejas. DSH gestiona los permisos y la ejecución de las herramientas en ambos modos.

**Acciones rápidas con órdenes de voz en chino**

- «在记事本窗口点击查找按钮» pide hacer clic en Buscar en el Bloc de notas. En macOS el modo rápido solo permite pulsar botones y enlaces.
- «在 Chrome 窗口向下滚动两次，然后点击下一页按钮» pide bajar dos veces en Chrome y pulsar Página siguiente. En un navegador de Windows se admiten hasta 3 desplazamientos seguidos de 1 clic por solicitud.

El clic rápido requiere un único control habilitado que coincida y figure en la lista de permitidos. Dive nunca hace clic en coordenadas de OCR. El informe distingue entre el envío de la acción y la detección de un cambio en pantalla.

Las órdenes claras, como «Open Paint», omiten la clasificación con el modelo. Las tareas independientes esperan en la cola. Tras recibir un resultado del navegador, puedes decir «Scroll down» en la misma llamada durante 90 segundos. En Windows, DSH puede desplazar una vez un documento identificado sin ambigüedad y comprobar el cambio.

En los ajustes de XiaozhiDive puedes consultar la mediana y el P95 o borrar los datos. Solo se guardan en el equipo las duraciones y los indicadores de resultado de las últimas 50 muestras. La ejecución incluye la espera de tu respuesta y excluye la cola.

<a id="privacy"></a>

## Privacidad

- La llamada envía el audio al servicio Xiaozhi elegido. Al vincular una conversación, su modelo puede recibir nuevas transcripciones y resúmenes filtrados, incluso si se ejecuta en la nube. DSH guarda los mensajes enviados.
- La herramienta de solo lectura `dsh_task_report` puede incluir conversaciones en segundo plano. En llamadas oficiales, el cliente lee los resúmenes localmente de forma predeterminada. Un servidor propio podría guardar los resúmenes enviados para su lectura.
- La consulta independiente envía la captura y la pregunta actual al proveedor elegido, que puede estar en la nube. Omite el historial del chat y solo admite conclusiones predefinidas. Xiaozhi recibe una conclusión en texto.
- DSH gestiona el acceso a las aplicaciones y puede conservar las capturas adjuntas y los registros de herramientas. Si el modelo principal solo admite texto, DSH puede impedir la captura aunque elijas otro modelo de visión. Si cambia la ventana o la imagen no permite confirmar el cambio, comprueba el resultado en DSH.
- Si activas la reconexión al recibir informes, un informe nuevo puede volver a activar el micrófono tras un corte o un tiempo de espera por inactividad. Cuelga manualmente para mantener la desconexión.

<a id="development"></a>

## Desarrollo

Compila el [cliente Xiaozhi 0.6.9](https://github.com/geek-old-bai/dsh-xiaozhi-client) en la carpeta contigua `../dsh-xiaozhi-client`. Vuelve a la raíz de XiaozhiDive y ejecuta estos comandos.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run dev
pnpm test
```

Usa la ruta absoluta de `.local/development` solo en un perfil de prueba independiente en el que no esté instalado ninguno de los dos complementos. La versión de desarrollo enlaza el cliente de la carpeta contigua y registra ambos complementos automáticamente. Tras modificar el cliente, vuelve a compilar ambos proyectos. Las pruebas simulan llamadas, conversaciones y capturas. Comprueba el funcionamiento en un dispositivo real por separado.

## Licencia

La licencia MIT se aplica al código original de XiaozhiDive. Los materiales, las bibliotecas y los modelos de terceros conservan sus respectivas licencias.

Copyright (c) 2026 geek-old-bai · [MIT](LICENSE) · [Avisos de terceros](THIRD_PARTY_NOTICES.md)

[Repositorio en GitHub](https://github.com/geek-old-bai/dsh-xiaozhi-dive)
