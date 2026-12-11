# Cierre del inventario y carga en SAP (MI10)

## 1. Cerrar el conteo

1. Cada líder cierra sus almacenes desde la app (Urgente > Cerrar conteo). Lo que no se contó queda en 0.
2. Los reconteos pendientes se resuelven: se recuentan o se cierran en 0 ("No se encontró").
3. Todo lo que quedó fuera de tolerancia lo justifica el líder.
4. El analista pone **Aprobaciones habilitadas = SI** en Config.

## 2. Aprobar

1. Solo el gerente aprueba o rechaza (el jefe y el analista no).
2. Lo aprobado pasa solo a la hoja *Para SAP*; el analista lo descarga desde la app (pestaña **Ajuste SAP**) para la transacción zmm_inventario_proc
   y después carga el N° de documento.
3. Un rechazo va al analista (Urgente > Rechazados por gerencia): pide un reconteo o arma un informe, y vuelve al gerente.

> Lo que sigue (MI10 y scripts de SAP GUI) es el camino anterior y queda como alternativa.

En Avance, el Pareto de diferencias y el Pareto de causas se pueden tocar para ver el detalle de cada artículo.

## 3. Lista de ajuste

Menú **Inventario > Generar lista de ajuste SAP**. Arma la pestaña *Ajuste SAP*:

| Columna | Contenido |
|---|---|
| Grupo | Un documento MI10. Ejemplo `ALG1-L-C-03`: almacén, estado (L/C/B), tipo (C = con cantidad, 0 = recuento cero) y número |
| Tipo | `CANTIDAD`, `CERO` o `REVISAR` |
| Centro, Almacén, Estado stock, Material, Lote, Cantidad física, UMB | Datos para la MI10 |
| Stock especial, Proveedor | Para stock en proveedor |
| Doc. inventario, Estado carga, Mensaje | Los completa el script |

- Cada grupo tiene hasta 10 líneas (Config: *Líneas por documento MI10*), de un solo almacén, estado de stock y tipo.
- `CANTIDAD` y `CERO` van en documentos separados porque la MI10 se carga distinto (cantidad contra indicador de recuento cero).
- Se incluyen también los lotes que SAP tiene y no se encontraron (cantidad 0), para que el ajuste deje el lote en cero.
- `REVISAR`: lote de otro almacén o contado sin lote. Primero se hace el traslado en SAP, se vuelve a cargar la MB52 y se regenera la lista.

## 4. Carga con scripts de SAP GUI

Pendiente de las grabaciones de la MI10:

- Script de cantidad: abre MI10, completa la cabecera (fechas, centro, almacén) y hasta 10 líneas (material, lote, cantidad, UMB) y graba.
- Script de recuento cero: lo mismo, marcando el indicador de recuento cero en lugar de la cantidad.
- Cada script toma la lista exportada a CSV, procesa un grupo por documento, lee el número de documento de la barra de estado
  y escribe un archivo de resultado (grupo, documento, estado, mensaje) para pegar en la pestaña.

## 5. Control

1. Volver a bajar la MB52 de los almacenes ajustados y compararla con lo contado.
2. Revisar los documentos generados (MI24 / MI20).
3. Informe final para gerencia: Pareto de diferencias, Pareto de causas y acciones por líder.
