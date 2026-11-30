/**
 * Pestañas, columnas, estructura y lectura de parámetros.
 */

var HOJAS = {
  CONFIG: 'Config', USUARIOS: 'Usuarios', ALMACENES: 'Almacenes', MOTIVOS: 'Motivos',
  STOCK: 'Stock SAP', EXCEPCIONES: 'Excepciones', OBJETIVOS: 'Objetivos', REGISTRO: 'Registro de marbetes',
  CIERRES: 'Cierres', RESULTADOS: 'Resultados', JUSTIFICACIONES: 'Justificaciones',
  APROBACIONES: 'Aprobaciones', AJUSTE: 'Ajuste SAP', SIMULACION: 'Simulación 2025'
};

var ENCABEZADOS = {
  'Registro de marbetes': ['N° marbete', 'Fecha y hora', 'Almacén', 'Material', 'Descripción', 'Lote', 'Tipo de lote',
    'Estado stock', 'Ronda', 'Cantidad', 'UMB', 'Legajo', 'Nombre', 'Origen', 'Observación', 'Anulado', 'Impreso'],
  'Cierres': ['Fecha y hora', 'Almacén', 'Material', 'Estado stock', 'Ronda', 'Legajo', 'Nombre', 'Tipo'],
  'Objetivos': ['Almacén', 'Material', 'Descripción', 'UMB', 'Estado stock', 'Cantidad SAP', 'Valor SAP ($)', 'Precio unitario ($)',
    '% valor acumulado', 'Clase', 'Prioridad', 'Tolerancia %', 'Líder', 'Área', 'Lotes'],
  'Resultados': ['Almacén', 'Material', 'Descripción', 'UMB', 'Estado stock', 'Clase', 'Cantidad SAP', 'Cantidad física',
    'Diferencia', 'Diferencia %', 'Diferencia $', 'Regla', 'Ronda actual', 'Estado', 'Área', 'Marbetes', 'Actualizado'],
  'Justificaciones': ['ID', 'Fecha y hora', 'Almacén', 'Material', 'Diferencia', 'Diferencia $', 'Motivo', 'Detalle', 'Evidencia',
    'Líder', 'Estado stock'],
  'Aprobaciones': ['ID', 'Fecha y hora', 'Almacén', 'Material', 'Diferencia $', 'Aprobador', 'Área', 'Decisión', 'Comentario',
    'Estado stock', 'Rol'],
  'Ajuste SAP': ['Grupo', 'Tipo', 'Centro', 'Almacén', 'Estado stock', 'Material', 'Lote', 'Cantidad física', 'UMB', 'Stock especial',
    'Proveedor', 'Doc. inventario', 'Estado carga', 'Mensaje']
};

var C_STOCK = { material: 0, centro: 1, descripcion: 2, almacen: 3, umb: 4, lote: 5, libre: 6, valorLibre: 8,
  traslado: 9, calidad: 11, valorCalidad: 12, bloqueado: 15, valorBloqueado: 16 };
var C_REG = { numero: 0, fecha: 1, almacen: 2, material: 3, descripcion: 4, lote: 5, tipoLote: 6, estado: 7, ronda: 8,
  cantidad: 9, umb: 10, legajo: 11, nombre: 12, origen: 13, obs: 14, anulado: 15, impreso: 16 };
var C_CIE = { fecha: 0, almacen: 1, material: 2, estado: 3, ronda: 4, legajo: 5, nombre: 6, tipo: 7 };
var C_OBJ = { almacen: 0, material: 1, descripcion: 2, umb: 3, estado: 4, cantidad: 5, valor: 6, precio: 7, pctAcumulado: 8,
  clase: 9, prioridad: 10, tolerancia: 11, lider: 12, area: 13, lotes: 14 };
var C_JUST = { id: 0, fecha: 1, almacen: 2, material: 3, diferencia: 4, diferenciaValor: 5, motivo: 6, detalle: 7, evidencia: 8,
  lider: 9, estado: 10 };
