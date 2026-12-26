# Auditoría funcional — Reflexión Musical MX
## Proyecto: Universo Inmersivo
Fecha de auditoría: 2026-12-26
Rama de trabajo: `universo-inmersivo-v1`
Base: `main`

## Protección
- Esta rama se creó directamente desde `main` para preservar la implementación original como punto de partida.
- No se modificó `main`, la configuración de GitHub Pages ni el dominio.
- La rama anterior `redesign-lovable-v1` se conserva por separado como referencia visual; no se usa como base funcional porque su página `redesign/index.html` no contiene la implementación completa del sistema solar ni todas las funciones originales.

## Inventario confirmado

### Catálogo
- 12 álbumes.
- 9 sencillos/EP.
- 244 pistas en total (suma de las pistas declaradas en álbumes y sencillos).
- Datos principales en `datos.js`.
- Portadas referenciadas desde el directorio `images/`.

### Sistema solar y experiencia espacial existente
- Contenedor principal `#solarSystem`, con el sol central y órbitas de álbumes, sencillos y nave.
- Planetas interactivos creados desde el catálogo mediante `createOrbit`.
- Animación de órbitas y pausa/reanudación de la experiencia al abrir determinados paneles.
- Efectos visuales de estrellas, cometas y supernovas.
- Nave/panel de participación del visitante (buzón/reflexión).
- Holograma y modales temáticos adicionales.
- Biografía del proyecto y audio de fondo.

### Reproducción musical
- La página original carga la API oficial de YouTube IFrame.
- Existe un reproductor personalizado dentro del modal de álbum.
- Controles detectados: reproducir/pausar, anterior, siguiente y volumen.
- La pista siguiente se inicia al terminar la actual.
- Hay integración de SoundCloud Player API en la implementación original.
- El rediseño visual anterior no debe sustituir estas capacidades sin equivalentes comprobados.

### Letras
- El modal de letras ya existe.
- Las letras están separadas en `letras.js`.
- La implementación actual muestra texto estático; no se detectó sincronización temporal por línea.
- `letras.js` contiene 3 entradas que coinciden con 3 pistas del catálogo.
- El catálogo contiene 244 pistas; 241 pistas no tienen una entrada de letra coincidente en el inventario actual. (La coincidencia se basa en el nombre exacto de la pista.)

### Compartir
- Existe una acción para compartir el enlace de una canción mediante `navigator.share`, con alternativa de copiar enlace.
- Existe un botón para abrir la letra.
- No se detectó una función dedicada a compartir una frase seleccionada de la letra como tarjeta o enlace con atribución de canción/artista.
- No se detectó un sistema editorial de historias/reflexiones individuales por canción en el inventario revisado.

### PWA y archivos de soporte
- `manifest.json`.
- `service-worker.js`.
- `pista-fondo.mp3`.
- `index.html`, `datos.js`, `letras.js` y recursos gráficos.

## Decisiones de arquitectura para la evolución

1. Mantener `main` intacta durante todo el desarrollo.
2. Construir el Universo Inmersivo desde esta rama basada en el original.
3. Separar catálogo, letras, sincronización, historias, reflexiones, temas y enlaces en un modelo de datos coherente.
4. Reutilizar el reproductor y la experiencia solar originales como referencia funcional, no reemplazarlos por una maqueta.
5. Añadir reproductor persistente sin romper el comportamiento actual de reproducción.
6. Implementar sincronización de letras como capacidad nueva, con tiempos por línea y fallback a lectura normal.
7. Añadir compartir frases e historias con atribución y enlaces profundos.
8. Hacer pruebas locales y de vista previa HTTPS antes de cualquier propuesta de publicación.

## Riesgos y pendientes que requieren validación
- Confirmar el comportamiento real de todos los controles del reproductor en navegador y móvil.
- Revisar la cobertura real de letras, nombres duplicados y variantes de títulos.
- Verificar rutas y disponibilidad de todas las portadas.
- Inventariar en detalle todos los modales/experiencias especiales del sistema solar y sus dependencias.
- Comprobar el funcionamiento de YouTube/SoundCloud en HTTPS y restricciones de inserción.
- Definir metadatos, URL canónica y estrategia de enlaces profundos para canciones, letras e historias.

## Criterio de salida de la Etapa 0
No iniciar una sustitución del sitio ni publicar hasta tener:
- Inventario de funciones validado.
- Modelo de datos aprobado.
- Plan de pruebas del reproductor, sistema solar, letras y compartir.
- Vista previa separada que no afecte a producción.
