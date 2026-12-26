# Análisis de video local con WebCodecs

Serví `barra-vbt/` por HTTPS o en localhost (por ejemplo, `python -m http.server 8080`
desde este directorio). Abrí un ejemplo o un archivo local. No se sube el video.
La PWA necesita una primera carga en línea para guardar el shell. Usá puertos
distintos para comparar ramas sin compartir el service worker ni el historial.

`webcodecs.js` lee el índice de un MP4/MOV no fragmentado por rangos. MP4Box.js
se distribuye localmente (fuente y licencia en `vendor/`). `VideoDecoder` recibe
los paquetes desde un cuadro clave. El navegador elige cómo decodificar; no se
presupone aceleración por hardware. Se conservan los tiempos de presentación.
`sampling.js` proyecta sobre la grilla de 30 Hz del historial, no interpola la
posición. La calibración usa el video visible. Ante un formato no soportado o un
error de decodificación se intenta continuar con el reproductor y Canvas en la
primera muestra pendiente. Ese recurso requiere que el navegador pueda reproducir
el archivo. Una pérdida de seguimiento se remarca, no se oculta como error de códec.

## Reproducir las pruebas

Desde `barra-vbt/`, con Node y Playwright disponible para `require('playwright')`:

```sh
node test-sampling.cjs
node test-webcodecs.cjs
node test-pipeline.cjs
node test-pwa.cjs
node test-release.cjs
```

Para las dos pruebas de navegador usá un Chromium con H.264, por ejemplo Edge
(`BROWSER_CHANNEL=msedge` para `test-webcodecs.cjs` y `CHROME_PATH` apuntando al
ejecutable para `test-pipeline.cjs`). Playwright no es una dependencia de la PWA.
El test de integración instala la PWA bajo `/vbt/`, corta la red, recarga, prueba
las tres demos, vista previa, detención, recuperación y el decodificador anterior.
Un seek del reproductor puede entregar un cuadro adyacente: no equivale a comparar
motores de cálculo usando exactamente los mismos píxeles.

En consola, `window.BARRA_LAST_RUN` informa `decoder` (`webcodecs`, `video` o
`mixed`), `tracker`, muestras y milisegundos. `decodeWaitMs` incluye lectura y
demultiplexado fuera del consumidor; `seekMs` corresponde al reproductor.
`pixelsMs`, `trackingMs` y `drawMs` separan lectura de Canvas, seguimiento y dibujo.
`elapsedMs` cubre la pasada hasta cerrar el tracker, no la revisión ni el render de
resultados. Son tiempos de pared, no perfiles de CPU. Para comparar, repetí el mismo
tramo con iguales marcas y resolución; separá el primer arranque y compará medianas.

## Núcleo Blood → WebAssembly

Los binarios locales vienen incluidos. Para reconstruir desde la raíz del repo:
`sh blood/build.sh` con Blood 0.0.24 y LLVM/Clang en PATH. Serví `.wasm` como
`application/wasm`. No se necesita instalar Blood en el dispositivo.

- `tracking`: luminancia, región de búsqueda, banco de plantillas, predicción y
  actualización de la posición. Un Worker por pasada; un solo RGBA en tránsito,
  transferido al Worker y copiado a memoria WASM. No es una ruta de copia cero.
- `detection`: suavizado, segmentación de sentadilla/banca/peso muerto, recorridos,
  velocidades y medición manual. `analytics`: pérdida de velocidad, umbral de fatiga,
  objetivos, potencia, intensidad, volumen, perfil de velocidad, aceleración y
  desplazamiento lateral, punto de estancamiento, regresión carga–velocidad y 1RM.
  Los perfiles auxiliares se exponen en `BARRA_LAST_RUN.profiles` cuando corresponden.
- `barra-core.js` conecta los módulos. La edición y los snapshots son síncronos;
  JS mantiene la interfaz, los formatos, el historial, la cámara y Hevy. Sin soporte
  de Worker/WASM al iniciar, se conserva el tracker JS. Si falla en mitad de la serie,
  se ofrece remarcar y continuar con JavaScript sin reutilizar la plantilla. Los cálculos
  tienen respaldo JS. No se requiere Blood Anything en producción.

Ejecutá también `node test-tracking.cjs`, `node test-detection.cjs` y
`node test-analytics.cjs`. El test offline compara trayectorias, límites de repetición
y velocidades con JS sobre los mismos cuadros. La presencia de instrucciones SIMD
no prueba una mejora de tiempo, consumo o temperatura en un celular.
