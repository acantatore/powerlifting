# Hevy para BARRA

Servidor opcional para elegir una serie registrada y compararla con un video local. BARRA puede seguir funcionando como PWA estática sin esta integración. El proceso sirve la PWA y atiende la API en `/api/hevy/` en el mismo origen. El navegador analiza el video y nunca lo envía a estas rutas.

## Prueba local sin credenciales

Con Node.js 22 o posterior, desde la raíz del repositorio, ejecutá

```sh
cd hevy-server
npm ci --ignore-scripts
npm test
```

Las pruebas levantan un servidor efímero en `127.0.0.1` y simulan las respuestas de Hevy en memoria. Verifican dos atletas, autorización y denegación, estado y PKCE, renovación concurrente, vencimiento, revocación, desconexión en curso, permisos, campos devueltos y protección del origen. No registran apps, llaman a Hevy ni requieren una cuenta.

## Despliegue de BARRA en Railway

El Dockerfile de la raíz instala dependencias con el lockfile, ejecuta Node 24 como usuario sin privilegios y escucha en el puerto asignado por Railway. El proceso sirve únicamente el shell de la PWA, el embed, los videos sintéticos y el aviso. La verificación `GET /healthz` indica si el servidor responde. No certifica el acceso a Hevy.

| Configuración | Valor para la demo |
| --- | --- |
| `BARRA_ORIGIN` | `https://barra-vbt-production.up.railway.app` |
| `PORT` | `8080` |
| `PRIVACY_OWNER` y `PRIVACY_EMAIL` | Nombre y correo públicos del responsable, configurados en Railway |
| Retorno registrado | `https://barra-vbt-production.up.railway.app/api/hevy/callback` |
| Aviso | [Privacidad](https://barra-vbt-production.up.railway.app/privacy.html) |

En modo de prueba sin credenciales, la PWA funciona y `GET /api/hevy/session` devuelve `available: false`. Para habilitar cuentas, configurá en el servicio las dos variables de OAuth juntas, después de registrar el retorno y revisar la privacidad. Evitá que se registren parámetros de retorno en la infraestructura. Con una configuración incompleta el proceso rechaza el arranque. El análisis local y la demo de datos ficticios no requieren acceso a Hevy.

Después de publicar, comprobá la versión, el aviso, los enlaces de prueba y las solicitudes parciales de video. Desde la raíz ejecutá `npm test --prefix hevy-server` y `python tools/qa/test-mobile.py` para probar el mismo servidor con un proveedor simulado. El servicio usa una sola réplica con sesiones en memoria. Un reinicio obliga a volver a conectar. Para desactivar OAuth, quitá las dos variables de OAuth juntas y reiniciá.

## Preparar un entorno autorizado

1. Elegí un origen HTTPS exclusivo para BARRA. Serví la PWA desde `/` y la API desde el mismo origen. El alojamiento estático por sí solo sirve para el análisis manual.
2. Con la cuenta responsable, revisá los [términos de Hevy](https://developers.hevy.com/terms) y registrá la app en el [portal](https://developers.hevy.com/apps). Las [bases de Hevy Labs](https://www.hevyapp.com/labs/rules/) prevén una excepción temporal al requisito general de Pro para crear una integración durante el concurso. Seleccioná **solo `read-workout`**. Dejá sin configurar los webhooks. Registrá exactamente `https://barra.example/api/hevy/callback`, reemplazando el dominio en todo el ejemplo.
3. Publicá un aviso de privacidad accesible antes de conectar cuentas. Identificá al responsable y un contacto para ejercer derechos, el propósito, los destinatarios, la base legal y la retención. Revisá los requisitos para datos de salud, consentimiento y proveedores según corresponda. Limitá las pruebas a cuentas habilitadas por Hevy. Solicitá su aprobación antes de ofrecer la integración a otros usuarios.
4. Inyectá las variables en el proceso desde el gestor de secretos del entorno. Estos valores son ficticios.

| Variable | Ejemplo |
| --- | --- |
| `BARRA_ORIGIN` | `https://barra.example` (sin ruta ni barra final) |
| `HEVY_CLIENT_ID` | `id-de-ejemplo` |
| `HEVY_CLIENT_SECRET` | `secreto-de-ejemplo` |
| `PORT` | `8787` (predeterminado) |

Usá el ID y secreto de la aplicación OAuth. Mantené los secretos fuera del repositorio, las imágenes de despliegue, los archivos públicos, las órdenes del shell y los registros. No se usa una clave personal. Si un secreto queda expuesto, rotalo en el portal y reiniciá el proceso con el nuevo valor.

Desde `hevy-server/`, instalá con `npm ci --omit=dev --ignore-scripts` y ejecutá `npm start` como usuario sin privilegios. Fuera de Docker el servicio escucha por defecto en `127.0.0.1`. Usá **una sola instancia**. Las sesiones se pierden al reiniciar.

## Proxy inverso opcional para alojamiento propio

Ejemplo de nginx para adaptar a un servidor HTTPS con certificado válido. El directorio público contiene únicamente la copia de `barra-vbt/`. Mantené `hevy-server/` y los archivos de configuración fuera de esa raíz. No sirvas la raíz del repositorio.

```nginx
# En http {}
limit_req_zone $binary_remote_addr zone=barra:10m rate=2r/s;

# Dentro del server HTTPS de barra.example
root /srv/barra-vbt;
index index.html;
location ~ /\. { return 404; }
location / { try_files $uri $uri/ =404; }
location ^~ /api/ {
    access_log off;
    error_log /dev/null;
    client_max_body_size 1k;
    limit_req zone=barra burst=10 nodelay;
    limit_req_status 429;
    proxy_set_header Host $http_host;
    proxy_cache off;
    proxy_buffering off;
    proxy_pass http://127.0.0.1:8787;
}
```

Conservá los encabezados de origen y la cookie. Evitá CORS, redirecciones de la API y cualquier fallback a `index.html` bajo `/api/`. Desactivá el almacenamiento de peticiones, respuestas, URL con parámetros, cabeceras y trazas sensibles también en CDN, balanceadores y monitoreo. El retorno de OAuth puede incluir `code` y `state`. Para investigar incidentes usá métricas de estado y eventos sin identificar atletas ni registrar contenidos. Ajustá los límites al entorno y a los [límites de Hevy](https://developers.hevy.com/rate-limits).

## Contrato para el navegador

Todas las rutas usan `/api/hevy/` como prefijo. En las solicitudes de la PWA enviá `X-Barra: 1`, cookie del mismo origen, `cache: 'no-store'` y cuerpo vacío. Los POST requieren el encabezado `Origin` del navegador. Solo el retorno de Hevy admite navegación desde otro sitio. Excluí estas rutas del service worker y del caché del proxy.

| Ruta | Resultado |
| --- | --- |
| `GET session` | `{ "connected": false }` o `{ "connected": true, "expires_in": 7200 }`. Segundos restantes de sesión local. No consulta Hevy. |
| `POST connect` | `{ "url": "https://hevy.com/oauth/authorize?..." }`. Reemplaza la conexión anterior de este navegador. |
| `GET callback` | Valida el retorno y redirige con 303 a `/?hevy=connected`, `/?hevy=denied` o `/?hevy=error`. Confirmá siempre con `session` y quitá el parámetro del historial. |
| `GET workouts?page=1` | Una página de hasta cinco entrenamientos. Devuelve `page`, `page_count` y `workouts`. |
| `POST disconnect` | Destruye la sesión de este navegador y vence la cookie. Devuelve `{ "connected": false }`. |

Un 401 en `workouts` exige descartar los datos de Hevy y volver a conectar. El 429 indica que hay que esperar. Un 502 al pedir la página permite reintentar manualmente. Si no hay red, el cliente tiene que borrar su copia y advertir que no pudo confirmar la desconexión del servidor.

## Privacidad y vigencia

- **Inicio.** La [guía de autenticación](https://developers.hevy.com/authentication) fija los permisos al registrar la app. También enviamos `scope=read-workout` y rechazamos permisos explícitos distintos. Hevy puede omitir `scope` en la respuesta. Verificá los permisos en el portal y en el consentimiento. El servidor usa `oauth4webapi` con `state` aleatorio vinculado al navegador y PKCE S256. La guía no confirma que Hevy valide PKCE. Comprobá la compatibilidad en pruebas reales. Un intento vence a los diez minutos.
- **Cuenta.** Hevy envía ID, usuario y foto de perfil al emitir los tokens. Se descartan. El servidor guarda en memoria solo las credenciales necesarias para la sesión y sus vencimientos. Una cookie de sesión opaca `__Host-barra-hevy`, con `Secure`, `HttpOnly` y `SameSite=Lax`, identifica al navegador y cambia al conectar. Las pestañas del mismo perfil comparten la cookie. Para aislar cuentas usá perfiles distintos.
- **Lectura.** A pedido del atleta se consulta exclusivamente [GET /v1/workouts](https://developers.hevy.com/docs). De la respuesta pasan al navegador la fecha del entrenamiento, el título y el ID de plantilla de cada ejercicio, el índice, el tipo de serie especial, la carga en kg y las repeticiones de cada serie. El [esquema oficial](https://developers.hevy.com/openapi.json) admite cargas y repeticiones nulas. La preferencia personal de unidades requeriría otro permiso. La API no guarda páginas, copia el historial ni sincroniza en segundo plano. El cliente usa estos datos en memoria y los excluye de exportaciones y respaldos.
- **Vencimiento.** La sesión dura hasta dos horas desde la conexión. El token de acceso de Hevy dura normalmente una hora. Se renueva solo al pedir datos cerca del vencimiento, con una operación por sesión. El token de renovación se usa una vez. Ante un fallo de renovación, una respuesta 401/403 de Hevy, una desconexión o el vencimiento, se invalida la sesión y se cancelan las consultas pendientes. Cerrar la pestaña no avisa al servidor.
- **Desconexión.** Al desconectar desde BARRA, se elimina el acceso de esa sesión. La guía no publica un endpoint para revocar toda la autorización en Hevy. Para quitarla también allí, entrá en el perfil de Hevy y abrí **Apps and AI plugins**. BARRA detecta esa revocación en la siguiente solicitud a Hevy. No hace consultas periódicas. El cliente debe descartar las series al desconectar, detectar la revocación o vencer la sesión.

## Validación pendiente con Hevy

Con el entorno y la app autorizados, verificá el retorno HTTPS y el permiso visible antes de aceptar. Conectá dos cuentas de prueba en perfiles separados y comprobá que cada una solo vea sus entrenamientos. Denegá la conexión, probá el vencimiento y desconectá desde cada lado. Verificá que la otra cuenta siga aislada, que la PWA no almacene respuestas y que el análisis local funcione sin red. Las pruebas simuladas no certifican el registro, la aceptación de los parámetros adicionales por Hevy ni la configuración del proxy.
