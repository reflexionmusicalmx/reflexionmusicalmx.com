# RMX Studio — arquitectura y despliegue seguro

## Estado y separación de entornos

RMX Studio es un proyecto administrativo separado del sitio público. La interfaz está en `studio/`; su Pages Function `studio/functions/api/[[path]].js` reenvía las solicitudes mediante el Service Binding `RMX_API` al Worker privado `rmx-studio`.

El trabajo de código de esta etapa se mantiene en la rama `public-redesign-v1`. Las capturas y configuraciones revisadas anteriormente mostraban el proyecto Pages `rmx-studio-pages`, el Worker `rmx-studio`, el binding `RMX_API`, D1 `rmx-studio-db`, R2 `rmx-studio-assets` y una rama de producción Pages distinta (`universo-inmersivo-v1`). **No cambiar esa rama ni asumir que el código de esta rama ya está desplegado.**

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

El repositorio contiene seis migraciones. Antes de ejecutar cualquiera, revisar el historial de D1 y confirmar cuáles ya están aplicadas. No volver a ejecutarlas a ciegas, no eliminar tablas y no recrear la base.

- `0001_initial.sql`: borradores y auditoría.
- `0002_editorial_items.sql`: contenido editorial.
- `0003_assets.sql`: metadatos de recursos.
- `0004_catalog.sql`: lanzamientos y pistas.
- `0005_lyrics.sql`: letras e historial.
- `0006_release_links.sql`: enlaces de plataformas.

El orden es importante por las relaciones entre lanzamientos, pistas, letras y recursos. Si el historial no está claro, detenerse y comparar el esquema real antes de aplicar SQL.

## Capacidades del código

- Borradores en D1.
- Discografía y pistas en D1.
- Letras con historial de versiones en D1.
- Historias, reflexiones y otros contenidos editoriales en D1.
- Archivo de recursos privado en R2 con metadatos en D1.
- Portadas asociadas a lanzamientos.
- Enlaces de plataformas por lanzamiento.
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

- Los cambios en `public-redesign-v1` no implican que Pages o el Worker los hayan desplegado.
- No cambiar la rama de producción, no modificar `main`, no alterar DNS y no publicar datos al sitio público.
- Cualquier paso que cambie producción requiere revisión y autorización explícita.


### Relaciones de catálogo y letras
El Worker valida que una letra no se vincule a una pista de otro lanzamiento. La eliminación de pistas, lanzamientos y recursos de portada incluye pasos explícitos para limpiar las referencias relacionadas. Estas operaciones se han revisado estáticamente en la rama de trabajo; todavía requieren prueba real con datos de prueba en D1/R2 antes de desplegar.


## Habilitar Preview de forma segura (sin cambiar producción)

La rama de trabajo usa el hostname estable de Pages:
`https://public-redesign-v1.rmx-studio-pages.pages.dev`.

Para que las escrituras funcionen desde ese Preview, el Worker debe conservar `APP_ORIGIN=https://studio.reflexionmusicalmx.com` y añadir `APP_ORIGINS=https://public-redesign-v1.rmx-studio-pages.pages.dev`. No reemplazar `APP_ORIGIN` por el Preview: el código combina ambos valores y mantiene autorizado el origen de producción.

El hostname Preview también debe quedar protegido por Cloudflare Access. Añadir ese hostname como dominio de la aplicación Access existente que protege RMX Studio, conservando la misma política Allow y el mismo equipo/cuenta autorizados. Así se conserva el mismo AUD de la aplicación; no crear una aplicación Access independiente sin revisar antes la validación de audiencia del Worker.

No autorizar el hostname de un deployment efímero si se usará el alias estable de rama. No habilitar acceso público ni relajar la política de Access. Si Cloudflare no permite añadir el hostname a la aplicación existente, detenerse antes de crear otra aplicación o cambiar `ACCESS_AUD`.
