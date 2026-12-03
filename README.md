# ONDA · almacén

Página web para subir una carpeta de música a la biblioteca compartida de **ONDA** ([ameri50.github.io/music](https://ameri50.github.io/music/)). Lo que subas aquí aparece en ONDA para **todas las cuentas** (Google o correo), en cualquier dispositivo.

**En vivo:** https://ameri50.github.io/musica-almacen/

## Cómo funciona

1. Entra con la misma cuenta de Google que usas en ONDA.
2. Arrastra una carpeta (o elige los archivos sueltos).
3. Revisa los álbumes que se proponen y pulsa **Subir a ONDA**.

- **Carpeta = álbum.** El nombre de la carpeta pasa a ser el nombre del álbum y la primera imagen de la carpeta se usa como portada. El nombre se puede editar antes de subir.
- **Artista y título** se leen del nombre del archivo (`Artista - Canción.mp3`). Si no hay guion, el nombre del archivo es el título.
- **Sin duplicados.** Si una canción ya existe en ONDA con el mismo título y artista, se omite (se puede desactivar).
- **Un solo álbum.** También se pueden juntar todas las canciones en un álbum nuevo o en uno que ya exista.
- **Formatos:** MP3, M4A, MP4, AAC, WAV, OGG, FLAC, OPUS. Se ignoran ZIP y `.mpeg`.
- **Reanudable.** Si una canción falla, el resto sigue; con *Reintentar fallidos* se suben solo las pendientes.

## Datos

Usa el mismo proyecto de Firebase que ONDA:

- Firestore: `onda_albums` y `onda_tracks` (biblioteca compartida).
- Storage: `onda/<uid>/<trackId>` para el audio y `onda/<uid>/cover-<albumId>` para las portadas.
- Cada cuenta solo escribe dentro de su propio `uid`; la lectura es para cualquier sesión.
- El audio se sube directo del navegador al Storage (máximo 50 MB por archivo, límite de las reglas de Firebase).

## Uso local

```bash
npm install
npm run dev
```

## Build y deploy

```bash
npm run build
npm run preview
```

La build usa `base: './'`, así que `dist/` funciona en GitHub Pages (`/musica-almacen/`) y en Vercel sin cambios.
