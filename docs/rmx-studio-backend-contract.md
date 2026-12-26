# RMX Studio — contrato del backend privado (v0)

## Estado
Especificación de implementación. No hay backend desplegado, OAuth configurado ni endpoints operativos. El repositorio actual es un sitio estático (HTML/JS y recursos); GitHub Pages no ejecuta un servidor privado. Por eso no se simula autenticación ni se colocan secretos en `studio/`.

## Decisión de seguridad
La aplicación de navegador será un cliente público por definición. Toda autorización, validación y operación privilegiada debe ejecutarse en un backend HTTPS separado. El backend será el único componente con acceso de escritura a GitHub.

## Componentes
1. Cliente web: interfaz `studio/`; sin secretos ni credenciales persistentes.
2. Proveedor de identidad: Google OpenID Connect Authorization Code Flow con PKCE.
3. Backend: Node.js LTS (o runtime equivalente) en un servicio HTTPS que permita variables secretas, logs y despliegues controlados.
4. Almacenamiento: base de datos privada para borradores y registro de auditoría. Los archivos se guardan en almacenamiento privado, no en el repositorio desde el navegador.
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

## Información necesaria para pasar de especificación a backend
El backend no debe implementarse ni desplegarse con valores inventados. Se requiere seleccionar el proveedor de alojamiento y confirmar que soporta HTTPS, variables secretas, Node.js/runtime, base de datos privada y control de acceso al despliegue. Después se registran los redirect URIs OAuth exactos y se configura la GitHub App. Ninguna clave o token debe compartirse en el chat.

## Estado actual del repositorio
- `studio/index.html`: prototipo visual sin autenticación ni persistencia.
- `studio/README.md`: límites del prototipo.
- `docs/rmx-studio-arquitectura-segura.md`: arquitectura general.
- Este documento: contrato y controles mínimos del backend.
