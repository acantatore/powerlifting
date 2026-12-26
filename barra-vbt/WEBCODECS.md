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

El seguimiento, la detección de repeticiones y las métricas permanecen en JavaScript.
