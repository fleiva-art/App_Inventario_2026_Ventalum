# Inventario anual Ventalum 2026: diseño

Inventario general: **lunes 07/12/2026**, todas las plantas y todos los almacenes, con parada total y SAP congelado.

Base de datos: Google Sheets "Inventario 2026 - Base de datos" (carpeta Drive `Inventario 2026`).
App y dashboard: Apps Script (web app) vinculado a ese Sheets.

## 1. Lecciones del inventario 2025

| Dato 2025 | Valor |
|---|---|
| Marbetes cargados | ~820 (P1 549, P2 274) |
| Códigos contados | ~500 |
| Materiales con stock en MB52 | 3.225 (5.223 filas almacén+material+lote) |
| Marbetes en RECONTAR | P1 54%, P2 30% |
| Códigos OK | ALG1 92%, ALG2 84%, PRD2 12%, PRD1 10% |
| Concentración | 24 de 242 artículos = 80% del impacto en $ |
| Tiempo hasta ajuste | Conteo 22-26/12, últimos ajustes 23/02 |
| Marbetes sin lote (P1) | 96 |

Conclusiones:
- El volumen de carga es chico. El problema no es la cantidad de datos sino la letra, la búsqueda manual y la demora en justificar y aprobar.
- La tolerancia única de ±5% genera reconteos que no importan y deja pasar diferencias caras.
- El lote tiene formatos distintos (`20251211`, `261127M`, `27-11-26`). Comparar por lote genera diferencias falsas.

## 2. Flujo propuesto

```
Preparación (01-04/12)
  Analista: carga MB52 en "Stock SAP" -> "Preparar inventario"
    -> Objetivos: ABC por valor dentro de cada almacén, prioridad y tolerancia
    -> Marbetes: un marbete por almacén+material+lote, más marbetes en blanco por almacén
  Imprime marbetes A4 (8 por hoja, con QR y línea de corte), recorta y entrega por almacén

Día del inventario (07/12)
  0. SAP congelado. Analista vuelve a cargar la MB52 del momento del congelamiento.
  1. Operarios en parejas cuentan por orden de prioridad y escriben la cantidad en el marbete.
  2. Líder o capturista abre la app, escanea el QR del marbete y tipea la cantidad.
     - Marbete en blanco: escanea el QR del marbete y luego la etiqueta del material
       (material,cantidad,lote,fecha) o tipea el código.
  3. La app evalúa contra SAP SIN mostrar la cantidad ni la diferencia:
       OK          -> listo
       RECONTAR    -> otra pareja recuenta (ronda 2)
       JUSTIFICAR  -> si después del reconteo sigue fuera de tolerancia
  4. El líder justifica: motivo de la lista + detalle + foto opcional (va a Drive).
  5. Dashboard en vivo: avance por almacén, % de objetivo A contado, reconteos, diferencias.

Cierre (07-08/12)
  6. Gerencia aprueba en la app: Hector (Supply Chain), Ricardo (Producción), Diego (Calidad).
  7. Lo aprobado pasa a "Ajuste SAP" y se carga con script SAP GUI (MI01, MI04, MI20/MI07).
```

## 3. Regla de evaluación

La diferencia se evalúa por **almacén + material + estado de stock** (Libre, Calidad, Bloqueado).
El lote se guarda para repartir el ajuste en SAP, pero no decide el reconteo.

Se evalúa cuando todos los marbetes pre-impresos de ese almacén+material tienen conteo, o al cerrar el almacén.

```
tol% = tolerancia de la clase (A 1%, B 3%, C 5%) + adicional si UMB es KG, L, M o M2 (2%)
dif  = cantidad física - cantidad SAP
dif$ = dif x precio unitario (valor SAP / cantidad SAP)

si |dif$| >= monto que siempre pide reconteo       -> fuera de tolerancia
si no, si |dif$| < monto mínimo                     -> OK
si no, si SAP = 0 y físico > 0                      -> fuera de tolerancia
si no, si |dif| / cantidad SAP > tol%               -> fuera de tolerancia
si no                                               -> OK

fuera de tolerancia y ronda < conteos antes de justificar -> RECONTAR
fuera de tolerancia y ronda >= conteos antes de justificar -> JUSTIFICAR
```

