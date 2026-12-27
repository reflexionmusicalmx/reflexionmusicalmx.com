# Rediseño público v2 — Reflexión Musical MX

Esta carpeta contiene una **propuesta visual aislada** del nuevo sitio público.

## Vista previa local
Abre `index.html` mediante un servidor estático desde la raíz del repositorio (por ejemplo, Live Server) para que pueda cargar `../datos.js` y las portadas de `../images/`.

## Qué incluye esta primera propuesta
- Portada editorial con el concepto «Eres lo que escuchas».
- Identidad visual oscura con acentos amarillo, azul, fucsia y naranja.
- Diseño adaptable a escritorio y móvil.
- Catálogo conectado al archivo existente `datos.js`, con búsqueda y filtros de álbumes y sencillos/EP.
- Ficha de cada lanzamiento con portada, lista de pistas y enlaces de plataformas.
- Reproducción integrada de pistas que incluyen un ID de vídeo de YouTube; enlaces externos para pistas que usan listas o plataformas distintas.
- Visualización de las letras existentes en `letras.js` cuando el título coincide exactamente con la pista.
- Enlaces de escucha derivados de los enlaces ya registrados en el catálogo.

## Límites de esta fase
- Es una propuesta de diseño y navegación, no sustituye el sitio actual.
- No modifica `index.html`, `datos.js`, `letras.js`, el reproductor ni el sistema solar originales.
- Todavía no integra el reproductor persistente, letras, historias/reflexiones por canción, compartir frases ni todas las experiencias interactivas actuales.
- No está desplegada en Cloudflare Pages ni conectada al dominio público.

## Regla de publicación
El desarrollo se realiza en la rama `public-redesign-v1`. No fusionar con `main`, cambiar DNS ni publicar en producción sin autorización expresa.
