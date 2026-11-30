# Instalación

## 1. Código en el Sheets (Apps Script)

1. En el Sheets: **Extensiones > Apps Script**.
2. Reemplazá el contenido de cada archivo con el de la carpeta `apps-script/` del repo:
   `Logica`, `Config`, `Resultados`, `Preparar`, `Api` (secuencias de comandos), `Index` (HTML) y `appsscript.json`.
3. Guardá, ejecutá `onOpen` una vez y aceptá los permisos.
4. **Implementar > Gestionar implementaciones > Editar > Versión: nueva** (si ya estaba implementada) o
   **Nueva implementación > App web**, ejecutar como "Yo", acceso "Cualquier usuario".
5. Copiá la URL que termina en `/exec`.

## 2. Preparar los datos

1. En el Sheets recargá la página. Menú **Inventario > 1. Preparar inventario**.
   Crea las pestañas nuevas (Registro de marbetes, Cierres) y arma los objetivos por área.
2. Pruebas: **Inventario > Pruebas > Simular conteos con datos 2025**.
3. Las pestañas viejas `Marbetes` y `Conteos` ya no se usan: se pueden borrar.

## 3. Pantalla para celulares (GitHub Pages)

1. El repo tiene que ser público: **Settings > General > Danger Zone > Change visibility**.
2. **Settings > Pages > Build and deployment > Deploy from a branch > `gh-pages` / root**.
3. La URL del servicio va en `config.js` de la rama `gh-pages` (`window.API_URL = '.../exec';`).
4. El link para los celulares queda en `https://<usuario>.github.io/<repo>/`.

Para regenerar la pantalla después de un cambio: `node tools/build.js <URL /exec>` y publicar `dist/` en `gh-pages`.

## 4. Usuarios

| Columna | Uso |
|---|---|
| Rol | OPERARIO, LIDER, JEFE, GERENTE o ANALISTA |
| Área | Logística, Producción o Calidad (el analista puede quedar vacío) |
| Almacenes asignados | Para líderes, separados por coma. El operario puede dejarlo vacío y hereda los de su líder |
| Reporta a (legajo) | Legajo del líder o jefe |
| PIN | 4 a 6 dígitos. Después de 5 intentos fallidos el legajo se bloquea 10 minutos |

## 5. Pruebas locales

```
node test/logica.test.js datos.json
node test/flujo.test.js datos.json
node tools/build.js && node test/servidor.js datos.json
```
