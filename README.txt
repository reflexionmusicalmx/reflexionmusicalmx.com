SCANPRO PWA — versión mejorada

INCLUYE
- Cámara trasera con captura de una página o captura multipágina sin cerrar la cámara.
- Importación de fotos con reducción de dimensiones para ahorrar almacenamiento.
- Detección de bordes y corrección de perspectiva mediante OpenCV.js (requiere conexión para descargar OpenCV; el resultado se guarda localmente).
- Filtros original, escala de grises, blanco y negro y cálido; rotación.
- Exportación de una página o de todas las páginas guardadas en PDF A4.
- Exportación PDF ligera con recompresión JPEG para reducir el tamaño (a costa de algo de calidad).
- OCR en español e inglés mediante Tesseract.js (requiere conexión inicial para descargar el motor y los datos de idioma). El reconocimiento se ejecuta en el navegador.
- Firma manuscrita guardada como imagen.
- Búsqueda por nombre de documento.
- Almacenamiento local IndexedDB, PWA instalable y sin anuncios.

CÓMO PROBAR EN ANDROID
1. Descomprime el ZIP y publica el contenido de la carpeta scanpro-pwa en un hosting estático HTTPS. No basta con abrir index.html como archivo: la cámara y la instalación PWA requieren HTTPS o localhost.
2. Abre la URL en Chrome Android y concede permiso de cámara.
3. Prueba Importar imágenes, Escanear con cámara, Capturar otra página, Filtros, Recorte automático, OCR, Firma y exportación PDF.
4. Para exportar todas las páginas juntas, usa “Unir escaneos”; para un archivo más pequeño, usa “PDF ligero”.
5. Para instalar: menú ⋮ de Chrome > Instalar aplicación / Añadir a pantalla principal.

LIMITACIONES CONOCIDAS
- La detección automática de bordes depende de OpenCV.js y puede fallar con fondos de poco contraste, sombras fuertes o documentos parcialmente tapados. Si no encuentra un cuadrilátero fiable, conserva la imagen original.
- OCR y corrección automática necesitan descargar bibliotecas externas. La carcasa PWA y los documentos ya guardados sí permanecen locales; no se promete OCR totalmente offline.
- Los archivos permanecen en el almacenamiento del navegador. Borrar los datos del sitio puede eliminarlos; exporta tus PDF como respaldo.
- No incluye cuentas, sincronización en la nube, anuncios ni backend.

PRIVACIDAD
Las imágenes se procesan en el dispositivo y se guardan en IndexedDB. Las bibliotecas OpenCV.js, Tesseract.js y jsPDF se descargan de sus respectivos CDN. El OCR no envía las imágenes a un servidor de SCANPRO.
