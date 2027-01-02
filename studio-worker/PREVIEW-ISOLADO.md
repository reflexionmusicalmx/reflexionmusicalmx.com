# Despliegue aislado de RMX Studio Preview

Objetivo: probar la API de la rama `studio-preview-aislado` desde Cloudflare Pages Preview sin modificar el Worker ni los bindings de Production.

## Límites de seguridad

- No editar, desplegar ni cambiar variables del Worker `rmx-studio` (Production).
- No cambiar el binding de Pages Production.
- No tocar DNS, Access de producción ni la base `rmx-studio-db`.
- El Worker de pruebas se llamará `rmx-studio-preview`.
- El binding de D1 `DB` del Worker de pruebas debe apuntar exclusivamente a `rmx-studio-db-test`.
- No enlazar el bucket R2 de producción. Las funciones de recursos pueden quedar sin binding durante la prueba de enlaces.

## 1. Crear Worker independiente

En Cloudflare > Workers & Pages:

1. Crear un Worker nuevo llamado `rmx-studio-preview`.
2. Abrir su editor de código y sustituir el contenido por el archivo `studio-worker/src/index.js` de esta rama.
3. Guardar y desplegar únicamente ese Worker nuevo.

No usar el botón Deploy dentro de `rmx-studio`.

## 2. Configurar el Worker de pruebas

En Settings > Bindings del Worker `rmx-studio-preview`:

- Añadir D1 database binding con variable `DB`.
- Seleccionar exclusivamente `rmx-studio-db-test`.
- No añadir binding `ASSETS` a ningún bucket de producción.

En Settings > Variables and Secrets, configurar los valores requeridos por el código de autenticación:

- `ACCESS_TEAM_DOMAIN`
- `ACCESS_AUD` correspondiente a la aplicación Access que protege el hostname Preview.
- `ALLOWED_EMAILS`
- `APP_ORIGIN` con el origen de producción conservado como valor base.
- `APP_ORIGINS` incluyendo el origen exacto de Pages Preview, separado por comas y sin comodines.

Los valores sensibles se copian/configuran directamente en Cloudflare; nunca se guardan en GitHub. Si el Preview usa una aplicación Access con otro AUD, usar el AUD de esa aplicación, no asumir que coincide con Production.

## 3. Enlazar solo Pages Preview

En Cloudflare Pages > `rmx-studio-pages` > Settings > Functions > Service bindings:

- Seleccionar el entorno **Preview**, no Production.
- Crear/actualizar el binding `RMX_API` para que apunte al Worker `rmx-studio-preview`.
- Dejar intacto el binding `RMX_API` del entorno Production, que debe seguir apuntando a `rmx-studio`.

Si el panel no permite separar bindings por entorno, detenerse y no cambiar el binding compartido.

## 4. Validación

Desde el hostname Preview:

1. Confirmar que la sesión autenticada responde.
2. Consultar enlaces de una canción existente (GET).
3. Guardar un enlace de prueba Audiomack en una canción de prueba (POST).
4. Confirmar que aparece en la lista (GET).
5. Eliminar únicamente ese enlace de prueba (DELETE).
6. Repetir la lectura de enlaces de un lanzamiento.

No utilizar canciones o lanzamientos reales para operaciones de escritura hasta confirmar que el usuario acepta el registro de prueba.

## 5. Reversión

Si algo falla, retirar o corregir únicamente el binding `RMX_API` del entorno Preview de Pages. No modificar el entorno Production ni su Worker.

## Nota sobre la función proxy

`studio/functions/api/[[path]].js` consume `context.env.RMX_API`; por eso el destino real depende del binding configurado para cada entorno de Pages. El código proxy no debe contener nombres de Workers ni URLs de destino específicos de Production.
