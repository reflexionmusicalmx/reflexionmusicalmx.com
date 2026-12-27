# RMX Studio — despliegue privado de interfaz

La interfaz de esta carpeta se publica como proyecto **Cloudflare Pages** separado del sitio público.

## Configuración requerida

1. Crear un proyecto Pages conectado al repositorio `reflexionmusicalmx/reflexionmusicalmx.com`.
2. Production branch: `universo-inmersivo-v1`.
3. Root directory: `studio`.
4. Build command: dejar vacío (sitio HTML estático).
5. Build output directory: `.` (la raíz del proyecto).
6. En Pages → Settings → Functions → Service bindings, crear:
   - Variable/binding: `RMX_API`
   - Environment: Production
   - Service: Worker `rmx-studio`
7. En Cloudflare Access, añadir el hostname asignado al proyecto Pages como otro hostname de la **misma aplicación Access** que protege `rmx-studio.reflexionmusicalmx.workers.dev`. Mantener la política Allow limitada a `reflexionmusicalmx@gmail.com` y All traffic. Usar la misma aplicación mantiene el mismo AUD para la aserción que el Worker valida.
8. Configurar `APP_ORIGIN` en el Worker con el origen exacto Pages, por ejemplo `https://NOMBRE.pages.dev` (sin barra final). No cambiar `ACCESS_AUD` si ambos hostnames pertenecen a la misma aplicación Access.
9. Desplegar Pages y verificar primero el inicio de sesión y la lectura de borradores.

## Seguridad y límites

- El navegador solo llama rutas relativas `/api/*` en el mismo origen Pages.
- `functions/api/[[path]].js` reenvía esas solicitudes mediante el Service Binding `RMX_API`; no hay CORS abierto.
- El Worker valida de nuevo el JWT de Access, la allowlist y el encabezado Origin.
- El Worker continúa protegido con Access para todo el tráfico directo.
- No configurar DNS del dominio público, no modificar `main`, no habilitar GitHub App ni publicar cambios desde esta interfaz.
- Discografía, portadas y plataformas permanecen como prototipo. En esta fase solo sesión y borradores usan el backend real.

## Módulo editorial (nueva fase)

La interfaz incorpora historias de canciones, reflexiones, próximos lanzamientos y noticias. Los registros son privados y se guardan en D1; el estado "Publicado (registro)" es solo metadato y **no publica** en el sitio público.

Antes de usar el módulo editorial:

1. Aplicar en D1 `rmx-studio-db` el SQL completo de `studio-worker/migrations/0002_editorial_items.sql`.
2. Actualizar el Worker `rmx-studio` con el contenido actual de `studio-worker/src/index.js` desde la rama `universo-inmersivo-v1`, y desplegarlo.
3. Esperar a que el despliegue automático de Pages de esta rama termine.
4. Probar crear, editar y eliminar un registro de prueba en Contenido editorial.

La API nueva requiere sesión Access válida, correo autorizado, mismo origen y control de versión optimista. No se debe desplegar el Worker antes de aplicar la migración D1, para evitar errores de tabla inexistente.

## Archivo privado de recursos (R2)

1. Crear bucket R2 privado llamado `rmx-studio-assets` (sin habilitar acceso público).
2. En Worker `rmx-studio` → Settings → Bindings → Add → R2 bucket:
   - Variable name: `ASSETS`
   - Bucket: `rmx-studio-assets`
3. Aplicar en D1 `rmx-studio-db` la migración `studio-worker/migrations/0003_assets.sql`.
4. Actualizar el Worker con `studio-worker/src/index.js` desde la rama `universo-inmersivo-v1` y desplegarlo.
5. Esperar el despliegue de Pages de la misma rama y probar una subida privada de imagen.

La API permite listar, subir (máximo 10 MB), abrir mediante sesión autenticada y eliminar recursos. Tipos permitidos: JPEG, PNG, WebP, AVIF, PDF, MP3, WAV y MP4 audio. No se habilita dominio público ni acceso anónimo a R2.


## Discografía privada (nueva fase)

