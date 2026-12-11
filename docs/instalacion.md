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

## 4. Cargar la MB52 real

1. Subí a Drive el `.xls` que exporta SAP (MB52), tal cual sale.
2. En el Sheets: **Inventario > Importar MB52 desde Drive** y pegá el link del archivo.
   Lee el archivo por nombre de columna y conserva los ceros de los lotes (`09102025`).
3. **Inventario > Pruebas > Borrar marbetes, cierres, justificaciones y aprobaciones** (solo la primera vez, para sacar las pruebas).
4. **Inventario > 1. Preparar inventario**.

El día del inventario, con la MB52 del congelamiento: importar y después **2. Actualizar stock SAP** (no borra los marbetes).

## 4 bis. Controlar la lectura de la MB52

Después de importar, **Inventario > Probar lectura de stock SAP**. No modifica nada: cuenta los artículos con 1.000,
20.000 y 140.000 o más y los lotes de 7 dígitos. Si ningún artículo llega a 1.000, los puntos de miles se tomaron como
coma (24.000 → 24): no actualices el stock y volvé a importar. Si hay lotes de 7 dígitos, perdieron el 0 inicial.

## 4 ter. Parámetros de la etapa 2 (pestaña Config)

Se agregan como filas nuevas en Config (columna A el parámetro, columna B el valor). Si no están, valen los valores por defecto.

| Parámetro | Por defecto | Uso |
|---|---|---|
| Impresión habilitada | NO | SI vuelve a mostrar la pestaña Imprimir |
| Minutos para cierre automático | 10 | Minutos sin respuesta para cerrar un artículo solo. 0 = no cerrar |
| Almacenes con pedido y posición | VIDR | Almacenes donde el conteo pide pedido y posición (separados por coma) |
| Fecha del ajuste SAP | 06.12.2026 | Fecha que va en el Excel para zmm_inventario_proc |
| Texto libre ajuste SAP | INVENTARIO DIC 2026 | Texto libre del Excel (va en mayúsculas) |
| Tipo Stock Libre | 1 | Código de tipo de stock para el Excel |
| Tipo Stock Calidad | (vacío) | Completar cuando se confirme en SAP. Mientras esté vacío, esas líneas quedan en REVISAR |
| Tipo Stock Bloqueado | (vacío) | Ídem |

Para que el cierre automático corra solo: **Inventario > Activar cierre automático (cada 10 minutos)** (una sola vez).
**Inventario > Cerrar artículos sin respuesta** muestra cuántos hay y los cierra si se confirma.

Una sola vez, después de publicar esta versión: **Inventario > Pasar lo aprobado a "Para SAP" (zmm_inventario_proc)**.
Crea las líneas de lo que ya estaba aprobado. Lo que tenía "PENDIENTE DE AJUSTE EN SAP" en el comentario queda PENDIENTE;
el resto queda AJUSTADO ("Ajustado en SAP antes de esta versión de la app"). Si algo de eso no se ajustó, cambiale el Estado a PENDIENTE en la hoja.

## 5. Asignar materiales y operarios a cada líder

- **Operarios → líder:** en *Usuarios*, columna **Reporta a (legajo)** = legajo del líder. El operario ve los almacenes y el área de su líder.
- **Materiales → líder:** **Inventario > Armar planilla de asignación de materiales**. Crea la pestaña *Asignación de materiales*
  con todos los artículos; completá **Líder (legajo)** (se puede filtrar por almacén y pegar el legajo en bloque; varios legajos separados por coma).
  Después: **Inventario > Recalcular resultados**.
  Un artículo con líder lo ven solo ese líder y sus operarios. Uno sin líder lo ven todos los líderes del almacén.

## 6. Usuarios

| Columna | Uso |
|---|---|
| Rol | Personal de Producción, Personal de Logística, Personal de Calidad, Personal de Ingeniería, LIDER, JEFE, GERENTE o ANALISTA (también se acepta OPERARIO). Si el Área está vacía, la del personal sale del nombre del rol |
| Área | Logística (o Supply Chain), Producción, Calidad o Ingeniería (el analista puede quedar vacío) |
| Almacenes asignados | Separados por coma, o en varias columnas que empiecen con "Almacén". TODO/TODOS = todos. Vale para todos los roles. El personal puede dejarlo vacío y hereda los de quien reporta |
| Reporta a (legajo) | Legajo del líder o jefe |
| (legajo repetido) | Si un legajo aparece en dos filas (jefe de dos áreas), se suman los almacenes de ambas |
| PIN | 4 a 6 dígitos. Después de 5 intentos fallidos el legajo se bloquea 10 minutos |

### Qué ve cada uno

- **Producción, Logística, Ingeniería, etc.:** en sus almacenes, el stock **Libre** y **Trans./Trasl.** (se elige al entrar al almacén).
- **Calidad:** en todos los almacenes, el stock en **Control de calidad, Bloqueado y Devolución**. En los almacenes que solo tiene
  asignados Calidad (RET1, RET2, REC1, REC2, SCP1, SCP2, DEV1) ve todo, también Libre y Trans./Trasl.
- **Analista:** todo. Cuenta, recuenta, justifica, ve la tabla de Estado, trabaja los rechazados y hace el Ajuste SAP. No aprueba.
- **Jefe:** igual que el líder, más montos, detalle y la tabla de Estado.
- **Gerente:** Avance, Estado y Aprobar. Es el único que aprueba o rechaza. No cuenta.
- Las diferencias en Trans./Trasl. y Devolución salen en *Para SAP* como REVISAR.

## 7. Pruebas locales

```
node test/logica.test.js datos.json
node test/flujo.test.js datos.json
node test/mb52.test.js MB52.xls
node tools/build.js && node test/servidor.js datos.json
```