Todos los valores salen de la pestaña Config.

## 4. Estados

Marbete: `PENDIENTE -> CONTADO -> (RECONTAR -> RECONTADO) -> CERRADO` / `ANULADO`

Resultado almacén+material:
`PENDIENTE -> OK`
`PENDIENTE -> RECONTAR -> OK | JUSTIFICAR -> JUSTIFICADO -> APROBADO | RECHAZADO -> AJUSTADO`

## 5. Pestañas del Sheets

| Pestaña | Contenido | Quién escribe |
|---|---|---|
| Config | Fecha, tolerancias, montos, carpeta de evidencias | Analista |
| Usuarios | Legajo, nombre, rol, almacenes, PIN | Analista |
| Almacenes | Código, planta, tipo, líder | Analista |
| Motivos | Motivos de diferencia | Analista |
| Stock SAP | MB52 pegada tal cual | Analista |
| Objetivos | ABC, prioridad y tolerancia por almacén+material | Script |
| Marbetes | Marbetes pre-impresos y en blanco | Script |
| Conteos | Un registro por conteo, nunca se borra | App |
| Resultados | Evaluación por almacén+material | Script |
| Justificaciones | Motivo y evidencia de cada diferencia | App |
| Aprobaciones | Decisión de gerencia | App |
| Ajuste SAP | Lista para el script de SAP | Script |

## 6. QR

- Marbete propio: `MB|<número>` (por ejemplo `MB|100001`).
- Etiqueta de material existente: `material,cantidad,lote,fecha` (por ejemplo `585A7071,150,261127M,20261127`).
  Se usan material y lote. La cantidad de la etiqueta no se usa para no influir el conteo.

## 7. Roles

| Rol | Puede |
|---|---|
| OPERARIO | Escanear y cargar cantidades de sus almacenes |
| LIDER | Lo anterior, más reconteos, justificar, corregir conteos, imprimir y dashboard de sus almacenes (sin $) |
| GERENTE | Dashboard con $ y aprobar o rechazar artículo por artículo (cuando Config habilita aprobaciones) |
| ANALISTA | Todo, incluida la preparación y la exportación a SAP |

Las tolerancias se pueden cambiar por artículo en la pestaña Excepciones.
Los marbetes se pre-imprimen solo para artículos A y B. Si se acaban los marbetes en blanco, la app crea uno nuevo y se escribe su número en un marbete de papel.

Acceso con legajo y PIN, para que funcione en celulares personales sin cuenta de Google de la empresa.

## 8. Cronograma

| Día | Tarea |
|---|---|
| Sáb 28 - Dom 29/11 | Sheets, lógica de evaluación, app de captura |
| Lun 30/11 | Carga de usuarios, almacenes y una MB52 de prueba. Prueba en oficina |
| Mar 01/12 | Impresión A4 de prueba. Piloto en un sector chico con un líder |
| Mié 02/12 | Ajustes del piloto. Dashboard. Aprobaciones |
| Jue 03/12 | Capacitación de líderes y capturistas |
| Vie 04/12 | MB52 final para marbetes, impresión, recorte y entrega por almacén |
| Lun 07/12 | Inventario |
| Mar 08/12 | Aprobaciones y carga en SAP |

Respaldo: si la app falla el 07/12, se sigue con los mismos marbetes en papel y se cargan después en la app.

## 9. Etapa posterior

- Lectura de marbetes escritos a mano con Gemini.
- Impresión directa en las Zebra.
- Conteos cíclicos mensuales del Plan 2026 (10 artículos al azar por sector) con la misma app.
