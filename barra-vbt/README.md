# BARRA VBT

Aplicación web para analizar sentadilla, press de banca y peso muerto desde un video de perfil. Funciona con HTML, CSS y JavaScript sin dependencias externas.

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

## Mediciones y límites

La app analiza hasta 90 segundos a 30 muestras por segundo. Calcula la velocidad media vertical de subida, el pico en ventanas de 0,1 s y la pérdida respecto a la mejor media hasta cada repetición. La potencia aproxima el trabajo contra la gravedad por unidad de tiempo de la barra cargada. El RPE se ingresa manualmente.

El perfil usa la mejor velocidad por carga. El 1RM estimado requiere al menos tres cargas distintas, un ajuste lineal suficiente y la velocidad personal a 1RM. Es una estimación orientativa. El seguimiento aún no se validó contra un encoder en levantamientos reales.

El video se procesa en el dispositivo. Los perfiles y el historial se guardan en el navegador para cada origen. Al ejecutar la app localmente, el historial de la versión alojada queda separado.
