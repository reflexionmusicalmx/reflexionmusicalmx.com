# RMX Studio — Worker privado (fundación)

Este directorio contiene la primera base del backend. **No es todavía el backend completo ni está desplegado.**

## Estado

- Verifica la aserción `Cf-Access-Jwt-Assertion` mediante JWKS de Cloudflare Access.
- Comprueba issuer, audience, expiración, firma y allowlist de correo en el servidor.
- Expone `GET /api/v1/session`.
- Incluye operaciones iniciales de borradores con D1 y control optimista de versión.
- Registra creación, actualización y conflictos de versión en `audit_log` mediante operaciones D1 agrupadas.
- Rechaza peticiones JSON que no declaren `Content-Type: application/json` y no ofrece un atajo OPTIONS sin autenticación.
- No conecta GitHub, no importa el catálogo real, no recibe portadas y no publica cambios.
- El frontend `studio/index.html` aún no está conectado a esta API.

## Variables y binding obligatorios

Configurar en el entorno Worker, nunca en el repositorio:

- `ACCESS_TEAM_DOMAIN`: hostname de equipo, por ejemplo el hostname exacto `*.cloudflareaccess.com` que aparece en Access.
- `ACCESS_AUD`: Application Audience (AUD) Tag de la aplicación Access que protege este Worker.
- `ALLOWED_EMAILS`: lista separada por comas; inicialmente solo la cuenta aprobada por el propietario.
- `APP_ORIGIN`: origen HTTPS exacto de la interfaz cuando se conecte. Las escrituras se rechazan mientras no esté configurado.
- `DB`: binding D1 para la base de datos privada.

No se debe copiar aquí ningún token, secreto OAuth ni clave privada.

## D1

Aplicar `migrations/0001_initial.sql` a una base D1 nueva. El binding debe llamarse `DB`.

## Rutas

- `GET /api/v1/session` — identidad mínima validada.
- `GET /api/v1/drafts` — últimos 100 borradores.
- `POST /api/v1/drafts` — crea borrador; requiere Origin exacto.
- `PUT /api/v1/drafts/:id` — actualiza con control de versión; requiere Origin exacto.

Las operaciones de creación y actualización registran actor, acción, entidad, fecha y resultado en `audit_log`. Los logs no guardan el contenido de los borradores.
- `GET /api/v1/catalog` — responde 501 hasta implementar una importación validada.

Todas las rutas requieren JWT válido de Access y correo presente en `ALLOWED_EMAILS`. El perímetro de Access debe seguir habilitado para todo el tráfico.

## Antes de desplegar

1. Confirmar en Access el hostname de equipo y el AUD Tag exacto de la aplicación.
2. Confirmar que la política Allow de Access contiene únicamente el correo autorizado.
3. Crear D1 y aplicar la migración.
4. Configurar `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `ALLOWED_EMAILS` y el binding `DB` en Cloudflare.
5. Definir el origen final de la interfaz y configurar `APP_ORIGIN`.
6. Ejecutar pruebas de firma JWT, rechazo 401/403, Origin, límites y conflictos 409.
7. Desplegar solo después de revisar que el Worker está protegido con Access para **All traffic**.

No crear DNS, no conectar el dominio público, no desplegar el frontend público y no modificar `main`. No hay endpoint de merge ni publicación.
