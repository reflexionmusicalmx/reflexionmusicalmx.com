# Rediseño público v2 — Reflexión Musical MX

Esta carpeta contiene una propuesta visual y funcional aislada del sitio público. Se desarrolla en la rama `public-redesign-v1`; no sustituye ni modifica la página de producción.

## Vista previa local
Abre `index.html` mediante un servidor estático desde la raíz del repositorio (por ejemplo, Live Server) para que pueda cargar `../datos.js`, `../letras.js` y las portadas de `../images/`.

## Incluido en esta fase
- Portada editorial «Eres lo que escuchas» con identidad oscura y acentos amarillo, azul, fucsia y naranja.
- Diseño adaptable a escritorio y móvil.
- Catálogo conectado a `datos.js`, con filtros por álbumes y sencillos/EP.
- Búsqueda por título del lanzamiento y nombre de pista.
- Universo solar 3D con el logotipo oficial como sol central y álbumes/sencillos esféricos orbitando; cada mundo abre su ficha.
- Efectos espaciales ligeros en el universo: dos cometas, destellos y un satélite que abre el centro de energía; incluyen ajustes para móvil y respeto a `prefers-reduced-motion`.
- Portadas del catálogo y fichas con tratamiento esférico tridimensional; botones de plataformas con colores identificables, incluido Audiomack cuando el lanzamiento tenga ese enlace.
- Ficha de lanzamiento con portada, lista de pistas y enlaces de plataformas.
- Reproductor persistente inferior con controles de pista anterior/siguiente y compartir; las letras se muestran en un panel lateral junto al reproductor, sin quedar detrás de la ficha.
- Reproducción integrada de pistas que contienen un ID de vídeo de YouTube; listas de YouTube Music y enlaces de otras plataformas se abren externamente cuando no se puede extraer un ID de vídeo.
- Letras conectadas a `letras.js`; si una pista no tiene letra registrada, se informa sin inventarla. El panel lateral se puede cerrar sin cerrar el reproductor.
- Compartir mediante el menú nativo del dispositivo o copiar el enlace cuando el navegador lo permite.
- Espacio editorial reservado para reflexiones por canción, sin publicar textos inventados.

## Pendiente de integración y validación
- Las historias/reflexiones por canción necesitan contenido editorial aprobado; por ahora se muestra un aviso de preparación.
- El reproductor integrado usa YouTube IFrame Player API para reproducir, pausar, detectar el final de una pista y avanzar a la siguiente. El navegador o YouTube pueden impedir autoplay y ciertas pistas/listas pueden requerir abrir la plataforma original.
- No se ha realizado todavía una prueba visual completa en navegadores reales ni una revisión de accesibilidad con lector de pantalla. La API de YouTube está integrada en el código, pero necesita validación en navegador con una pista real.
- El prototipo no integra todavía todas las experiencias especiales del sitio original (buzón de reflexiones, holograma, bóveda, cometas y otros modales). Su recuperación requiere migración y pruebas por separado.
- La página no está desplegada en Cloudflare Pages ni conectada al dominio público.

- Centro de energía recuperado en una versión compacta y adaptable: apoyo, compartir RMX y protocolo informativo de la bóveda.
- La bóveda informa las condiciones de colaboración, pero no recoge datos personales ni envía solicitudes hasta validar un canal seguro de recepción.

## Regla de publicación
No fusionar con `main`, cambiar DNS ni publicar en producción sin autorización expresa. El sitio público actual permanece intacto.


## Experiencias recuperadas en la siguiente iteración
- Se añadió una sección de comunidad con acceso a la biografía del proyecto, el buzón de reflexión y formas orgánicas de apoyar/difundir RMX.
- Los tres paneles abren y cierran con controles accesibles y tecla Escape.
- El buzón reutiliza el endpoint de Google Apps Script que ya estaba configurado en el sitio original e incluye un campo honeypot.
- Pendiente: validar el envío real del formulario, revisar el endpoint y sus controles antispam, probar los paneles en móvil/escritorio y migrar por separado las experiencias más complejas (holograma, cometas, bóveda y efectos espaciales).
