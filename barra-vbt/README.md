# BARRA VBT

Aplicación web para analizar sentadilla, press de banca y peso muerto desde un video de perfil. Para sentadilla también admite tomas a ¾ trasero. Funciona con HTML, CSS y JavaScript sin dependencias externas.

## Ejecutar

Desde la raíz del repositorio, con Python 3 instalado, ejecutá

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory barra-vbt
```

En Windows también podés usar `py` en lugar de `python`. Abrí [BARRA](http://127.0.0.1:8000/) y elegí **Ver ejemplo**. El video simulado contiene dos subidas de 50 cm en 1 y 1,4 segundos. Deberías ver velocidades medias cercanas a 0,50 y 0,36 m/s.

## Analizar una serie

1. Filmá de perfil con cámara fija, sin cámara lenta y con el disco entero visible.
2. Elegí el ejercicio y configurá el objetivo de velocidad y el límite de pérdida.
3. Cargá el video y buscá el cuadro previo a la primera repetición. Marcá el borde superior y el inferior del disco. Indicá su diámetro real y la carga total de la barra.
4. Analizá la serie y comprobá que la cruz siga el centro del disco. Excluí las detecciones incorrectas antes de guardar la serie o exportar el CSV.

## Sentadilla a ¾ trasero

Elegí **Sentadilla → ¾ trasero**. Filmá en diagonal desde atrás, de cualquiera de los dos lados, con la cámara fija y nivelada a media altura del recorrido. Evitá la vista totalmente posterior. Calibrá cuando ya saliste del rack, justo antes de bajar. Usá un disco grande de diámetro conocido, incluso si tiene otro más chico delante.

Marcá el punto más alto y el más bajo de esa cara, y luego el borde izquierdo o derecho a media altura. El diámetro vertical da la escala y el tercer punto determina el ancho de la región elíptica de seguimiento. Revisá que el óvalo acompañe al disco durante toda la serie. El ejemplo simula el acortamiento horizontal del disco.

El seguimiento combina la imagen anterior con referencias tomadas a distintas alturas. Para excluir la salida del rack se requiere una bajada previa. El análisis busca el primer máximo local cercano al bloqueo para excluir pequeños rebotes.

La medición es una aproximación 2D con escala fija. Los cambios de distancia a la cámara, la inclinación y las oclusiones pueden afectar los resultados. El historial y los objetivos se separan por ángulo. El CSV incluye la columna Angulo.

## Mediciones y límites

La app analiza hasta 90 segundos a 30 muestras por segundo. Calcula la velocidad media vertical de subida, el pico en ventanas de 0,1 s y la pérdida respecto a la mejor media hasta cada repetición. La potencia aproxima el trabajo contra la gravedad por unidad de tiempo de la barra cargada. El RPE se ingresa manualmente.

El perfil usa la mejor velocidad por carga. El 1RM estimado requiere al menos tres cargas distintas, un ajuste lineal suficiente y la velocidad personal a 1RM. Es una estimación orientativa. El seguimiento aún no se validó contra un encoder en levantamientos reales.

El video se procesa en el dispositivo. Los perfiles y el historial se guardan en el navegador para cada origen. Al ejecutar la app localmente, el historial de la versión alojada queda separado.

## Instalación y uso sin conexión (PWA)

La app es una Progressive Web App instalable. La primera vez necesita conexión para descargar el *shell*; después funciona sin red.

### Instalar

- **Chrome en Android:** abrí la app y usá el botón **Instalar app**, o el menú del navegador → *Agregar a pantalla de inicio*.
- **iOS Safari:** tocá *Compartir* → *Agregar a pantalla de Inicio*. iOS no muestra botón de instalación propio; el ícono y el modo pantalla completa se resuelven desde el manifest.

La barra superior muestra el estado: **Listo sin conexión** aparece recién cuando el service worker controla la página y todos los assets del shell están en caché. Si la preparación quedó incompleta, volvé a abrir la app con conexión.

### Qué se guarda y qué no

El service worker precachea la versión del *shell* (HTML, JS, CSS, manifest, íconos y el video de ejemplo). Los videos que elegís, los cuadros decodificados, las URLs `blob:` y las exportaciones CSV quedan fuera de la caché y nunca se persisten por defecto. La ruta de embed (`/embed/`) no se cachea ni recibe el fallback de navegación.

### Respaldo y restauración

Los botones **Respaldo** y **Restaurar respaldo** de la barra superior exportan e importan todos los perfiles (`barra.2.*`) como un JSON versionado. La restauración valida el formato antes de escribir y, si hay claves existentes, pide confirmación antes de reemplazarlas. Sirve para pasar el historial entre dispositivos o contextos de almacenamiento.

### Actualizaciones

Una actualización se descarga en segundo plano y queda en espera; la app la aplica cuando está inerte (no durante un análisis). Si algo falla, la versión anterior sigue disponible sin conexión.

### Notas de despliegue y dispositivos

- Requiere **HTTPS** (o `localhost`) para el service worker y la instalación.
- La instalación y las actualizaciones necesitan conexión; el arranque en frío posterior no.
- Decodificá y verificá el códec en el dispositivo objetivo: H.264 en MP4 es la apuesta segura; los registros HEVC/HDR de teléfono pueden no reproducir y la app avisa y permite elegir otro archivo.
- Pendiente de validar en dispositivo físico (Galaxy S26 de referencia y un iPhone): arranque en frío tras matar la app y tras reinicio, modo avión, pantalla bloqueada durante un análisis, cuota de almacenamiento insuficiente y los tres análisis consecutivos sin crash.

## Pruebas

- `node test.cjs` (con Node.js y FFmpeg): comprueba ambas vistas con el video simulado y el filtro de salida del rack.
- `node test-pwa.cjs`: verifica la política de caché, el manifest, el respaldo/restauración y el service worker, sin navegador.
