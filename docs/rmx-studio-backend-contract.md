# RMX Studio — contrato del backend privado (v0)

## Estado
Especificación de implementación con una primera base de Worker ya preparada en `studio-worker/`. No hay backend desplegado, D1 conectado ni endpoints operativos en producción. La integración Google de Cloudflare Access y la política Allow inicial se configuraron en el panel; todavía falta asociar el Worker y verificar sus variables y binding. El repositorio público sigue siendo un sitio estático; no se colocan secretos en `studio/`.

## Plataforma seleccionada

**Cloudflare Workers + Cloudflare Access + D1**.

Motivo: permite proteger un Worker directamente con Access, integrar Google como proveedor de identidad, mantener la lógica sensible en el Worker y usar D1 como base SQL administrada. Evita añadir un servidor tradicional que haya que mantener. Cloudflare Access ofrece un nivel gratuito para equipos pequeños; Workers tiene un plan de pago publicado desde USD 5/mes. Los precios y límites deben revisarse al crear la cuenta.

- Access: aplicación privada delante del Worker; proveedor Google; política Allow limitada a la cuenta autorizada; denegación por defecto.
- Worker: API backend; valida el JWT de Access en cada petición sensible y verifica identidad/claims esperados; aplica allowlist propia en el servidor.
- D1: borradores, metadatos y auditoría. No guardar tokens ni secretos en tablas.
- Worker Secrets: secretos de GitHub App y claves privadas, nunca variables del frontend ni repositorio.
- R2: opcional más adelante para imágenes, con acceso privado y cargas validadas; no se activa en el MVP hasta definir retención y copias.
- Proyecto y hostname independientes del sitio público; no cambiar DNS ni GitHub Pages de producción durante el prototipo.

## Decisión de seguridad
La aplicación de navegador será un cliente público por definición. Toda autorización, validación y operación privilegiada debe ejecutarse en un backend HTTPS separado. El backend será el único componente con acceso de escritura a GitHub.

## Componentes
1. Cliente web: interfaz `studio/`; sin secretos ni credenciales persistentes.
2. Proveedor de identidad: Google OpenID Connect Authorization Code Flow con PKCE.
3. Backend: Cloudflare Worker independiente, protegido por Cloudflare Access.
4. Almacenamiento: D1 para borradores y registro de auditoría. Las imágenes podrán pasar a R2 privado en una fase posterior; nunca se suben al repositorio desde el navegador.
5. GitHub: integración de servidor con GitHub App preferida; instalación restringida al repositorio y permisos mínimos.

## Rutas propuestas

| Método | Ruta | Propósito | Requiere sesión |
|---|---|---|---|
| GET | `/api/v1/session` | Estado de sesión y perfil mínimo | Sí |
| POST | `/api/v1/auth/logout` | Cerrar sesión y revocar cookie | Sí |
| GET | `/api/v1/catalog` | Leer catálogo autorizado | Sí |
| GET | `/api/v1/drafts` | Listar borradores | Sí |
| POST | `/api/v1/drafts` | Crear borrador | Sí |
| PUT | `/api/v1/drafts/:id` | Actualizar borrador con control de versión | Sí |
| POST | `/api/v1/uploads` | Subir portada validada | Sí |
| POST | `/api/v1/changes/preview` | Validar y generar diff | Sí |
| POST | `/api/v1/changes/prepare` | Preparar commit/PR en rama de trabajo | Sí |

No se define una ruta de publicación ni de merge automático.

## Autenticación y autorización
- OIDC Authorization Code + PKCE; validar firma, issuer, audience, nonce, expiración y estado.
- Autorizar por lista explícita de subject IDs de Google; no confiar solo en que el usuario haya iniciado sesión.
- Denegar por defecto y verificar autorización en cada endpoint.
- Cookie de sesión aleatoria, opaca, `HttpOnly`, `Secure`, `SameSite=Lax` (o más estricto si el flujo lo permite), con expiración corta y rotación.
- No guardar access tokens en localStorage/sessionStorage.
- CSRF token para operaciones mutables; validar Origin/Referer y métodos.
- Rate limiting y protección contra fuerza bruta.
- Cierre de sesión invalida la sesión del lado servidor.
- MFA debe estar habilitado en las cuentas autorizadas de Google.

