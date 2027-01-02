# RMX Studio — arquitectura y despliegue seguro

## Estado y separación de entornos

RMX Studio es un proyecto administrativo separado del sitio público. La interfaz está en `studio/`; su Pages Function `studio/functions/api/[[path]].js` reenvía las solicitudes mediante el Service Binding `RMX_API` al Worker privado `rmx-studio`.

El código de RMX Studio se mantiene en la rama `studio-navegacion-ventanas`. El rediseño del sitio público permanece separado en `public-redesign-v1`; no mezclar ambas ramas. Las capturas anteriores identificaban Pages `rmx-studio-pages`, Worker `rmx-studio`, binding `RMX_API`, D1 de producción `rmx-studio-db` y R2 `rmx-studio-assets`. La base de pruebas identificada es `rmx-studio-db-test`. **No modificar los bindings existentes, no migrar producción y no asumir que esta rama ya está desplegada.**

## Flujo de solicitudes

1. El navegador llama rutas relativas `/api/*` en el origen Pages.
2. `studio/functions/api/[[path]].js` reenvía la solicitud mediante `RMX_API`.
3. El Worker valida el JWT de Cloudflare Access, el correo autorizado y el origen de escritura.
4. D1 almacena los metadatos; R2 almacena los archivos binarios en un bucket privado.

No habilitar acceso público al bucket R2. No crear DNS ni vincular el dominio público para esta tarea.

## Configuración que debe existir

- Pages: proyecto `rmx-studio-pages`, raíz `studio`, salida `.`, sin comando de build.
- Pages Service Binding: `RMX_API` → Worker `rmx-studio`.
- Worker D1 binding: `DB` → `rmx-studio-db`.
- Worker R2 binding: `ASSETS` → `rmx-studio-assets`.
- Worker variables: `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `ALLOWED_EMAILS`, `APP_ORIGIN` y, solo para previews autorizadas, `APP_ORIGINS` (lista separada por comas).
- Cloudflare Access: mantener protección para todo el tráfico y política Allow limitada a las cuentas autorizadas.

Los nombres anteriores reflejan la configuración revisada en capturas anteriores; antes de modificar algo, confirmar que siguen siendo los nombres y bindings activos. Nunca copiar los valores secretos al repositorio o al chat.

## Migraciones D1

El repositorio contiene ocho migraciones. Antes de ejecutar cualquiera, revisar el historial de D1 y confirmar cuáles ya están aplicadas. No volver a ejecutarlas a ciegas, no eliminar tablas y no recrear la base.

- `0001_initial.sql`: borradores y auditoría.
- `0002_editorial_items.sql`: contenido editorial.
- `0003_assets.sql`: metadatos de recursos.
- `0004_catalog.sql`: lanzamientos y pistas.
- `0005_lyrics.sql`: letras e historial.
- `0006_release_links.sql`: enlaces de plataformas por lanzamiento.
- `0007_track_links.sql`: enlaces de plataformas por canción.
- `0008_audiomack_release_links.sql`: amplía las plataformas permitidas para enlaces por lanzamiento e incluye Audiomack, conservando los enlaces existentes.

El orden es importante por las relaciones entre lanzamientos, pistas, letras y recursos. La migración 0008 debe aplicarse solo a la base de pruebas después de revisar el historial. No aplicarla a producción.

## Capacidades del código

- Borradores en D1.
- Discografía y pistas en D1.
- Letras con historial de versiones en D1.
- Historias, reflexiones y otros contenidos editoriales en D1.
- Archivo de recursos privado en R2 con metadatos en D1.
- Portadas asociadas a lanzamientos.
- Enlaces de plataformas por lanzamiento y por canción.
- Plataformas compatibles: Spotify, YouTube, YouTube Music, Apple Music, Amazon Music, SoundCloud, Deezer, Tidal y Audiomack.
- Exportación JSON de metadatos D1.

El respaldo JSON **no incluye los archivos binarios de R2 ni admite restauración automática**. Incluye un manifiesto que declara las tablas exportadas y estas limitaciones. Si falta una tabla esperada, la exportación falla completa en lugar de ocultar la ausencia y generar un archivo parcial. Los objetos R2 requieren una copia independiente del bucket.

## Secuencia de pruebas recomendada

Después de confirmar despliegue y migraciones:

1. Abrir RMX Studio pasando por Cloudflare Access.
2. Comprobar el indicador de sesión.
3. Leer el catálogo y las letras.
4. Crear un borrador de prueba, recargar y confirmar persistencia.
5. Crear un lanzamiento de prueba y una pista; después editar y verificar.
6. Subir una imagen de prueba, abrirla desde el archivo privado y confirmar persistencia.
7. Asociar la imagen a un lanzamiento de prueba.
8. Guardar y eliminar un enlace HTTPS de prueba.
9. Crear y editar una letra y revisar el historial.
10. Exportar el respaldo JSON y comprobar que contiene metadatos, no archivos binarios.

No usar registros reales para pruebas destructivas. No eliminar datos existentes como parte de la verificación.

## Límites de esta rama

- Los cambios de RMX Studio en `studio-navegacion-ventanas` no implican que Pages o el Worker los hayan desplegado.
- El rediseño público permanece en `public-redesign-v1`.
- No cambiar `main`, los bindings existentes, la rama de producción, DNS ni publicar datos al sitio público.
- Cualquier paso que cambie producción requiere revisión y autorización explícita.


### Relaciones de catálogo y letras
El Worker valida que una letra no se vincule a una pista de otro lanzamiento. La eliminación de pistas, lanzamientos y recursos de portada incluye pasos explícitos para limpiar las referencias relacionadas. Estas operaciones se han revisado estáticamente en la rama de trabajo; todavía requieren prueba real con datos de prueba en D1/R2 antes de desplegar.


## Habilitar Preview de forma segura (sin cambiar producción)

El Preview específico de RMX Studio para `studio-navegacion-ventanas` todavía no está verificado. No asumir que el hostname de `public-redesign-v1` corresponde a esta rama ni que el código ya está desplegado.

Antes de probar, solo se debe comprobar en Cloudflare qué Preview existe y qué bindings están asociados. Mantener intactos los bindings actuales, `APP_ORIGIN`, `APP_ORIGINS`, Cloudflare Access, DNS y producción. No crear tokens, aplicaciones Access ni configuraciones adicionales como parte de esta revisión.
