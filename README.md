# powerlifting

## TL;DR · Probá BARRA en 3 pasos

¿En cuál de las dos sentadillas subió más rápido la barra? Podés descubrirlo sin instalar nada, crear una cuenta ni grabarte.

1. [**Abrí BARRA**](https://barra-vbt-production.up.railway.app/?lang=es) en el celular o la computadora. **Sentadilla** ya está seleccionada.
2. Tocá **Analizar ejemplo** debajo de **Elegir video**. BARRA analiza un video simulado automáticamente.
3. Cuando termine, bajá hasta **Velocidad por repetición**. Cada fila corresponde a una subida. Cuanto más larga es la barra, más rápida fue.

En este ejemplo, **la primera fue más rápida**. La barra subió a unos **0,50 m/s** (medio metro por segundo) en la primera y **0,37 m/s** en la segunda.

## Sobre el proyecto

Herramientas de análisis para powerlifting. Por ahora incluye **BARRA VBT**, una aplicación web que mide la velocidad de la barra en sentadilla, press de banca y peso muerto a partir de un video. No requiere dependencias externas: se puede usar en el navegador o instalar como una PWA en Android e iOS. El video se procesa por completo en el dispositivo.

## Series de Hevy

En [BARRA](https://barra-vbt-production.up.railway.app/?lang=es) abrí **Series de Hevy**. Conectá tu cuenta o elegí **Probar demo**. Si ya cargaste un video, autorizá Hevy en otra pestaña y volvé a la original. Seleccioná el entrenamiento, el ejercicio y la serie. BARRA activa el movimiento correspondiente y sugiere la carga. La comparación es de solo lectura.

Para probar sin cuenta, abrí una de las demos, elegí la primera serie y tocá **Cargar video de prueba**. Los tres ejemplos son sintéticos y tienen dos repeticiones con un disco de 45 cm.

| Movimiento | Demo en español | English demo | Velocidades de referencia |
| --- | --- | --- | --- |
| Sentadilla | [150 kg × 2](https://barra-vbt-production.up.railway.app/?demo=squat&lang=es) | [Squat](https://barra-vbt-production.up.railway.app/?demo=squat&lang=en) | 0,50 y 0,36 m/s |
| Banca | [100 kg × 2](https://barra-vbt-production.up.railway.app/?demo=bench&lang=es) | [Bench press](https://barra-vbt-production.up.railway.app/?demo=bench&lang=en) | 0,50 y 0,33 m/s |
| Peso muerto | [180 kg × 2](https://barra-vbt-production.up.railway.app/?demo=deadlift&lang=es) | [Deadlift](https://barra-vbt-production.up.railway.app/?demo=deadlift&lang=en) | 0,50 y 0,37 m/s |

- [Aviso de privacidad](https://barra-vbt-production.up.railway.app/privacy.html)
- [Demo para Hevy Labs, capturas y validación](docs/hevy-labs/README.md)
- [Conexión opcional de solo lectura y configuración HTTPS](hevy-server/README.md)
- [Sesiones, historial y respaldos locales](barra-vbt/README.md#sesiones-y-perfil-local)

## BARRA VBT

Analiza cada serie desde un video de perfil y, en sentadilla, también desde ¾ trasero. Sigue el centro del disco por comparación de plantillas y usa el diámetro real del disco como escala para pasar de píxeles a metros. Por repetición calcula:

- Velocidad media de subida y pico (ventana de 0,1 s).
- Pérdida de velocidad respecto de la mejor repetición hasta ese punto.
- Recorrido, duración, volumen y potencia media contra gravedad.
- Intensidad respecto del 1RM cuando lo cargás.

Además arma un **perfil carga-velocidad** con ajuste lineal (requiere al menos tres cargas distintas y R² ≥ 0,80) y estima el 1RM extrapolando hasta tu velocidad personal a 1RM. Permite fijar un objetivo de velocidad y un límite de pérdida por ejercicio, guarda el historial y los perfiles en el navegador separados por ejercicio y ángulo, y exporta todo a CSV.

### Instalar en Android (Chrome)

BARRA se instala como una **Progressive Web App (PWA)**, sin APK ni Play Store. La primera instalación requiere conexión y una URL HTTPS que sirva la aplicación, no la página del código de GitHub.

1. Abrí la URL de BARRA en Chrome desde tu teléfono Android.
2. Tocá **Instalar app** en BARRA. Si no aparece, abrí el menú de Chrome (⋮), elegí **Agregar a pantalla de inicio** → **Instalar** (el texto puede variar según la versión).
3. Confirmá la instalación y esperá que BARRA muestre **Listo sin conexión**.
4. Abrí BARRA desde su ícono en la pantalla de inicio. Para probar el modo offline, activá modo avión, cerrá y volvé a abrir BARRA. Probá **Analizar ejemplo** o seleccioná un video descargado en el teléfono.

Si todavía no tenés una URL HTTPS, consultá [cómo publicar la app e instalarla en Android](barra-vbt/README.md#instalar-en-android-chrome). No se necesita una computadora durante el uso offline, una vez instalado y preparado.

### Ejecutar en una computadora

Con Python 3 instalado, desde la raíz del repositorio:

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory barra-vbt
```

En Windows también podés usar `py` en lugar de `python`. Abrí <http://127.0.0.1:8000/> y tocá **Analizar ejemplo** para probar con el video simulado (dos subidas de 50 cm en 1 y 1,4 segundos, que deberían dar velocidades medias cercanas a 0,50 y 0,36 m/s).

### Probar

Con Node.js y FFmpeg instalados, desde `barra-vbt/`:

```sh
node test.cjs
```

Verifica el seguimiento y el filtro de salida del rack contra el video de ejemplo, en ambas vistas.

## Estructura del repositorio

- `barra-vbt/` — la aplicación completa.
  - `index.html`, `app.js`, `vbt.js`, `vbt.css` — interfaz, seguimiento y análisis.
  - `test.cjs` — prueba con el video simulado.
  - `demo.mp4` — video de ejemplo.
  - `README.md` — guía detallada de uso, calibración, ¾ trasero y mediciones.

La documentación completa de uso, filmación, calibración y mediciones está en [barra-vbt/README.md](barra-vbt/README.md).