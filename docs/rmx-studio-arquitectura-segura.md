# RMX Studio — Arquitectura segura y plan de implementación

Estado: diseño técnico inicial (sin despliegue)
Rama de trabajo: `universo-inmersivo-v1`
Repositorio: `reflexionmusicalmx/reflexionmusicalmx.com`

## 1. Objetivo

Crear un centro de control editorial privado, cómodo desde celular, para administrar el catálogo y los contenidos de Reflexión Musical MX sin editar directamente la web pública y sin exponer credenciales.

RMX Studio no reemplaza el sitio público. Es una herramienta administrativa separada. Guardar un borrador no publica cambios.

## 2. Alcance de la primera versión

### Incluido en el MVP
- Acceso privado con identidad Google y lista explícita de cuentas autorizadas.
- Panel de inicio con resumen del catálogo y estado de borradores.
- Alta y edición de álbumes, sencillos/EP y pistas.
- Edición de enlaces de plataformas.
- Carga y selección de portadas desde el teléfono.
- Editor de letras con vista previa y validación de coincidencia de títulos.
- Guardado como borrador y registro de cambios.
- Vista previa de los cambios antes de solicitar su incorporación al sitio.

### Fuera del MVP
- Publicación automática en producción.
- Edición directa de la rama `main`.
- Gestión de credenciales desde el navegador.
- Reproductores externos nuevos.
- Automatización de distribución a plataformas musicales.

## 3. Arquitectura recomendada

**Interfaz privada (RMX Studio)**
- Aplicación web adaptable a móvil.
- Inicio de sesión Google mediante OAuth/OIDC.
- La interfaz nunca recibe tokens de GitHub ni secretos de servidor.
- Controles de sesión, cierre de sesión y protección contra solicitudes falsificadas.

**API/backend privado — Cloudflare Workers**
- Cloudflare Access protege el Worker antes de aceptar solicitudes.
- Integración Google como proveedor de identidad y política Allow para cuentas expresamente autorizadas.
- El Worker valida la aserción JWT de Access y aplica su propia allowlist en cada operación; ocultar botones no cuenta como control de acceso.
- Valida todos los campos, tipos, tamaños, extensiones y permisos.
- Aplica límites de frecuencia y registra acciones administrativas.
- Mantiene los secretos en variables protegidas/secret manager del entorno servidor.
- Es el único componente autorizado a comunicarse con GitHub.

**Almacenamiento editorial — Cloudflare D1**
- Base de datos SQL privada para borradores, metadatos y auditoría.
- Almacenamiento privado de imágenes; validar tipo real, dimensiones y tamaño, y generar nombres no predecibles.
- No usar una hoja pública ni enlaces abiertos como base de datos administrativa.
- Si se elige Google Sheets/Drive, restringir acceso a cuentas autorizadas y tratarlo como almacenamiento de contenido, nunca como almacén de tokens.

**Secretos — Cloudflare Worker Secrets**
- Claves privadas y credenciales de GitHub App solo como secretos del Worker.

**GitHub**
- El backend genera cambios únicamente en `universo-inmersivo-v1` durante desarrollo.
- Token de GitHub con permisos mínimos y limitado al repositorio; preferir GitHub App con permisos de Contents necesarios y expiración/rotación gestionada.
- Nunca incluir tokens en JavaScript, HTML, Apps Script público, hojas, logs o almacenamiento del navegador.
- Los cambios se presentan como diff/PR para revisión. No se habilita merge automático a `main`.

## 4. Flujo de cambios

1. El usuario inicia sesión.
2. El servidor valida identidad, cuenta permitida y sesión.
3. El usuario crea o edita un borrador.
4. El servidor valida los datos y guarda una versión recuperable.
5. RMX Studio muestra una vista previa y un resumen de diferencias.
6. El usuario solicita preparar el cambio.
7. El backend escribe en la rama de trabajo o prepara un PR, según la fase.
8. Se ejecutan validaciones: estructura de datos, enlaces, referencias de portadas, duplicados y sintaxis.
9. El usuario revisa el resultado.
10. Cualquier incorporación a `main`, merge o publicación requiere aprobación explícita y separada.

## 5. Modelo de contenido inicial

El modelo debe conservar compatibilidad con la estructura actual de `datos.js`:

### Lanzamiento
- `type`: `album` o `single`
- `title`: título visible
- `img`: ruta relativa de portada
- `tracks[]`: lista ordenada de pistas
- `links`: enlaces por plataforma

### Pista
- `name`: título de la pista
- `url`: URL de YouTube Music/YouTube usada actualmente
- Identificador interno estable recomendado para futuras relaciones (no depender solo del título).

### Letra
- Relación con identificador de pista; durante la migración, usar coincidencia exacta de título y reportar ambigüedades.
- `text`: letra en texto plano.
- `status`: borrador/revisada.
- No inventar letras faltantes ni sobrescribir entradas existentes sin confirmación.

