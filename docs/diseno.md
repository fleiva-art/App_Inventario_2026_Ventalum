# Inventario anual: diseño

Base de datos en Google Sheets, lógica en Apps Script y pantalla publicada en GitHub Pages
(fuera del marco de Google para que la cámara funcione en el celular).

## Conceptos

- **Artículo**: almacén + material + estado de stock (Libre, Calidad o Bloqueado). Es lo que se compara contra SAP.
- **Marbete**: cada carga de cantidad. Un artículo puede tener varios (uno por posición y lote).
  El número lo genera el celular al guardar: `legajo-consecutivo` (por ejemplo `523-17`), así el operario no espera al servidor.
- **Formulario**: hoja pre-impresa por artículo y lote con QR `MATERIAL,,LOTE,` (mismo formato que las etiquetas de planta). La cantidad la escribe el operario.

## Áreas y alcance

| Área | Qué cuenta |
|---|---|
| Logística | Stock Libre de ALG1, ALG2, PTE1, PTE2 |
| Producción | Stock Libre del resto de los almacenes |
| Calidad | Stock en Calidad o Bloqueado de cualquier almacén |

| Rol | Ve | Puede |
|---|---|---|
| OPERARIO | Almacenes de su líder (o propios) dentro de su área | Primer conteo (no recuenta) |
| LIDER | Sus almacenes dentro de su área | Contar y recontar, cargar el conteo de otra persona de su área, urgente (reconteos y justificaciones), cerrar artículos y almacenes, anular marbetes, avance sin montos |
| JEFE | Toda su área | Lo mismo que el líder, más avance con montos y detalle por almacén. No pre-aprueba |
| GERENTE | Toda su área | Avance con montos, detalle, aprobar o rechazar. No cuenta |
| ANALISTA | Todo | Contar y recontar, cargar el conteo de otra persona de cualquier área, urgente, avance con montos, detalle, cerrar, anular. No aprueba |

Imprimir queda oculto para todos mientras Config diga "Impresión habilitada: NO" (o no tenga el parámetro).

## Validaciones al cargar

- El material tiene que estar en la MB52 (cualquier almacén). Los códigos con ceros de relleno se limpian (`000000000017400017` → `17400017`).
- El lote se elige de una lista: lotes con stock en ese almacén, lotes del material en otros almacenes (marcados para traslado) y "sin lote" como última opción.
- Un artículo en revisión del líder no admite más marbetes de operarios.
- El reconteo lo hace un líder, jefe o analista que no haya hecho el conteo anterior (configurable).
- Líder, jefe y analista pueden indicar "¿Quién contó?: Otra persona". El marbete guarda quién contó (Legajo, Nombre)
  y quién lo cargó (Cargó). El líder y el jefe eligen entre los usuarios activos de su área; el analista, de todas.
- En los almacenes de "Almacenes con pedido y posición" (por defecto VIDR) el conteo pide pedido y posición.
- La cantidad se escribe con coma decimal (3,5). TI, M, KG, L y M2 aceptan decimales; UN, PZA, PAR, JGO… enteros.
  Si se escribe "1.500" la app pregunta si son 1500 enteros.

## Cierre del artículo

Después de guardar un marbete la app pregunta "¿Hay más posiciones de este artículo?" y no deja salir ni cambiar de
pantalla hasta responder "Sí, cargar otra" o "No hay más posiciones". Recién después ofrece "¿Desea continuar?".

Si la persona cierra la app sin responder, el artículo se cierra solo:
- al volver a entrar en ese celular (salvo que otra persona haya cargado un marbete del mismo artículo en los últimos minutos), o
- con el disparador cada 10 minutos (menú *Activar cierre automático*), cuando el último marbete de la ronda tiene más de
  "Minutos para cierre automático" (Config, 10 por defecto; 0 = no cerrar).

Los cierres automáticos quedan en *Cierres* con tipo AUTO.

## Evaluación de un artículo

Con la suma de los marbetes de la ronda actual:

