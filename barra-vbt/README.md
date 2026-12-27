# BARRA VBT

Aplicación web para analizar sentadilla, press de banca y peso muerto desde un video de perfil. Para sentadilla también admite tomas a ¾ trasero. Funciona con HTML, CSS y JavaScript sin dependencias externas.

## Idioma

Elegí **Español** o **English** en **Ajustes** (arriba a la derecha) o en la barra superior de la vista integrada. La app arranca en inglés y recuerda la elección en este navegador. Los enlaces con `?lang=es` o `?lang=en` cambian el idioma de esa visita sin modificar la preferencia guardada. En la vista integrada, el idioma se conserva solo mientras está abierto el iframe. Los dos idiomas están disponibles sin conexión en la PWA.

Cambiar de idioma conserva el video, las marcas, las repeticiones revisadas, la sesión y la selección de Hevy. El CSV de análisis usa los encabezados y decimales del idioma elegido. Los respaldos, los identificadores del protocolo y el formato del CSV de sesiones se mantienen compatibles.

## Ejecutar

Desde la raíz del repositorio, con Python 3 instalado, ejecutá

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory barra-vbt
```

En Windows también podés usar `py` en lugar de `python`. Abrí [BARRA](http://127.0.0.1:8000/) y elegí **Analizar ejemplo**. El ejemplo de sentadilla contiene dos subidas de 50 cm en 1 y 1,4 segundos. Deberías ver velocidades medias cercanas a 0,50 y 0,36 m/s.

## Analizar una serie

1. Filmá de perfil con cámara fija, sin cámara lenta y con el disco entero visible.
2. Elegí **Sentadilla**, **Banca** o **Peso muerto** y tocá **Elegir video**. Si querés probar sin filmar, tocá **Analizar ejemplo**.
3. Para sentadilla, elegí el ángulo después de cargar el video. Buscá el cuadro previo a la primera repetición. Si necesitás acortar el clip, abrí **Recortar y previsualizar**. BARRA busca el disco en el cuadro elegido. Si señala varios, tocá el que vas a seguir. Arrastrá el centro para mover el contorno o el borde para cambiar su tamaño. Indicá el diámetro real y la carga total de la barra.
4. Confirmá el diámetro para analizar. Tocá la fila de una repetición y comprobá que la cruz siga el centro del disco. **Recorrido y datos** muestra el gráfico, la tabla y las métricas adicionales. Si hay repeticiones dudosas, se abre automáticamente. Revisalas antes de guardar o exportar el CSV.
5. Usá **Ajustar video** para corregir el diámetro o recalibrar. Para guardar un video propio sin vínculo con Hevy, revisá la carga, completá el RPE si querés y tocá **Guardar serie**. Con una sesión activa, **Guardar en** permite elegir el destino.

### Corregir el disco

La detección se hace en el dispositivo, antes de analizar. Si el primer intento falla, BARRA vuelve a buscar en el mismo cuadro con las sombras aclaradas. Solo estima el contorno en píxeles. Verificá el diámetro en centímetros, que empieza en 45 cm. Una escala incorrecta altera las velocidades. Si el disco está tapado, cortado o se confunde con otro objeto, elegí un cuadro más claro. Cada cambio de cuadro antes del análisis vuelve a buscar el disco.

Si no aparece una sugerencia, probá otro cuadro o tocá el borde superior y después el inferior del disco. En los tres ejercicios, **Detectar disco** está debajo de la línea de tiempo mientras calibrás. Vuelve a buscar el contorno en el cuadro actual y reemplaza el inicio si ya habías marcado uno. La búsqueda automática no mueve los límites del recorte. También podés elegir **Marcar a mano** para descartar una sugerencia. En sentadilla a tres cuartos, marcá además un lateral a media altura.

Con el video enfocado, Enter permite elegir entre candidatos. Usá las flechas para mover el centro y las teclas + y - para ajustar el tamaño. En la vista trasera, las teclas [ y ] cambian el ancho.

**Analizar ejemplo** conserva la calibración predefinida. Para probar la detección, abrí uno de los MP4 de este directorio con **Elegir video**. Las pruebas automáticas usan clips sintéticos. Queda validar en teléfonos con videos reales, distintos fondos e iluminación.

## Objetivos por ejercicio

En **Ajustes → Objetivos**, elegí **Sentadilla**, **Banca** o **Peso muerto**. Completá la velocidad objetivo, el límite de pérdida o tu 1RM. Dejá en blanco lo que no uses. Los cambios se guardan automáticamente en este navegador.

Podés configurar varios ejercicios sin cambiar el video abierto. Las dos tomas de sentadilla comparten los objetivos, el 1RM y la velocidad personal a 1RM. Si antes usabas valores distintos, BARRA toma los de perfil y completa los campos vacíos con los de la toma a ¾ trasero. Después de editar los objetivos, los campos que borres quedan vacíos.

## Análisis avanzado

En la interfaz 1.18.0, **Ajustes → Análisis avanzado** habilita las tres herramientas de la 1.17.0. La preferencia empieza desactivada y se recuerda en el navegador. Las series guardadas con la opción apagada conservan sus métricas, pero no agregan una trayectoria para usar como referencia de Ghost Rep. Las referencias anteriores siguen disponibles al reactivar la opción.

Para probar las tres herramientas juntas, elegí **Peso muerto → Series de Hevy → Probar demo**, seleccioná la serie de **180 kg × 2** y tocá **Cargar video de prueba**. En el segundo tirón simulado la barra se frena aproximadamente a media altura y vuelve a acelerar. Los dos tirones recorren 55 cm en 1,10 s y 1,50 s.

- **Ghost Rep**. Elegí la repetición del video y la referencia. Tocá **Ver comparación** para superponer el disco celeste sobre la subida. Ambas trayectorias arrancan en el mismo punto y avanzan al mismo ritmo de reproducción. Si la referencia termina antes, el disco celeste queda en su posición final. Las diferencias de velocidad media y tiempo se calculan como video menos referencia.
- **Sticking Point**. Tocá el resultado de una repetición para ir al cuadro marcado en naranja. La altura se mide desde el comienzo de la subida y el tiempo desde el inicio del video. Es una estimación 2D del mínimo de velocidad entre una desaceleración y una recuperación. El detector suaviza la señal en ventanas de 200 ms, busca entre el 10 y el 90 % del recorrido y descarta señales cortas, con pérdida de seguimiento o sin recuperación clara. Falta validarlo con levantamientos reales.
- **Coach Card**. Abrí **Ver tarjeta** para revisar las subidas, velocidades medias y pérdida final de las repeticiones confirmadas. Descargá el PNG o tocá **Compartir tarjeta** si el navegador admite compartir archivos. La tarjeta identifica las simulaciones y los análisis parciales. Incluye la carga manual cuando está disponible y omite la carga de series vinculadas, los datos de Hevy y las imágenes del video.

Para comparar con **Mejor local**, guardá el análisis con **Sesión y perfil** o **Solo sesión**. En un video propio sin vínculo con Hevy, ingresá la misma carga y elegí la misma variación, ejercicio y vista. La referencia es la repetición incluida más rápida con una trayectoria válida en otra serie guardada. Las sesiones nuevas y sus respaldos guardan coordenadas relativas en centímetros a 30 Hz. Las series antiguas sin trayectoria y los resúmenes de **Solo perfil** siguen disponibles para consultar sus métricas.

## Sesiones y perfil local

1. Tocá **Crear sesión** antes de entrenar o desde el resultado del primer video. Podés cargar una fecha anterior, título y notas. El reloj muestra la sesión activa y la cantidad de series. La app ofrece reanudarla o terminarla antes de crear otra.
2. Tras revisar la detección, ingresá la carga, el RPE opcional y el destino. **Sesión y perfil** guarda una única serie vinculada. **Solo sesión** deja la medición fuera del perfil de velocidad. **Solo perfil** mantiene el flujo individual. Una serie de ejemplo o parcial no se puede guardar.
3. Con una sesión activa, elegí la variación y si agregás una serie o iniciás otro bloque. Para volver a medir una serie elegí **Reemplazar**. La app pide confirmación y conserva la posición y el vínculo con el perfil. Deben coincidir ejercicio, variación y ángulo.
4. Tocá **Ver historial** y filtrá por fechas, ejercicio o variación. Podés reabrir sesiones, corregir carga, RPE o notas, excluir y recuperar repeticiones y borrar una serie o sesión previa confirmación. Los resúmenes viejos se pueden asignar a la sesión activa sin inventar repeticiones. Solo suman volumen si tienen un conteo.
5. **Comparar** calcula diferencias de volumen y mejor media entre grupos con igual ejercicio, variación, vista y carga. Los grupos sin pareja se muestran aparte. **Exportar sesiones CSV** conserva los identificadores y las repeticiones individuales.

Si falla la escritura, revisá los guardados pendientes antes de volver a analizar el video. Al reintentar se conserva el identificador de la revisión. El historial y las repeticiones se guardan en IndexedDB. El perfil local y las operaciones pendientes se recuperan en el mismo navegador y origen. La vista integrada para terceros no accede al historial de sesiones.

## Series de Hevy

Abrí **Series de Hevy → Conectar Hevy**. Si ya cargaste un video, elegí **Autorizar en otra pestaña** y volvé a la pestaña original para retomar el video, la calibración y los resultados. Si la conexión no aparece al volver, tocá **Comprobar autorización**. Si cancelaste o falló, podés reintentar o seguir con la carga manual. El video y el análisis en curso quedan en memoria en la pestaña original. Si el navegador la recarga al volver, conectá Hevy antes de cargar el video.

Para usar una cuenta hace falta el [servidor opcional](../hevy-server/README.md). **Probar demo** permite [probar los tres movimientos](../README.md#series-de-hevy) incluso sin red después de instalar la PWA.

Pedí los entrenamientos y elegí el ejercicio y la serie. En una sesión mixta aparecen todos los movimientos compatibles. El análisis se adapta al elegir la serie y al cambiar de pestaña se quita el vínculo anterior. La fecha, el ejercicio y la posición ayudan a distinguir series de igual carga.

- **Sentadilla** admite la barra libre, variantes con pausa, frontal, sumo y de arranque. Filmá de perfil o a ¾ trasero. Calibrá después de salir del rack.
- **Banca** admite variantes como agarre cerrado, inclinada y Spoto. Calibrá de perfil.
- **Peso muerto** incluye convencional y sumo. Filmá de perfil y revisá el contorno del disco con la barra en el piso. El detector necesita que cada tirón parta del suelo.

El selector usa identificadores de Hevy y nombres en español e inglés. Para variantes que no aparecen podés ingresar la carga a mano. Se excluyen variantes como peso muerto rumano, ejercicios con mancuernas y máquinas.

La carga sugerida en kg se puede editar. Se muestran por separado las repeticiones registradas, las confirmadas y las dudosas. El vínculo es temporal. El video se procesa localmente. La app no modifica Hevy ni guarda la serie vinculada en el historial. El CSV de la revisión omite carga, potencia, volumen e intensidad mientras haya vínculo. **Quitar vínculo** recupera la carga manual anterior del mismo clip. **Desconectar** descarta los datos de la cuenta y cierra la sesión del servidor cuando hay conexión.

## Sentadilla a ¾ trasero

Elegí **Sentadilla → ¾ trasero**. Filmá en diagonal desde atrás, de cualquiera de los dos lados, con la cámara fija y nivelada a media altura del recorrido. Evitá la vista totalmente posterior. Calibrá cuando ya saliste del rack, justo antes de bajar. Usá un disco grande de diámetro conocido, incluso si tiene otro más chico delante.

Para calibrar a mano, marcá el punto más alto y el más bajo de esa cara, y luego el borde izquierdo o derecho a media altura. El diámetro vertical da la escala y el tercer punto determina el ancho de la región elíptica de seguimiento. Revisá que el óvalo acompañe al disco durante toda la serie. El ejemplo simula el acortamiento horizontal del disco.

El seguimiento combina la imagen anterior con referencias tomadas a distintas alturas. Para excluir la salida del rack se requiere una bajada previa. El análisis busca el primer máximo local cercano al bloqueo para excluir pequeños rebotes.

La medición es una aproximación 2D con escala fija. Los cambios de distancia a la cámara, la inclinación y las oclusiones pueden afectar los resultados. El historial de mediciones se conserva por ángulo. El CSV incluye la columna Angulo.

## Mediciones y límites

La app analiza hasta 90 segundos a 30 muestras por segundo. Calcula la velocidad media vertical de subida, el pico en ventanas de 0,1 s y la pérdida respecto a la mejor media hasta cada repetición. La potencia aproxima el trabajo contra la gravedad por unidad de tiempo de la barra cargada. El RPE se ingresa manualmente.

El perfil usa la mejor velocidad por carga. El 1RM estimado requiere al menos tres cargas distintas, un ajuste lineal suficiente y la velocidad personal a 1RM. Es una estimación orientativa. El seguimiento aún no se validó contra un encoder en levantamientos reales.

El video se procesa en el dispositivo. Los perfiles y el historial se guardan en el navegador para cada origen. Al ejecutar la app localmente, el historial de la versión alojada queda separado.

## Instalación y uso sin conexión (PWA)

La app es una Progressive Web App instalable. La primera vez necesita conexión para descargar el *shell*; después funciona sin red.

### Instalar en Android (Chrome)

BARRA funciona como PWA: no hay que descargar un APK ni usar Play Store. Se necesita conexión únicamente para la primera instalación y para recibir actualizaciones.

**1. Obtener una URL HTTPS**

Si BARRA ya está alojada, usá su URL HTTPS. Si todavía no está publicada, podés servir la carpeta `barra-vbt/` desde un hosting estático HTTPS autorizado.

Para la versión estática publicá únicamente el contenido de `barra-vbt/` desde un hosting HTTPS o como artefacto de GitHub Pages. No expongas la raíz del repositorio, las variables de entorno ni el servidor de cuentas. La integración con cuentas reales requiere [configurar el servidor de Hevy](../hevy-server/README.md) y un proxy HTTPS en el mismo origen.

Verificá la URL antes de instalar. Abrí la aplicación servida por HTTPS. La vista de código, `file://` y el acceso por HTTP a la IP de otra computadora no permiten preparar la PWA. Para hacer pruebas en el mismo dispositivo podés usar `localhost` o `127.0.0.1`.

