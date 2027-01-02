# RMX Studio — centro de control privado

Esta carpeta contiene la interfaz administrativa de RMX Studio. **Ya no es una maqueta aislada**: utiliza una Pages Function como proxy de mismo origen hacia el Worker privado `rmx-studio`.

## Módulos conectados

- **Sesión:** consulta `GET /api/v1/session`; la identidad se valida de nuevo en el Worker.
- **Borradores:** crear, editar y recuperar registros privados en D1.
- **Discografía:** crear, editar y eliminar álbumes, sencillos y EP; administrar pistas.
- **Letras:** crear, editar y consultar historial de versiones; asociar a lanzamiento y pista.
- **Contenido editorial:** historias, reflexiones, lanzamientos y noticias en estado privado.
- **Archivo de recursos:** subir, listar, abrir, descargar individualmente y eliminar archivos privados en R2.
- **Portadas:** subir imágenes y asignarlas a lanzamientos.
- **Plataformas:** guardar y eliminar enlaces externos por lanzamiento y por canción; incluye Audiomack.
- **Respaldo:** exportar metadatos de D1 en JSON.

## Arquitectura

1. El navegador solicita rutas relativas `/api/*`.
2. `functions/api/[[path]].js` reenvía la solicitud al Worker mediante el Service Binding `RMX_API`.
3. El Worker valida la aserción JWT de Cloudflare Access y la lista de correos autorizados.
4. D1 conserva metadatos y R2 conserva archivos binarios. El bucket debe permanecer privado.

## Límites importantes

- Guardar en RMX Studio **no publica** ni modifica automáticamente el sitio público.
- El respaldo JSON incluye metadatos de D1, pero no copia los archivos binarios de R2 ni ofrece restauración automática. Desde el Archivo se puede descargar cada recurso individualmente para conservar una copia externa.
- El archivo acepta los tipos y tamaños definidos por el Worker; el límite actual es 10 MB por archivo.
- La disponibilidad real depende de que Pages, su Service Binding, el Worker, Access, D1, R2 y las migraciones estén configurados y desplegados correctamente.
- No abrir `index.html` directamente como archivo local para probar la API: debe accederse a través del sitio Pages protegido por Access.

## Rama y despliegue

El trabajo de RMX Studio se realiza en `studio-navegacion-ventanas`; el rediseño público se mantiene separado en `public-redesign-v1`. No cambiar `main`, los bindings existentes ni la rama de producción del proyecto Pages. No desplegar a producción como parte de esta tarea. Revisar `DEPLOY.md` antes de cualquier operación en Cloudflare.

## Seguridad

No guardar secretos, tokens ni valores de Access en este repositorio. Mantener Cloudflare Access activo para todo el tráfico del Worker y limitar `ALLOWED_EMAILS` a las cuentas autorizadas.
