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
| Sobrante fuera de tolerancia | Recontar enseguida |
| Faltante fuera de tolerancia | En conteo hasta "No hay más posiciones" o el cierre del almacén; después, recontar |
| Fuera de tolerancia en el reconteo | Justificar (líder, jefe o analista) → aprobar o rechazar (gerente) |

Tolerancia: % por clase ABC (más un adicional para KG, L, M, M2), monto mínimo y monto que siempre pide reconteo. Todo en Config, con excepciones por artículo.

## Pestañas

| Pestaña | Quién escribe |
|---|---|
| Config, Usuarios, Almacenes, Motivos, Excepciones, Stock SAP | Analista |
| Objetivos | Menú Inventario > Preparar inventario |
| Registro de marbetes, Cierres, Justificaciones, Aprobaciones | App |
| Resultados | App (una fila por artículo, se puede recalcular) |
| Ajuste SAP | Menú Inventario > Generar lista de ajuste SAP |

## Velocidad

- El celular baja una vez los artículos de su almacén y el índice de materiales: buscar y elegir lote es instantáneo.
- Los marbetes se guardan en una cola del celular y se envían en segundo plano, con reintentos.
- El servidor guarda en caché el catálogo y recalcula solo el artículo que cambió.