**2. Instalar desde el teléfono**

1. En Chrome actualizado, abrí la URL HTTPS de BARRA con conexión.
2. Tocá **Instalar app** en **Ajustes**. Si no aparece, tocá el menú de Chrome (⋮) → **Agregar a pantalla de inicio** → **Instalar** o **Instalar aplicación**. El texto puede variar con la versión de Chrome.
3. Confirmá y buscá el ícono BARRA en la pantalla de inicio o en el lanzador de aplicaciones.
4. En **Ajustes**, esperá el estado **Listo sin conexión**. Aparece recién cuando el service worker controla la página y todos los archivos necesarios están en caché. Si quedó incompleto, abrí nuevamente con conexión y esperá a que termine.

**3. Comprobar que funciona en el gimnasio sin internet**

1. Con BARRA lista sin conexión, activá modo avión, cerrá la app y volvé a abrirla desde el ícono.
2. Tocá **Analizar ejemplo**. Después probá un archivo de video guardado localmente, calibrá el disco, analizá y guardá una serie.
3. Cerrá y reabrí BARRA; verificá que tu historial siga disponible. Volvé a habilitar conexión para futuras actualizaciones.

Si el archivo está sólo en Google Photos u otra nube, descargalo al almacenamiento del teléfono antes de entrenar sin señal. Si el teléfono no puede decodificar el formato, probá un MP4 H.264. El perfil y la caché pertenecen al origen web y al navegador; borrar sus datos puede eliminar el historial. Usá **Crear respaldo** periódicamente.

