# BARRA · Hevy Labs

**Borrador para Best Niche Solution** · Se verificó el acceso con una cuenta principal y otra alternativa. La prueba de banca también pasó en un teléfono Android. Falta comprobar el aislamiento entre sesiones. La postulación sigue sin enviar.

## Probar sin cuenta

[Abrir la demo en español](https://barra-vbt-production.up.railway.app/?demo=bench&lang=es) · [English demo](https://barra-vbt-production.up.railway.app/?demo=bench&lang=en)

El enlace abre la banca en un entrenamiento ficticio. También podés seleccionar [sentadilla](https://barra-vbt-production.up.railway.app/?demo=squat&lang=es) o [peso muerto](https://barra-vbt-production.up.railway.app/?demo=deadlift&lang=es). Elegí una de las dos series del mismo peso para comparar el video. El selector distingue las series de calentamiento, descendentes y al fallo si Hevy informa el tipo.

Desde la raíz del repositorio, ejecutá `python -m http.server 8000 --bind 127.0.0.1 --directory barra-vbt` y abrí [BARRA local](http://127.0.0.1:8000/). También se puede usar la PWA instalada y lista sin conexión.

1. Abrí **Series de Hevy → Probar demo**. Elegí el entrenamiento ficticio, **Press de banca con pausa (barra)** y la segunda serie de 100 kg × 2. La primera tiene la misma carga y el mismo conteo. La app espera tu selección.
2. Tocá **Cargar video de prueba**. El [clip de nueve segundos](../../barra-vbt/bench-demo.mp4) simula un despegue, dos repeticiones y la devolución. El disco viene calibrado a 45 cm.
3. Revisá los dos empujes. Tocá la primera fila y adelantá un cuadro el inicio. Deben quedar una confirmada y una dudosa. Confirmá el ajuste o restaurá la detección original.
4. Elegí la serie de 225 lb × 3. La sugerencia cambia a 102,06 kg. El video conserva dos repeticiones y la app indica que los conteos difieren.
5. Salí de la prueba. Podés probar el mismo archivo desde **Elegir video** en banca de perfil. Revisá el contorno detectado en el cuadro inicial y confirmá los 45 cm. Si hace falta, usá **Detectar disco** o **Marcar a mano**. Para revisar el tramo sin rack, recortá desde 1,4 hasta 7,5 segundos y volvé a marcar el disco.

| Elegir una serie | Revisar la trayectoria | Comparar velocidades |
| --- | --- | --- |
| ![Serie sintética de 100 kg](01-serie.png) | ![Seguimiento del disco](02-video.png) | ![Resultados de las dos subidas](03-velocidad.png) |

Las tres capturas en inglés muestran la segunda serie de banca de la demo. Se tomaron en Chromium con una pantalla móvil emulada de 390 × 868 y escala 3× (1170 × 2604 px). Los datos y el video son sintéticos.

## Qué se comprueba

| Señal de prueba | Resultado de referencia |
| --- | --- |
| Video · primer empuje, cuadros 102–120 | 30 cm en 0,600 s · 0,500 m/s |
| Video · segundo empuje, cuadros 177–204 | 30 cm en 0,900 s · 0,333 m/s |
| Trayectoria con pausa a 27 cm y continuación | 30 cm en 0,900 s · 0,333 m/s |
| Trayectoria con pausa a 27 cm y caída | Revisión pendiente, sin sumar volumen |
| Trayectoria de control y devolución al rack | 30 cm en 0,600 s · 0,500 m/s |

Los cuadros se numeran desde cero a 30 Hz. La pérdida final entre los dos empujes es 33,33 %. La velocidad es una estimación vertical en 2D. La prueba de segmentación usa posiciones conocidas y la de video usa píxeles sintéticos. La [validación de seguimiento](../../barra-vbt/README.md#validación) es independiente de la validación de precisión con un encoder. No se afirma equivalencia con ese instrumento.

## Prueba automatizada en Chrome

Requiere Node.js 22 o posterior, Python 3, Playwright para Python, OpenSSL y Chrome con H.264. Desde la raíz, en un entorno de pruebas, ejecutá

```sh
npm ci --prefix hevy-server --ignore-scripts
npm test --prefix hevy-server
python -m pip install playwright
python tools/qa/test-mobile.py
```

Si Chrome está en otra ruta, indicá el ejecutable en `CHROME_BIN`. Para regenerar las capturas, configurá `BARRA_SHOTS` con el directorio de salida. El servidor de prueba escucha en la interfaz local con un certificado efímero. El navegador intercepta el paso por Hevy y el servidor simula el canje de tokens y la lectura de entrenamientos. Se prueban la vuelta a la app, la paginación, la calibración táctil, la edición, el respaldo, el CSV y la desconexión. Después se corta la red del navegador, se recuperan dos sesiones del mismo día y se ejecutan los ejemplos de banca y sentadilla.

Para regenerar el clip usá `node tools/generate-bench-demo.cjs` con FFmpeg, librsvg y libx264. Para el clip de peso muerto agregá el argumento `deadlift`. Si cambia un MP4, actualizá también la versión y la huella de la PWA.

## Texto para el formulario

**Project** — BARRA VBT · Bar speed for powerlifters

**Category** — Best Niche Solution

**Short description** — Powerlifters can select a squat, bench press or deadlift set from Hevy and review bar speed from a side-view video on their phone. BARRA separates the press from the unrack and rerack. It flags uncertain attempts and keeps the video on the device.

**Why it matters** — A paused double can look like three lifts when a tracker counts the handoff. BARRA shows the logged count alongside confirmed and uncertain reps. Lifters can replay each press, adjust its boundaries, then compare vertical speed and velocity loss. The original workout stays unchanged.

**Try the sample** — Open the [English demo](https://barra-vbt-production.up.railway.app/?demo=bench&lang=en). Pick the second 100 kg double and choose **Load demo video**. Compare 0.50 and 0.33 m/s. Open **Bar path and data** to see both presses. Change to the 225 lb triple to see how BARRA flags a mismatch. The clip is synthetic and uses a 45 cm plate.

**Test with your Hevy account** — Open **Hevy sets**, select Connect Hevy and approve workout read access. Load workouts and select a workout, lift and set. BARRA supports the squat, bench press and deadlift. Choose a local side-view video and move to the start of the set. Check the detected plate, adjust the outline if needed, then confirm its diameter and analyze. Disconnect clears this session.

**Source** — [acantatore/powerlifting](https://github.com/acantatore/powerlifting). Usar la revisión final que corresponda al entorno de prueba.

**Live URL** — [BARRA](https://barra-vbt-production.up.railway.app/?lang=en) · [Privacy notice](https://barra-vbt-production.up.railway.app/privacy.html#en).

## Antes de enviar

- [x] Completar el [registro y la configuración](../../hevy-server/README.md). Verificar que el único permiso solicitado sea `read-workout`. Hevy también muestra usuario y foto en su consentimiento. El servidor descarta ambos.
- [x] Publicar el [aviso de privacidad](https://barra-vbt-production.up.railway.app/privacy.html) con contacto, destinatarios, finalidad, base aplicable y retención.
- [x] Probar en HTTPS con una cuenta real la cancelación, la autorización, el retorno, la paginación y la selección de series. Con el clip sintético se verificaron la coincidencia, la discrepancia y la revisión cuadro a cuadro. Al desconectar se vaciaron los selectores y la carga importada. También se verificó la revocación desde Hevy.
- [x] Verificar el acceso con una cuenta de Hevy alternativa. El responsable de BARRA confirmó la prueba el 27 de diciembre de 2026.
- [x] Preparar las tres capturas en inglés con la demo de banca.
- [ ] Comprobar el aislamiento entre cuentas en navegadores independientes. Validar el vencimiento durante el piloto y probar sentadilla y peso muerto en un teléfono físico. Mantener las filmaciones y los entrenamientos privados fuera del repositorio.
- [ ] Confirmar que quede cupo para las cuentas de los jueces. El [portal](https://developers.hevy.com/) admite hasta diez cuentas en pruebas. Consultar la revisión que corresponda antes de habilitar el acceso general.
- [ ] Adjuntar tres capturas y la URL verificada al [formulario](https://developers.hevy.com/labs). Según las [bases](https://www.hevyapp.com/labs/rules/), el plazo termina el 17 de enero de 2027 a las 04:59 de Argentina. Revisar el [sitio del concurso](https://www.hevyapp.com/labs/) antes del envío.
