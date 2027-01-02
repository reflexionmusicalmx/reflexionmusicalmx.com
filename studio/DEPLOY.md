# RMX Studio — arquitectura y despliegue seguro

## Estado y separación de entornos

RMX Studio es un proyecto administrativo separado del sitio público. La interfaz está en `studio/`; su Pages Function `studio/functions/api/[[path]].js` reenvía las solicitudes al Worker mediante Service Bindings.

El código de RMX Studio se mantiene en la rama `studio-navegacion-ventanas`. El rediseño del sitio público permanece separado en `public-redesign-v1`; no mezclar ambas ramas. **No modificar `main`, producción, DNS, Access ni bindings productivos.**

## Flujo de solicitudes

1. El navegador llama rutas relativas `/api/*` en el origen Pages.
2. La Pages Function selecciona el binding según `RMX_ENV`:
   - `RMX_ENV=preview`: exige `RMX_API_PREVIEW`.
   - cualquier otro valor: utiliza el binding de producción existente `RMX_API`.
3. El Worker valida JWT de Cloudflare Access, correo autorizado y origen de escritura.
4. D1 almacena metadatos y R2 almacena archivos privados.

**Protección fail-closed:** si `RMX_ENV=preview` está definido y falta `RMX_API_PREVIEW`, la función responde `503 preview_api_binding_not_configured`; nunca hace fallback al Worker productivo.

## Configuración existente de producción (no modificar)

- Pages: `rmx-studio-pages`, raíz `studio`, salida `.`, sin comando de build.
- Pages Service Binding `RMX_API` → Worker productivo `rmx-studio`.
- Worker productivo D1 `DB` → `rmx-studio-db`.
- Worker productivo R2 `ASSETS` → `rmx-studio-assets`.

## Configuración requerida para Preview (pendiente de realizar en Cloudflare)

En Pages → `rmx-studio-pages` → Settings → Functions → Preview (no Production):

- Variable `RMX_ENV` = `preview`.
- Service Binding `RMX_API_PREVIEW` → Worker de pruebas dedicado (nombre propuesto: `rmx-studio-preview`).

El Worker de pruebas debe ejecutar el mismo código de `studio-worker/src/index.js), pero con bindings exclusivos:
- D1 `DB` → `rmx-studio-db-test`.
- R2 `ASSETS` → bucket de pruebas dedicado. No usar `rmx-studio-assets`.

No apuntar `RMX_API_PREVIEW` al Worker `rmx-studio`. No copiar secretos al repositorio. Mantener Cloudflare Access activo y autorizar el hostname Preview exacto en las comprobaciones de origen del Worker de pruebas. No añadir dominios amplios ni comodines.

**Importante:** el cambio de código por sí solo no crea ni configura el Worker de pruebas, el binding de Pages ni el bucket R2. Hasta que esos tres recursos estén configurados, Preview debe fallar con 503 en lugar de acceder a producción.

## Migraciones D1

El repositorio contiene ocho migraciones. Antes de ejecutar cualquiera, revisar el historial de D1 y confirmar cuáles ya están aplicadas. No volver a ejecutarlas a ciegas, no eliminar tablas y no recrear la base.

- `0001_initial.sql`: borradores y auditoría.
- `0002_editorial_items.sql`: contenido editorial.
- `0003_assets.sql`: metadatos de recursos.
- `0004_catalog.sql`: lanzamientos y pistas.
- `0005_lyrics.sql`: letras e historial.
- `0006_release_links.sql`: enlaces por lanzamiento.
- `0007_track_links.sql`: enlaces por canción.
- `0008_audiomack_release_links.sql`: incluye Audiomack conservando enlaces existentes.

Aplicar migraciones solo a la base de pruebas después de revisar el historial. No aplicarlas a producción.

## Capacidades del código

- Borradores en D1.
- Discografía y pistas en D1.
- Letras con historial de versiones.
- Contenido editorial.
- Archivo privado R2 con metadatos D1.
- Portadas y enlaces de plataformas por lanzamiento y canción.
- Exportación JSON de metadatos D1.

El respaldo JSON no incluye archivos binarios R2 ni admite restauración automática.

## Secuencia de pruebas

Solo después de verificar que Preview responde a través del Worker de pruebas y que sus bindings son los de prueba:

1. Abrir RMX Studio pasando por Cloudflare Access.
2. Comprobar sesión y lectura de catálogo/letras.
3. Crear un borrador de prueba, recargar y confirmar persistencia.
4. Crear y editar lanzamiento y pista de prueba.
5. Subir y abrir una imagen de prueba.
6. Guardar y eliminar un enlace HTTPS de prueba.
7. Crear y editar una letra y revisar historial.
8. Exportar el respaldo JSON.

No usar registros reales para pruebas destructivas.

## Estado de despliegue

Los cambios en `studio-navegacion-ventanas` no implican que Worker o bindings estén desplegados. El Preview de Pages ya fue identificado, pero el Worker al que estaba conectado utilizaba bindings de producción. No declarar el aislamiento terminado hasta comprobar la ruta completa Pages Preview → Worker Preview → D1 test y R2 test.