| Situación | Resultado |
|---|---|
| Dentro de tolerancia | OK (se reevalúa si aparece otro marbete) |
| Fuera de tolerancia (sobrante o faltante) | En conteo hasta "No hay más posiciones", el cierre automático o el cierre del almacén; después, recontar |
| Fuera de tolerancia en el reconteo | Justificar (líder, jefe o analista) → aprobar o rechazar (gerente) |

Un reconteo no se puede terminar sin marbetes si la ronda anterior encontró stock: si no hay nada, se carga "No hay" en cada lote (marbete en 0).

Tolerancia: % por clase ABC (más un adicional para KG, L, M, M2), monto mínimo y monto que siempre pide reconteo. Todo en Config, con excepciones por artículo.

## Pestañas

| Pestaña | Quién escribe |
|---|---|
| Config, Usuarios, Almacenes, Motivos, Excepciones, Stock SAP | Analista |
| Objetivos | Menú Inventario > Preparar inventario |
| Registro de marbetes, Cierres, Justificaciones, Aprobaciones | App |
| Resultados | App (una fila por artículo, se puede recalcular) |
| Ajuste SAP | Menú Inventario > Generar lista de ajuste SAP |
| Para SAP | App: cada aprobación del gerente agrega sus líneas (formato zmm_inventario_proc); el analista marca el N° de documento |

## Pantallas por rol (etapa 2)

| Pantalla | Quién | Qué tiene |
|---|---|---|
| Urgente | Líder, jefe, analista | Primero los **rechazados por gerencia** (solo analista): *Pedir reconteo* abre una ronda nueva y aparece primero en "Para recontar"; *Hacer informe* arma el informe con SAP, los conteos de cada ronda, los movimientos y la conclusión, y vuelve al gerente |
| Avance | Todos menos personal | *Camino al ajuste en pesos* (con montos): % del valor contado, ajustado en SAP sobre el total con diferencia, aprobado sin ajustar, en aprobación, rechazado, por recontar o justificar, IRA. Cada indicador abre el detalle por almacén y por artículo. Paneles desplegables de avance y estado por almacén. Pareto por monto filtrable por almacén y faltante/sobrante, con cuántos artículos explican el 80% |
| Estado | Jefe, gerente, analista | Tabla de artículos contados: SAP, 1º/2º/3º conteo (y quién contó), estado, diferencia en cantidad y en pesos. Filtros, búsqueda, orden por columna, páginas de 100 y descarga a Excel |
| Aprobar | Gerente | Resumen por almacén (para aprobar, aprobado, rechazado, no llegó y % aprobado, en valor absoluto). Los informes del analista aparecen primero. El botón muestra cuántos artículos y cuánta plata se aprueban |
| Ajuste SAP | Analista | Líneas de *Para SAP* (Para ajustar, Revisar, Ajustados, Anulados). Descarga un Excel por opción (op. 3 general; op. 2 con pedido para Vidrios) y carga el N° de documento |

### Rechazo

Gerente rechaza (con comentario) → el artículo pasa al analista (no al líder) → reconteo (ronda nueva; la justificación anterior deja de valer)
o informe → vuelve a *Aprobar* con la marca "Informe del analista".

### Excel para SAP

Una fila por lote. Cantidad contada (no la diferencia): SAP calcula la diferencia contra el stock del momento, por eso hay que subirlo
sin movimientos pendientes del material. Si el lote se contó en 0, Cero = X y la cantidad va vacía. Lotes de SAP que no se contaron van con Cero = X.
Todo en mayúsculas, fecha con puntos. Cada opción va en un archivo aparte porque SAP lee solo la primera hoja.

## Velocidad

- El celular baja una vez los artículos de su almacén y el índice de materiales: buscar y elegir lote es instantáneo.
- Los marbetes se guardan en una cola del celular y se envían en segundo plano, con reintentos.
- El servidor guarda en caché el catálogo y recalcula solo el artículo que cambió.
