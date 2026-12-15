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

## Pruebas

Ejecutá `node test.cjs` con Node.js y FFmpeg instalados para comprobar ambas vistas con el video simulado y verificar el filtro de salida del rack.