La discografía ahora cuenta con una API privada para registrar álbumes, sencillos y EP, además de administrar sus pistas. Antes de activar esta fase:

1. Aplicar en D1 `rmx-studio-db` el SQL completo de `studio-worker/migrations/0004_catalog.sql`.
2. Actualizar el Worker `rmx-studio` con el contenido actual de `studio-worker/src/index.js` desde la rama `universo-inmersivo-v1` y desplegarlo.
3. Esperar el despliegue automático de Pages de la rama `universo-inmersivo-v1`.
4. En RMX Studio → Discografía, registrar un lanzamiento de prueba y una pista; verificar que ambos permanezcan después de actualizar la página.

La eliminación de un lanzamiento elimina también sus pistas asociadas. Esta fase no publica información en el sitio público y no importa automáticamente el inventario histórico: los títulos de álbumes y pistas deben cargarse desde una fuente verificada.


## Editor de letras con historial (nueva fase)

La fase de letras añade las tablas `lyrics` y `lyric_versions` mediante `studio-worker/migrations/0005_lyrics.sql`.

Activación:
1. Aplicar el SQL de `studio-worker/migrations/0005_lyrics.sql` en D1 `rmx-studio-db`.
2. Actualizar y desplegar `studio-worker/src/index.js` desde la rama `universo-inmersivo-v1`.
3. Activar la última versión del Worker en Deployments si queda como versión pendiente.
4. Esperar el despliegue de Pages y abrir RMX Studio → Editor de letras.
5. Crear una letra de prueba, editarla y comprobar que el historial muestra las versiones anteriores.

Las letras se almacenan en privado. Cada guardado de una letra existente crea una versión histórica inmutable. Esta fase no importa letras de ejemplo ni altera el catálogo existente.


## Portadas y enlaces de plataformas (fase agrupada)

La rama de trabajo incorpora gestión de portadas y enlaces externos por lanzamiento.

### Cambios de base de datos
Aplicar una sola vez en D1 `rmx-studio-db` el archivo:
- `studio-worker/migrations/0006_release_links.sql`

La migración crea `release_links`, con una relación por lanzamiento y plataforma. No modifica los datos existentes.

### Actualización de servicios
Después de aplicar la migración:
1. Desplegar el contenido actualizado de `studio-worker/src/index.js` en el Worker `rmx-studio`.
2. En Deployments, activar la versión recién desplegada si no queda activa automáticamente.
3. Esperar a que Pages publique la rama `universo-inmersivo-v1`.
4. Probar en RMX Studio → Portadas: subir una imagen JPEG/PNG/WebP de prueba y asignarla a un lanzamiento existente.
5. Probar en RMX Studio → Plataformas: guardar un enlace HTTPS válido y eliminarlo.

La API comprueba el host para Spotify, YouTube, YouTube Music, Apple Music, Amazon Music, SoundCloud, Deezer y Tidal. La opción "Otra" acepta HTTPS sin credenciales incrustadas. Los recursos siguen siendo privados y no se publica ningún cambio en el sitio público.

**Orden importante:** primero migración 0006; después Worker; finalmente Pages. No se requiere cambiar bindings, DNS, Access, secretos ni la rama de producción.


## Asociación de letras a pistas y respaldo de metadatos

La interfaz ahora permite asociar una letra tanto a un lanzamiento como a una pista concreta de ese lanzamiento. No requiere una migración adicional: utiliza los campos `release_id` y `track_id` ya incluidos en `0005_lyrics.sql`.

También se incorpora la exportación autenticada `GET /api/v1/backup`, disponible desde Resumen → Exportar respaldo JSON. El archivo incluye tablas de metadatos de D1 (catálogo, pistas, enlaces, letras e historial, contenido editorial, borradores, recursos y auditoría). **No contiene los archivos binarios guardados en R2**; estos requieren una estrategia de copia del bucket por separado.

Para activar el respaldo, desplegar y activar la versión actualizada del Worker después de aplicar 0006. No requiere bindings, secretos ni permisos adicionales.
