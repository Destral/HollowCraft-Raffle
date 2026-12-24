# Sorteos HollowCraft

## Abrir la web

**En este ordenador:** haz doble clic en `iniciar.command`. Se abre en http://localhost:8420. Para apagarla, cierra la ventana de Terminal.

**Publicada:** GitHub Actions publica la carpeta `public` en GitHub Pages con cada cambio que llega a `main`.
La primera vez hay que elegir **Settings → Pages → Source → GitHub Actions**.

## Hacer un sorteo

1. **Configuración:** pega las URLs, lee los comentarios, elige las reglas y une u oculta temas si hace falta.
2. Pulsa **Preparar sorteo**. Desde aquí puedes grabar: solo se ven las reglas y el botón **Ver ganador**.
3. Al salir el ganador aparecen también lo más pedido y los comentarios válidos.

«Cambiar configuración» vuelve al paso 1. «Preparar sorteo» empieza siempre un sorteo nuevo.

## Conectar las redes (solo la primera vez)

En la web, botón **Conexiones**:

| Red | Clave | Coste |
|---|---|---|
| YouTube | Clave de API de Google Cloud con «YouTube Data API v3» activada | Gratis, con cuota diaria |
| TikTok | Token de Apify | Por comentario leído; hay crédito gratis mensual |
| Instagram | El mismo token de Apify, o el token oficial de Meta si tu cuenta es profesional | Apify por comentario; Meta gratis |

Las claves se guardan solo en el navegador donde las pegas. No las escribas nunca en estos archivos: el repositorio es público.
La web publicada y la de tu ordenador guardan sus claves por separado.

En TikTok pega siempre el enlace largo del vídeo; los cortos (`vm.tiktok.com`) no funcionan.

## Comprobar que te siguen

Ninguna red permite consultar libremente si una persona te sigue. Hay dos formas:

1. Marca «Tiene que seguirme» y comprueba el perfil del ganador. Si no te sigue, saca otro.
2. Sube tu lista de seguidores: pide la descarga de tus datos en Instagram o TikTok, en formato JSON.
   Descárgala después de cerrar el sorteo, o quien te haya seguido más tarde quedará fuera.

En YouTube la mayoría de suscripciones son privadas: pide una captura al ganador.

## Si una red falla

Pega la URL y pulsa «Usar un archivo» para cargar un CSV o JSON con una columna de usuario y otra de texto.

## Pruebas

Con la web abierta: http://localhost:8420/test.html