## Validación de datos
- Validar esquema y longitud de todos los campos en servidor.
- Tipos de lanzamiento permitidos: `album`, `single`; títulos y nombres con límites de longitud.
- URLs solo HTTPS y hosts permitidos por plataforma (YouTube, Spotify, Apple Music, Amazon Music, SoundCloud, u otros aprobados explícitamente).
- Rechazar HTML/JS ejecutable en letras; tratar texto como texto plano.
- No aceptar rutas de archivo arbitrarias; el servidor asigna nombres y rutas.
- Detección de duplicados y control optimista de versión para evitar sobrescrituras.
- Para imágenes: inspeccionar magic bytes, decodificar y volver a codificar, limitar tamaño/dimensiones, rechazar SVG/HTML y eliminar metadatos EXIF cuando proceda.

## Secretos y GitHub
- Credenciales de GitHub solo en secret manager/variables protegidas del backend.
- Preferir GitHub App instalada solo en este repositorio, con permisos Contents necesarios y expiración de tokens.
- Si temporalmente se usa PAT, fine-grained, solo este repo y solo permisos indispensables; no usar PAT clásico.
- Backend fija la rama permitida a `universo-inmersivo-v1`; no aceptar branch, owner o repo arbitrarios desde el cliente.
- Antes de escribir, leer SHA actual y usar actualización condicional; evitar force push.
- El backend crea commit o PR de revisión; nunca mergea a `main`.
- Auditar actor, hora, acción, entidad, resultado y hash de cambio; nunca registrar tokens ni contenido sensible innecesario.

## Respuestas de error
- `401`: sesión ausente o vencida.
- `403`: cuenta autenticada no autorizada o acción prohibida.
- `409`: conflicto de versión / modificación concurrente.
- `413`: archivo demasiado grande.
- `422`: datos inválidos.
- `429`: límite de solicitudes excedido.
- Errores internos no revelan secretos, stack traces ni detalles de infraestructura.

## Pruebas obligatorias antes de habilitar datos reales
1. Usuario no incluido en allowlist recibe 403.
2. Cookie sin HttpOnly/Secure o sesión expirada no autoriza operaciones.
3. CSRF y Origin inválido son rechazados.
4. El cliente no puede seleccionar otro repositorio o rama.
5. Token GitHub no aparece en bundles, respuestas, logs ni navegador.
6. Upload de archivos falsos, SVG/HTML, sobredimensionados o corruptos se rechaza.
7. Actualización concurrente produce 409 y no pierde cambios.
8. El flujo solo prepara cambios en `universo-inmersivo-v1`.
9. No existe ruta pública de merge/publicación.
10. Se prueba recuperación de base de datos y borradores.

## Despliegue previsto

1. Cuenta Cloudflare creada y Zero Trust inicializado.
2. Google configurado como IdP y prueba de conexión correcta; política Allow `RMX Studio - Acceso autorizado` creada para la cuenta Gmail elegida.
3. Preparar el Worker; falta crearlo/desplegarlo y protegerlo con Access para All traffic.
4. Configurar validación JWT de Access en el Worker, además de allowlist de identidad; no confiar solo en la protección perimetral.
5. Crear D1 y aplicar migraciones con permisos mínimos.
6. Crear secretos del Worker para la GitHub App; no pegar claves en el chat ni guardarlas en Git.
7. Conectar primero un entorno de prueba y verificar denegación para usuarios no autorizados.

## Información necesaria para pasar de especificación a backend
La plataforma ya está seleccionada. La cuenta Cloudflare, el proveedor Google y la política Allow inicial ya se configuraron manualmente. Para activar el entorno real faltan el hostname y AUD exactos de Access, D1, variables del Worker, origen de la interfaz, pruebas y posterior GitHub App de mínimo privilegio. Los identificadores y secretos OAuth se introducen directamente en Cloudflare, nunca en el chat. No se debe pedir ni copiar ninguna contraseña, token o clave privada al chat.

## Estado actual del repositorio
- `studio-worker/src/index.js`: base de API privada con validación de JWT de Access, allowlist de correo y rutas iniciales de borradores; pendiente de configuración y pruebas en Cloudflare.
- `studio-worker/migrations/0001_initial.sql`: esquema D1 inicial para borradores y auditoría.
- `studio-worker/README.md`: configuración pendiente y puertas de seguridad antes de desplegar.
- `studio/index.html`: prototipo visual sin autenticación ni persistencia.
- `studio/README.md`: límites del prototipo.
- `docs/rmx-studio-arquitectura-segura.md`: arquitectura general.
- Este documento: contrato y controles mínimos del backend.