Si Chrome sólo ofrece crear un acceso directo o BARRA no muestra **Listo sin conexión**, comprobá que estás en la URL HTTPS de la app y que terminaste la descarga inicial. La compatibilidad real en Galaxy S26 y otros dispositivos requiere las pruebas de aceptación indicadas más abajo.

Referencias: [Instalar aplicaciones web en Chrome para Android](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=es) · [Configurar el origen de publicación de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

### Instalar en iOS (Safari)

Tocá **Compartir → Agregar a pantalla de inicio**. iOS no muestra botón de instalación propio; el ícono y el modo pantalla completa se resuelven desde el manifest. Esperá **Listo sin conexión** antes de hacer la prueba offline.

### Qué se guarda y qué no

El service worker precachea la versión del *shell* (HTML, JS, CSS, manifest, íconos y los tres videos sintéticos). Los videos que elegís, los cuadros decodificados, las URLs `blob:` y las exportaciones CSV quedan fuera de la caché y nunca se persisten por defecto. La ruta de embed (`/embed/`) no se cachea ni recibe el fallback de navegación.

### Respaldo y restauración

Los botones **Crear respaldo** y **Restaurar respaldo** de **Ajustes** exportan e importan los perfiles, sesiones, bloques, series y repeticiones como un JSON versionado. La importación también admite perfiles de la versión 1. La restauración valida el formato antes de escribir y, si hay claves existentes, pide confirmación antes de reemplazarlas. Sirve para pasar el historial entre dispositivos o contextos de almacenamiento.

### Actualizaciones

Una actualización se descarga en segundo plano y queda en espera mientras haya un video abierto, incluso después de exportar los resultados. Si el botón de Ajustes está resaltado en verde, guardá lo que necesites, tocá **Cambiar video** y después **Ajustes > Actualizar**. Volvé a abrir el archivo y elegí el inicio de la serie. Si algo falla, la versión anterior sigue disponible sin conexión.

### Notas de despliegue y dispositivos

- Requiere **HTTPS** (o `localhost`) para el service worker y la instalación.
- La instalación y las actualizaciones necesitan conexión; el arranque en frío posterior no.
- Decodificá y verificá el códec en el dispositivo objetivo: H.264 en MP4 es la apuesta segura; los registros HEVC/HDR de teléfono pueden no reproducir y la app avisa y permite elegir otro archivo.
- Pendiente de validar en dispositivo físico (Galaxy S26 de referencia y un iPhone): arranque en frío tras matar la app y tras reinicio, modo avión, pantalla bloqueada durante un análisis, cuota de almacenamiento insuficiente y los tres análisis consecutivos sin crash.

## Pruebas

Desde `barra-vbt/` usá Node.js 22 o más reciente. Las pruebas de video requieren FFmpeg.

- `node test-ghost.cjs`, `node test-sticking.cjs` y `node test-coach.cjs` cubren las tres herramientas de revisión. La prueba móvil también verifica el historial local, la descarga de PNG y la navegación al punto de desaceleración sin conexión.
- `node test-sessions.cjs` cubre operaciones, migraciones y respaldos. Para probar la interfaz con IndexedDB real, ejecutá `node test-session-ui.cjs` con Playwright disponible para Node y Chromium instalado. La variable `CHROME_PATH` permite indicar el ejecutable.
- `node test-bench.cjs` y `node test-bench-demo.cjs` cubren la segmentación y el seguimiento sobre píxeles.
- `node test-disc.cjs` verifica la calibración de los tres ejercicios, la vista trasera, dos discos, ruido y cuadros sin disco. Requiere FFmpeg.
- `node test-deadlift.cjs` prueba el seguimiento del disco, el despegue, las pausas, la vuelta al piso y los motivos de revisión.
- `node test-hevy.cjs` verifica el selector sin servidor ni cuenta. La [prueba móvil](../docs/hevy-labs/README.md#prueba-automatizada-en-chrome) incluye el servidor y un proveedor simulado.
- `node test-embed.cjs` y `node test-release.cjs` verifican el flujo integrado y la versión de la PWA.

- `node test.cjs` (con Node.js y FFmpeg): comprueba ambas vistas con el video simulado y el filtro de salida del rack.
- `node test-pwa.cjs`: verifica la política de caché, el manifest, el respaldo/restauración y el service worker, sin navegador.

## Peso muerto de perfil

Elegí **Peso muerto** antes de analizar. Filmá de costado con la cámara fija. Revisá el contorno del disco con la barra apoyada en el piso y confirmá el diámetro. Si cambiaste de ejercicio, volvé a analizar para aplicar el seguimiento correspondiente.

El seguimiento usa una referencia del disco por altura. El movimiento horizontal previo al despegue queda fuera del tiempo de subida. La app agrupa las pausas hasta que el disco vuelve al piso y mide desde el despegue hasta el punto más alto. El recorrido mínimo es de 14 cm.

Revisá los tramos naranjas antes de confirmarlos. La app pide revisión si pierde el seguimiento, detecta una caída de más de 5 cm durante la subida o el disco no permanece al menos 250 ms a menos de 1,8 cm del máximo. La estabilidad del disco solo aproxima el bloqueo. Para juzgar la extensión de rodillas y cadera, mirá el video. Los intentos pendientes quedan fuera de las métricas.

## Banca de perfil y revisión

Marcá el inicio y después el fin para acotar la serie. Al volver al inicio, revisá el contorno del disco y usá **Previsualizar 1 s**. Comprobá el diámetro real en cm en el botón de análisis. Al tocarlo confirmás esa escala. Si el seguimiento se pierde, usá **Remarcar centro y continuar** y tocá el centro en el cuadro indicado.

La detección busca un descenso, una pausa opcional y una subida de al menos 8 cm hasta el primer bloqueo. Una subida sin descenso visible, una reversión, una pérdida de seguimiento o un final sin bloqueo requieren revisión. Los tramos naranjas quedan fuera de las métricas, del historial y de ambos CSV hasta confirmarlos. Solo las repeticiones válidas que excluiste se pueden recuperar desde el historial.

El seguimiento usa distintas zonas de la cara del disco y adapta la referencia según la altura. Si un empuje de al menos 8 cm recupera el 85 % del descenso pero queda corto, y la barra vuelve a bajar al menos el 75 % de ese empuje, aparece para revisión por separado. La siguiente repetición conserva la altura de bloqueo anterior.

Para detectar el bloqueo se toleran hasta 2 mm de variación en 100 ms. La barra debe volver a la altura previa al descenso, con 5 mm de tolerancia. Si se frena más abajo y sigue subiendo, se mide hasta que termine el empuje. Tras el descenso, una subida interrumpida de al menos 4 cm puede aparecer para revisión aunque no alcance el mínimo automático de 8 cm. Estos umbrales son heurísticos. Revisá en el video dónde terminó el empuje, sobre todo en movimientos lentos o con asistencia.

Tocá una fila o la curva para reproducir el tramo. Ajustá los límites en pasos de 1/30 s del análisis. Para dividir, ubicá el deslizador entre los dos empujes y elegí **Dividir acá**. Ajustá el fin del primero y el inicio del segundo antes de confirmar. **Restaurar** recupera una exclusión individual. **Restaurar repeticiones** recupera la detección original durante la revisión. Corregí antes de guardar la serie.

### Validación

Ejecutá `node test-bench.cjs` para las trayectorias sintéticas y la edición individual. El control de 30 cm en 0,60 s debe medir 0,50 m/s con y sin devolución al rack.

Con filmaciones autorizadas, probá primero el video completo y después el recorte. Registrá por ID anónimo el ángulo, FPS, resolución, diámetro confirmado, conteos manual y automático, falsos positivos y negativos, cuadros de inicio y fin manuales y detectados, instantes de pérdida y correcciones. Convertí los tiempos a cuadros según los FPS del video. Compará velocidades solo con una referencia independiente calibrada. Mantené videos, nombres y enlaces privados fuera del repositorio.
