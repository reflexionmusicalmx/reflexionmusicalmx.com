# RMX Studio — prototipo de interfaz

Este directorio contiene una maqueta navegable de la interfaz administrativa.

## Abrir
Abre `index.html` en un navegador moderno o utiliza una vista previa aislada de la rama `universo-inmersivo-v1`. No se ha configurado despliegue ni dominio.

## Límites importantes
- No tiene autenticación ni autorización.
- No se debe tratar como aplicación privada ni publicar como panel administrativo.
- No se conecta a Google, Drive, Sheets, Apps Script ni GitHub API.
- No escribe en `datos.js`, `letras.js` ni en la web pública.
- Los cambios de catálogo y letras son simulaciones en memoria y se pierden al recargar.
- La selección de portada solo genera una vista previa local temporal; no sube archivos.
- Los datos del resumen reflejan el inventario de la auditoría, mientras que la tabla de lanzamientos es ilustrativa y parcial.

## Próximo paso técnico
Diseñar e implementar el backend privado y el flujo OAuth antes de añadir cualquier operación real de lectura/escritura. Mantener secretos exclusivamente en el servidor, restringir usuarios y no habilitar publicación automática.