### Portada
- Archivo original, nombre seguro, formato validado, dimensiones, texto alternativo y referencia de uso.
- Mantener rutas compatibles con las referencias actuales hasta que se apruebe una migración.

### Plataformas
- Enlaces separados por proveedor.
- Conservar enlaces externos de SoundCloud como enlaces de plataforma aunque se retire el reproductor incrustado que no funciona.

## 6. Seguridad mínima obligatoria

- Lista permitida de usuarios; denegar por defecto.
- MFA/2FA habilitada en las cuentas Google autorizadas.
- OAuth con scopes mínimos; no pedir ni almacenar contraseñas.
- Cookies de sesión seguras: HttpOnly, Secure, SameSite apropiado; expiración y revocación.
- Protección CSRF, validación de origen y límites de frecuencia.
- Validación del lado servidor para cada operación.
- Escaneo/validación de archivos de imagen y límites de carga.
- Secretos solo en servidor, con rotación y revocación documentadas.
- Logs de auditoría sin tokens, contraseñas ni letras privadas innecesarias.
- Copias de seguridad y restauración probada.
- Dependencias fijadas y actualizaciones de seguridad revisadas.
- No exponer el backend ni los datos de borradores al público.

## 7. Decisión sobre herramientas

No conectar todavía AppSheet, Apps Script ni un servicio externo con permisos de escritura. Primero se debe validar el flujo OAuth, el backend y el modelo de permisos. AppSheet no forma parte de la arquitectura elegida. El alojamiento elegido es Cloudflare Workers + Access + D1; no se debe poner un token de GitHub en el navegador.

Los dos endpoints de Apps Script ya detectados en la web pública deben auditarse por separado antes de reutilizarlos. Su presencia no demuestra dónde guardan los datos ni que tengan controles suficientes.

## 8. Compatibilidad y salvaguardas del sitio

- No tocar `main`, GitHub Pages ni el dominio durante el prototipo.
- Mantener el sistema solar y el reproductor de YouTube como funcionalidades existentes.
- La retirada del reproductor incrustado de SoundCloud se realizará solo en la rama de trabajo y después de validar qué código depende de él; los enlaces de SoundCloud en plataformas se conservan.
- No cambiar el formato de `datos.js` ni `letras.js` hasta disponer de exportador, validación y pruebas de regresión.
- El catálogo revisado contiene álbumes/sencillos con `img`, `title`, `tracks` y `links`; las pistas usan `name` y `url`. `letras.js` relaciona letras por el nombre exacto de la pista, por lo que se debe introducir un identificador estable gradualmente.

## 9. Pruebas de aceptación

- Una cuenta no autorizada no puede iniciar una sesión administrativa ni consultar la API.
- Un usuario autorizado puede crear, editar, previsualizar y recuperar un borrador desde móvil.
- Archivos no permitidos, demasiado grandes o con contenido inválido se rechazan.
- Los cambios no llegan a `main` ni se publican al guardar.
- El diff generado coincide con el borrador aprobado.
- Los datos actuales pueden importarse y exportarse sin perder pistas ni enlaces.
- La página pública conserva sistema solar, catálogo, reproducción de YouTube, letras y navegación.
- Los enlaces externos de SoundCloud siguen visibles aunque el reproductor incrustado se retire.
- Se puede restaurar una versión anterior desde una copia o historial comprobado.

## 10. Próximas etapas

**Etapa A — Diseño y verificación:** completada en cuanto a la selección de plataforma: Cloudflare Workers + Access + D1. Falta crear la cuenta/proyecto y configurar el proveedor Google y la política de acceso.

**Etapa B — Prototipo privado:** construir la interfaz móvil sin acceso de escritura a GitHub; usar datos de prueba y validar navegación, formularios y experiencia.

**Etapa C — Integración controlada:** conectar el backend con GitHub App o credencial de mínimo alcance, escribir solo en rama de trabajo y generar vista previa/diff.

**Etapa D — Pruebas y aprobación:** pruebas de seguridad, regresión funcional, restauración y aprobación explícita antes de cualquier PR a `main`.

## 11. Decisiones que requieren confirmación

Antes de habilitar el acceso real se debe confirmar:
- Qué cuenta(s) Google estarán autorizadas (no compartir direcciones ni credenciales aquí si no es necesario; se configuran en el proveedor).
- Dónde se alojará el backend privado y cómo se administrarán sus secretos.
- Si el almacenamiento editorial será base de datos privada o Google Workspace restringido.
- Qué método de despliegue de vista previa se utilizará, sin tocar producción.

**Regla permanente:** RMX Studio puede preparar cambios; no puede publicar en producción por sí solo.
