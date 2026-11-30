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
| OPERARIO | Almacenes de su líder (o propios) dentro de su área | Contar |
| LIDER | Sus almacenes dentro de su área | Contar, urgente (reconteos y justificaciones), cerrar artículos y almacenes, anular marbetes, imprimir, avance sin montos |
| JEFE | Toda su área | Avance con montos, detalle por almacén, pre-aprobar o rechazar, imprimir |
| GERENTE | Toda su área | Avance con montos, detalle, aprobar (con o sin pre-aprobación) o rechazar |
| ANALISTA | Todo | Todo |

## Validaciones al cargar

- El material tiene que estar en la MB52 (cualquier almacén). Los códigos con ceros de relleno se limpian (`000000000017400017` → `17400017`).
- El lote se elige de una lista: lotes con stock en ese almacén, lotes del material en otros almacenes (marcados para traslado) y "sin lote" como última opción.
- Un artículo en revisión del líder no admite más marbetes de operarios.
- El reconteo lo hace otra persona (configurable).

## Evaluación de un artículo

Con la suma de los marbetes de la ronda actual:

| Situación | Resultado |
|---|---|
| Dentro de tolerancia | OK (se reevalúa si aparece otro marbete) |
| Sobrante fuera de tolerancia | Recontar enseguida |
| Faltante fuera de tolerancia | En conteo hasta "No hay más posiciones" o el cierre del almacén; después, recontar |
| Fuera de tolerancia en el reconteo | Justificar (líder) → pre-aprobar (jefe) → aprobar (gerente) |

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
