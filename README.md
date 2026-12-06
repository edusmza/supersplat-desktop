# SuperSplat Desktop

Aplicación de escritorio para Windows del editor de Gaussian Splats
[SuperSplat](https://github.com/playcanvas/supersplat) (PlayCanvas, licencia MIT),
empaquetada con Electron. Funciona sin conexión.

## Qué incluye

- El editor completo de SuperSplat, servido localmente (no depende de superspl.at).
- Ventana propia, sin barra de menú del navegador.
- Asociación de archivos: `.ply`, `.splat`, `.sog`, `.spz`, `.ksplat`, `.ssproj`
  (doble clic o "Abrir con" abre el archivo en SuperSplat).
- Una sola instancia: abrir otro archivo con la app abierta lo abre en otra ventana.
- **Actualizaciones automáticas** desde los Releases de GitHub (ver abajo).
- Atajos: **F11** pantalla completa, **F12** herramientas de desarrollo,
  **Ctrl+Shift+U** buscar actualizaciones.
- Los links externos (ayuda, publicar en superspl.at) se abren en tu navegador.

> SuperSplat necesita **WebGPU**. Electron lo trae activado en Windows
> (Direct3D 12), así que hace falta una placa de video y drivers razonablemente
> actuales.

## Compilar en Windows

Requisitos: [Node.js](https://nodejs.org/) 20.19 o superior y
[Git](https://git-scm.com/download/win).

```powershell
cd supersplat-desktop
npm install
npm run build:editor   # clona y compila SuperSplat en vendor\, lo copia a editor\
npm start              # probar la app sin empaquetar
npm run dist           # genera el instalador y el portable en release\
```

Resultados en `release\`:

- `SuperSplat-Setup-<versión>.exe` – instalador (accesos directos, desinstalador,
  asociación de archivos).
- `SuperSplat-Portable-<versión>.exe` – un solo .exe, no requiere instalación.
- `npm run dist:zip` genera además un .zip con la carpeta de la app.

## Actualizaciones automáticas

La app busca versiones nuevas en los
[Releases](https://github.com/edusmza/supersplat-desktop/releases) de este
repositorio al abrirse y cada 6 horas (o a mano con **Ctrl+Shift+U**):

- **Instalada** (`SuperSplat-Setup-*.exe`): descarga la versión nueva en segundo
  plano y ofrece reiniciar. Si elegís "Más tarde", se instala sola al cerrar la app.
  No hace falta desinstalar nada.
- **Portable**: no puede reemplazarse a sí misma; avisa y abre la página de descarga.

Para que funcione, cada Release tiene que incluir `latest.yml` y los `.blockmap`
(el workflow los sube solo) y la versión tiene que ser mayor que la anterior.

## Publicar una versión nueva

El workflow `.github/workflows/release.yml` compila la app en Windows (GitHub
Actions) y publica el Release. Desde la pestaña **Actions → Release → Run
workflow**, escribí la versión nueva, mayor que la última (por ejemplo `v3.7.4`).
También se puede lanzar subiendo una etiqueta:

```powershell
git tag v3.7.4
git push origin v3.7.4
```

La versión de la app es independiente de la de SuperSplat: siempre con el
formato `vX.Y.Z` y siempre en aumento.

## Cambiar la versión de SuperSplat

La versión de SuperSplat que se compila está fijada en el archivo
`SUPERSPLAT_VERSION` (por ejemplo `v3.7.0`). Para pasar a otra, cambiá ese archivo,
probá localmente (`npm run build:editor` y `npm start`) y publicá una versión nueva
de la app. Para probar la rama principal sin fijarla:
`$env:SUPERSPLAT_REF="main"; npm run build:editor`.

## Parches a SuperSplat

`scripts/build-editor.js` aplica arreglos propios de la app de escritorio:

- `patches/*.patch`: cambios al código de SuperSplat. Ahora mismo,
  `supersplat-gpu-device-lost.patch` hace que, si la placa de video se reinicia
  durante una exportación SOG/HTML, se reintente con una GPU nueva en lugar de
  fallar (y que no quede una GPU "muerta" que haga fallar los intentos siguientes).
- En `splat-transform` (la librería de compresión) se achica el tamaño de cada
  tanda del k-means en la GPU, para no pasar el límite de ~2 s del watchdog de
  Windows (TDR), que era lo que provocaba el error *"[Device] is lost"* al
  exportar a HTML.

Si al cambiar de versión de SuperSplat un parche ya no aplica, la compilación se
detiene con un aviso: hay que actualizar el parche o borrarlo si SuperSplat ya
corrigió el problema.

## Estructura

```
main.js                  proceso principal de Electron
scripts/build-editor.js  clona SuperSplat, aplica los parches, lo compila y lo copia a editor/
SUPERSPLAT_VERSION       versión de SuperSplat que se compila
patches/                 parches propios a SuperSplat
build/icon.ico|png       íconos de la app
editor/                  build de SuperSplat (generado)
vendor/supersplat/       código fuente de SuperSplat (generado)
release/                 ejecutables (generado)
```

## Notas

- Los ejecutables no están firmados, así que Windows SmartScreen puede mostrar
  "Windows protegió su PC": hacé clic en **Más información → Ejecutar de todas formas**.
- SuperSplat es © PlayCanvas Ltd., licencia MIT. Este envoltorio también es MIT.