var C_APROB = { id: 0, fecha: 1, almacen: 2, material: 3, diferenciaValor: 4, aprobador: 5, area: 6, decision: 7, comentario: 8,
  estado: 9, rol: 10 };

var TZ = 'America/Argentina/Buenos_Aires';

function ss_() {
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) {}
  return ss || SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
}

function hoja_(nombre) {
  var h = ss_().getSheetByName(nombre);
  if (!h) throw new Error('No existe la pestaña "' + nombre + '". Usá el menú Inventario > Preparar inventario.');
  return h;
}

/** Filas de datos (sin encabezado). */
function datos_(nombre, columnas) {
  var h = hoja_(nombre);
  var n = h.getLastRow();
  if (n < 2) return [];
  return h.getRange(2, 1, n - 1, columnas || h.getLastColumn()).getValues();
}

/** Crea las pestañas y encabezados que falten. No borra nada. */
function asegurarEstructura_() {
  var ss = ss_();
  Object.keys(ENCABEZADOS).forEach(function (nombre) {
    var h = ss.getSheetByName(nombre);
    var enc = ENCABEZADOS[nombre];
    if (!h) {
      h = ss.insertSheet(nombre);
      h.getRange(1, 1, 1, enc.length).setValues([enc]).setFontWeight('bold').setBackground('#1F3864').setFontColor('#FFFFFF');
      h.setFrozenRows(1);
      return;
    }
    var actual = h.getRange(1, 1, 1, Math.max(h.getLastColumn(), 1)).getValues()[0];
    if (actual.join('|') !== enc.join('|')) {
      h.getRange(1, 1, 1, enc.length).setValues([enc]).setFontWeight('bold').setBackground('#1F3864').setFontColor('#FFFFFF');
    }
  });
}

function texto_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyyMMdd');
  return normalizarTexto_(v);
}

function material_(v) { return normalizarMaterial_(v instanceof Date ? texto_(v) : v); }

/** Lee una pestaña editada por personas usando los nombres de los encabezados. */
function tablaPorEncabezado_(nombre, campos) {
  var h = hoja_(nombre);
  var n = h.getLastRow();
  if (n < 1) return [];
  var valores = h.getRange(1, 1, n, h.getLastColumn()).getValues();
  var enc = valores[0].map(function (x) { return normalizarTexto_(x); });
  var idx = {};
  Object.keys(campos).forEach(function (k) {
    idx[k] = -1;
    for (var i = 0; i < enc.length; i++) {
      if (campos[k].some(function (p) { return enc[i].indexOf(p) === 0; })) { idx[k] = i; break; }
    }
  });
  return valores.slice(1).map(function (f) {
    var o = {};
    Object.keys(idx).forEach(function (k) { o[k] = idx[k] >= 0 ? f[idx[k]] : ''; });
    return o;
  });
}

function leerUsuarios_() {
  return tablaPorEncabezado_(HOJAS.USUARIOS, {
    legajo: ['LEGAJO'], nombre: ['NOMBRE'], rol: ['ROL'], area: ['ÁREA', 'AREA'], almacenes: ['ALMACEN', 'ALMACÉN'],
    reporta: ['REPORTA'], pin: ['PIN'], activo: ['ACTIVO']
  }).filter(function (u) { return String(u.legajo).trim(); }).map(function (u) {
    return {
      legajo: String(u.legajo).trim(), nombre: String(u.nombre || ''), rol: normalizarTexto_(u.rol) || 'OPERARIO',
      areaTexto: String(u.area || ''), area: normalizarArea_(u.area), almacenes: normalizarTexto_(u.almacenes),
      reporta: String(u.reporta || '').trim(), pin: String(u.pin).trim(), activo: normalizarTexto_(u.activo) !== 'NO'
    };
  });
}

