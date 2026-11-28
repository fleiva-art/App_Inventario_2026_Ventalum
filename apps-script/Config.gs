/**
 * Nombres de pestañas, columnas y lectura de parámetros.
 */

var HOJAS = {
  CONFIG: 'Config', USUARIOS: 'Usuarios', ALMACENES: 'Almacenes', MOTIVOS: 'Motivos',
  STOCK: 'Stock SAP', EXCEPCIONES: 'Excepciones', OBJETIVOS: 'Objetivos', MARBETES: 'Marbetes',
  CONTEOS: 'Conteos', RESULTADOS: 'Resultados', JUSTIFICACIONES: 'Justificaciones',
  APROBACIONES: 'Aprobaciones', AJUSTE: 'Ajuste SAP', SIMULACION: 'Simulación 2025'
};

// Columnas (base 0)
var C_STOCK = { material: 0, centro: 1, descripcion: 2, almacen: 3, umb: 4, lote: 5, libre: 6, valorLibre: 8,
  traslado: 9, calidad: 11, valorCalidad: 12, bloqueado: 15, valorBloqueado: 16 };
var C_MARB = { numero: 0, tipo: 1, almacen: 2, material: 3, descripcion: 4, lote: 5, umb: 6, estado: 7,
  clase: 8, prioridad: 9, estadoMarbete: 10, impreso: 11, creado: 12 };
var C_CONT = { id: 0, fecha: 1, marbete: 2, almacen: 3, material: 4, lote: 5, estado: 6, ronda: 7, cantidad: 8,
  umb: 9, legajo: 10, contadores: 11, origen: 12, foto: 13, obs: 14 };
var C_OBJ = { almacen: 0, material: 1, descripcion: 2, umb: 3, estado: 4, cantidad: 5, valor: 6, precio: 7,
  pctAcumulado: 8, clase: 9, prioridad: 10, tolerancia: 11, lider: 12 };
var C_JUST = { id: 0, fecha: 1, almacen: 2, material: 3, diferencia: 4, diferenciaValor: 5, motivo: 6, detalle: 7,
  evidencia: 8, lider: 9, estado: 10 };
var C_APROB = { id: 0, fecha: 1, almacen: 2, material: 3, diferenciaValor: 4, aprobador: 5, area: 6, decision: 7,
  comentario: 8, estado: 9 };

var ENCABEZADO_RESULTADOS = ['Almacén', 'Material', 'Descripción', 'UMB', 'Estado stock', 'Clase', 'Cantidad SAP',
  'Cantidad física', 'Diferencia', 'Diferencia %', 'Diferencia $', 'Resultado', 'Ronda actual', 'Estado', 'Líder', 'Actualizado'];

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
}

function hoja_(nombre) {
  var h = ss_().getSheetByName(nombre);
  if (!h) throw new Error('No existe la pestaña "' + nombre + '"');
  return h;
}

/** Filas de datos (sin encabezado). */
function datos_(nombre) {
  var h = hoja_(nombre);
  var n = h.getLastRow();
  if (n < 2) return [];
  return h.getRange(2, 1, n - 1, h.getLastColumn()).getValues();
}

function texto_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'America/Argentina/Buenos_Aires', 'yyyyMMdd');
  return normalizarTexto_(v);
}

/** Lee la pestaña Config por el texto del parámetro. */
function leerConfig_() {
  var filas = hoja_(HOJAS.CONFIG).getRange('A1:B40').getValues();
  var p = {};
  filas.forEach(function (f) { if (f[0]) p[String(f[0]).trim()] = f[1]; });
  var pct = function (k, def) { return p[k] === '' || p[k] === undefined ? def : num_(p[k]); };
  return {
    fecha: p['Fecha de inventario'],
    centro: String(p['Centro SAP'] || '1000'),
    corteA: pct('Corte clase A (% del valor acumulado)', 0.8),
    corteB: pct('Corte clase B (% del valor acumulado)', 0.95),
    tolerancias: {
      A: pct('Tolerancia clase A', 0.01), B: pct('Tolerancia clase B', 0.03), C: pct('Tolerancia clase C', 0.05)
    },
    toleranciaMedida: pct('Tolerancia adicional KG, L, M, M2', 0.02),
    montoMinimo: pct('Diferencia mínima para reconteo ($)', 50000),
    montoSiempre: pct('Diferencia que siempre pide reconteo ($)', 1000000),
    conteosAntesDeJustificar: pct('Conteos antes de justificar', 2),
    carpetaEvidencias: String(p['Carpeta de evidencias (ID de Drive)'] || ''),
    marbetesPorHoja: pct('Marbetes por hoja A4', 8),
    blancosPorAlmacen: pct('Marbetes en blanco por almacén', 20),
    aprobacionesHabilitadas: normalizarTexto_(p['Aprobaciones habilitadas']) === 'SI',
    ajustarDentroTolerancia: normalizarTexto_(p['Ajustar diferencias dentro de tolerancia']) === 'SI'
  };
}

function leerExcepciones_() {
  var m = {};
  datos_(HOJAS.EXCEPCIONES).forEach(function (f) {
    if (!f[0] || !f[1]) return;
    m[texto_(f[0]) + '|' + texto_(f[1])] = { tolerancia: f[2], minimo: f[3] };
  });
  return m;
}

function excepcionPara_(excepciones, almacen, material) {
  return excepciones[texto_(almacen) + '|' + texto_(material)] || null;
}

function leerAlmacenes_() {
  return datos_(HOJAS.ALMACENES).filter(function (f) { return f[0]; }).map(function (f) {
    return { codigo: texto_(f[0]), descripcion: f[1], planta: String(f[2]), tipo: f[3], lider: f[4],
      incluir: normalizarTexto_(f[5]) !== 'NO' };
  });
}

function ahora_() { return new Date(); }

function nuevoId_(prefijo) {
  return prefijo + Utilities.formatDate(new Date(), 'America/Argentina/Buenos_Aires', 'yyMMddHHmmss') +
    Math.floor(Math.random() * 1000).toString().padStart(3, '0');
}
