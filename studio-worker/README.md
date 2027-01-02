# RMX Studio — API privada (Cloudflare Worker)

Este Worker implementa la API privada utilizada por la interfaz `studio/`. El código del repositorio describe las capacidades previstas; que estén disponibles en el servicio depende del despliegue activo y de que las migraciones correspondientes ya se hayan aplicado.

## Seguridad de cada solicitud

- Lee `Cf-Access-Jwt-Assertion` y valida firma RS256 mediante las claves JWKS de Cloudflare Access.
- Comprueba issuer, audience, expiración, `nbf`, `iat` y correo.
- Comprueba el correo contra `ALLOWED_EMAILS`.
- Exige mismo origen para operaciones de escritura; las lecturas GET/HEAD pueden omitir `Origin`.
- No expone un atajo OPTIONS sin autenticación.
- Las escrituras JSON tienen límite de tamaño; la carga de archivos tiene límite de 10 MB.

Access debe continuar protegiendo **todo el tráfico**. La validación dentro del Worker es una segunda barrera, no un reemplazo de Access.

## Variables y bindings

Configurar solo en Cloudflare, nunca en el repositorio:

- `ACCESS_TEAM_DOMAIN`: hostname del equipo Cloudflare Access, sin protocolo.
- `ACCESS_AUD`: AUD Tag de la aplicación Access.
- `ALLOWED_EMAILS`: correos autorizados separados por comas.
- `APP_ORIGIN`: origen HTTPS exacto de la interfaz de producción, sin barra final.
- `APP_ORIGINS` (opcional): orígenes HTTPS adicionales autorizados, separados por comas y sin barra final; usarlo para Preview sin sustituir `APP_ORIGIN`.
- `DB`: binding D1 de la base privada.
- `ASSETS`: binding al bucket R2 privado.

## Rutas implementadas en el código

- `GET /api/v1/session`: sesión autenticada.
- `/api/v1/drafts`: listar, crear y actualizar borradores.
- `/api/v1/catalog`: listar y administrar lanzamientos.
- `/api/v1/catalog/:id/tracks`: listar y administrar pistas.
- `/api/v1/lyrics`: administrar letras e historial de versiones.
- `/api/v1/editorial`: administrar historias, reflexiones, noticias y registros de lanzamiento.
- `/api/v1/assets`: listar, subir, abrir, descargar individualmente (`?download=1`) y eliminar archivos privados de R2.
- `/api/v1/catalog/:id/links`: administrar enlaces de plataformas por lanzamiento.
- `/api/v1/tracks/:id/links`: administrar enlaces de plataformas por canción.
- `GET /api/v1/backup`: exportar tablas de metadatos de D1 en JSON.

Todas las rutas requieren JWT válido de Access y correo permitido. Las escrituras requieren un origen exacto incluido en `APP_ORIGIN` o `APP_ORIGINS`. Nunca usar comodines. Cada hostname adicional también debe estar protegido por Cloudflare Access.

## Migraciones D1

Aplicar en orden y **solo si no están ya aplicadas**:

1. `0001_initial.sql` — borradores y auditoría.
2. `0002_editorial_items.sql` — contenido editorial.
3. `0003_assets.sql` — metadatos de archivos R2.
4. `0004_catalog.sql` — lanzamientos y pistas.
5. `0005_lyrics.sql` — letras e historial.
6. `0006_release_links.sql` — enlaces de plataformas por lanzamiento.
7. `0007_track_links.sql` — enlaces de plataformas por canción.
8. `0008_audiomack_release_links.sql` — amplía la restricción de plataformas de los enlaces por lanzamiento para incluir Audiomack, conservando los enlaces existentes.

No volver a ejecutar migraciones a ciegas ni borrar/recrear la base. Antes de aplicar migraciones, revisar el historial de D1. La migración 0008 es necesaria en cualquier base que ya haya aplicado 0006 y quiera guardar enlaces de Audiomack por lanzamiento.

## Consistencia entre D1, R2 y auditoría

- La subida guarda primero el objeto en R2 y después sus metadatos en D1. Si falla la inserción en D1, intenta borrar el objeto recién subido; si también falla esa limpieza, registra el fallo en los logs del Worker para recuperación manual.
- Al eliminar un archivo, primero desvincula portadas, después elimina el objeto R2 y finalmente sus metadatos D1. Si el borrado final de D1 falla, el registro puede permanecer aunque el objeto ya no exista; se puede reintentar la eliminación desde el Archivo.
- La escritura de auditoría es de mejor esfuerzo: un fallo en `audit_log` se registra en los logs del Worker, pero no convierte una operación de negocio ya completada en un error aparente para la interfaz. Por ello, un evento de auditoría puede faltar si D1 falla en ese momento.

## Integridad de relaciones del catálogo

- Al guardar una letra con pista, el Worker comprueba que la pista exista y deriva su lanzamiento real. Si se envía un lanzamiento distinto al de la pista, rechaza la operación (`lyric_track_release_mismatch`).
- Al eliminar una pista, desvincula `track_id` de las letras relacionadas y conserva `release_id`.
- Al eliminar un lanzamiento, desvincula las letras, elimina sus pistas y enlaces asociados y después elimina el lanzamiento, condicionado a su versión.
- Al eliminar un recurso usado como portada, limpia `cover_asset_id` y aumenta la versión del lanzamiento antes de retirar el recurso de D1/R2.
- Estos cambios están revisados en código, pero requieren pruebas reales con datos de prueba en D1/R2 antes de desplegar.

## Respaldo y límites

El endpoint de respaldo exporta registros de D1 y declara explícitamente que no incluye los objetos binarios de R2 ni admite restauración automática. Si falta cualquiera de las tablas esperadas, falla toda la exportación para no presentar un respaldo parcial como completo. El endpoint de recursos permite descargar cada objeto individualmente con autenticación, pero todavía no existe una exportación masiva/ZIP del bucket ni una restauración automatizada. El registro de auditoría actual incluye acciones, actor y resultado; no sustituye un sistema de monitoreo externo.

## Despliegue seguro

- El trabajo actual está aislado en `public-redesign-v1`.
- No modificar `main`, la rama de producción de Pages, DNS ni el sitio público.
- Antes de actualizar el Worker, comprobar qué versión está activa y qué migraciones ya se aplicaron.
- Después del despliegue, probar sesión, lecturas y escrituras con un registro de prueba no destructivo.
- No afirmar que un cambio está en producción hasta comprobar la versión desplegada en Cloudflare.