function leerAlmacenes_() {
  return tablaPorEncabezado_(HOJAS.ALMACENES, {
    codigo: ['ALMAC'], descripcion: ['DESCRIP'], planta: ['PLANTA'], tipo: ['TIPO'], lider: ['LÍDER', 'LIDER'],
    incluir: ['INCLUIR'], area: ['ÁREA', 'AREA']
  }).filter(function (a) { return a.codigo; }).map(function (a) {
    return { codigo: texto_(a.codigo), descripcion: String(a.descripcion || ''), planta: String(a.planta || ''), tipo: a.tipo,
      lider: a.lider, incluir: normalizarTexto_(a.incluir) !== 'NO', area: normalizarArea_(a.area) || 'Producción' };
  });
}

/** Lee la pestaña Config por el texto del parámetro. */
function leerConfig_() {
  var filas = hoja_(HOJAS.CONFIG).getRange('A1:B40').getValues();
  var p = {};
  filas.forEach(function (f) { if (f[0]) p[String(f[0]).trim()] = f[1]; });
  var v = function (k, def) { return p[k] === '' || p[k] === undefined ? def : num_(p[k]); };
  var si = function (k, def) { return p[k] === '' || p[k] === undefined ? def : normalizarTexto_(p[k]) === 'SI'; };
  return {
    fecha: p['Fecha de inventario'], centro: String(p['Centro SAP'] || '1000'),
    corteA: v('Corte clase A (% del valor acumulado)', 0.8), corteB: v('Corte clase B (% del valor acumulado)', 0.95),
    tolerancias: { A: v('Tolerancia clase A', 0.01), B: v('Tolerancia clase B', 0.03), C: v('Tolerancia clase C', 0.05) },
    toleranciaMedida: v('Tolerancia adicional KG, L, M, M2', 0.02),
    montoMinimo: v('Diferencia mínima para reconteo ($)', 50000),
    montoSiempre: v('Diferencia que siempre pide reconteo ($)', 1000000),
    conteosAntesDeJustificar: v('Conteos antes de justificar', 2),
    carpetaEvidencias: String(p['Carpeta de evidencias (ID de Drive)'] || ''),
    aprobacionesHabilitadas: si('Aprobaciones habilitadas', false),
    ajustarDentroTolerancia: si('Ajustar diferencias dentro de tolerancia', false),
    reconteoOtraPersona: si('Reconteo por otra persona', true),
    lineasPorDocumento: v('Líneas por documento MI10', 10)
  };
}

function leerExcepciones_() {
  var m = {};
  datos_(HOJAS.EXCEPCIONES).forEach(function (f) {
    if (f[0] && f[1]) m[texto_(f[0]) + '|' + material_(f[1])] = { tolerancia: f[2], minimo: f[3] };
  });
  return m;
}

function ahora_() { return new Date(); }

function nuevoId_(prefijo) {
  return prefijo + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 1000).toString().padStart(3, '0');
}

/* Caché de datos grandes en partes (CacheService guarda hasta 100 KB por clave). */
function cacheGuardar_(clave, objeto, segundos) {
  var c = CacheService.getScriptCache();
  var txt = JSON.stringify(objeto);
  var partes = Math.ceil(txt.length / 90000);
  var m = {};
  for (var i = 0; i < partes; i++) m[clave + '_' + i] = txt.substr(i * 90000, 90000);
  m[clave + '_n'] = String(partes);
  c.putAll(m, segundos || 21600);
}

function cacheLeer_(clave) {
  var c = CacheService.getScriptCache();
  var n = c.get(clave + '_n');
  if (!n) return null;
  var claves = [];
  for (var i = 0; i < Number(n); i++) claves.push(clave + '_' + i);
  var m = c.getAll(claves);
  var txt = '';
  for (var j = 0; j < claves.length; j++) {
    if (m[claves[j]] === undefined || m[claves[j]] === null) return null;
    txt += m[claves[j]];
  }
  return JSON.parse(txt);
}

function versionCatalogo_() {
  return PropertiesService.getScriptProperties().getProperty('CAT_VER') || '0';
}

function invalidarCatalogo_() {
  PropertiesService.getScriptProperties().setProperty('CAT_VER', String(Date.now()));
}
