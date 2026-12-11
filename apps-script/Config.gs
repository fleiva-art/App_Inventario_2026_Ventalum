/**
 * Pestañas, columnas, estructura y lectura de parámetros.
 */

var HOJAS = {
  CONFIG: 'Config', USUARIOS: 'Usuarios', ALMACENES: 'Almacenes', MOTIVOS: 'Motivos',
  STOCK: 'Stock SAP', EXCEPCIONES: 'Excepciones', ASIGNACION: 'Asignación de materiales', OBJETIVOS: 'Objetivos', REGISTRO: 'Registro de marbetes',
  CIERRES: 'Cierres', RESULTADOS: 'Resultados', JUSTIFICACIONES: 'Justificaciones',
  APROBACIONES: 'Aprobaciones', AJUSTE: 'Ajuste SAP', PARA_SAP: 'Para SAP', SIMULACION: 'Simulación 2025'
};

var ENCABEZADOS = {
  'Registro de marbetes': ['N° marbete', 'Fecha y hora', 'Almacén', 'Material', 'Descripción', 'Lote', 'Tipo de lote',
    'Estado stock', 'Ronda', 'Cantidad', 'UMB', 'Legajo', 'Nombre', 'Origen', 'Observación', 'Anulado', 'Impreso', 'Alerta',
    'Cargó (legajo)', 'Cargó (nombre)', 'Pedido', 'Posición'],
  'Cierres': ['Fecha y hora', 'Almacén', 'Material', 'Estado stock', 'Ronda', 'Legajo', 'Nombre', 'Tipo'],
  'Objetivos': ['Almacén', 'Material', 'Descripción', 'UMB', 'Estado stock', 'Cantidad SAP', 'Valor SAP ($)', 'Precio unitario ($)',
    '% valor acumulado', 'Clase', 'Prioridad', 'Tolerancia %', 'Líder', 'Área', 'Lotes'],
  'Resultados': ['Almacén', 'Material', 'Descripción', 'UMB', 'Estado stock', 'Clase', 'Cantidad SAP', 'Cantidad física',
    'Diferencia', 'Diferencia %', 'Diferencia $', 'Regla', 'Ronda actual', 'Estado', 'Área', 'Marbetes', 'Actualizado'],
  'Justificaciones': ['ID', 'Fecha y hora', 'Almacén', 'Material', 'Diferencia', 'Diferencia $', 'Motivo', 'Detalle', 'Evidencia',
    'Líder', 'Estado stock'],
  'Aprobaciones': ['ID', 'Fecha y hora', 'Almacén', 'Material', 'Diferencia $', 'Aprobador', 'Área', 'Decisión', 'Comentario',
    'Estado stock', 'Rol'],
  // Líneas para la transacción zmm_inventario_proc: se agregan al aprobar el gerente. Opción 3 (no PROC sin pedidos)
  // u opción 2 (no PROC con pedidos, Vidrios). Estado: PENDIENTE, REVISAR, AJUSTADO o ANULADO (se puede cambiar a mano).
  'Para SAP': ['ID', 'Estado', 'Opción', 'Almacen', 'Pedido', 'Posicion', 'Material', 'Lote', 'Tipo Stock', 'Cantidad', 'UM', 'Cero',
    'Fecha', 'Texto Libre', 'Dif. cantidad', 'Dif. $', 'Aprobó', 'Fecha aprobación', 'Doc. SAP', 'Estado stock', 'Observación'],
  'Ajuste SAP': ['Grupo', 'Tipo', 'Centro', 'Almacén', 'Estado stock', 'Material', 'Lote', 'Cantidad física', 'UMB', 'Stock especial',
    'Proveedor', 'Doc. inventario', 'Estado carga', 'Mensaje']
};

var ENCABEZADO_STOCK = ['Material', 'Centro', 'Texto breve de material', 'Almacén', 'UMB', 'Lote', 'Libre utilización', 'Moneda',
  'Valor libre util.', 'Trans./Trasl.', 'Valor trans.', 'En control calidad', 'Valor en insp. cal.', 'Stock no libre', 'Valor no libre',
  'Bloqueado', 'Valor stock bloq.', 'Devoluciones', 'Valor stock bl. dev.'];
var C_REG = { numero: 0, fecha: 1, almacen: 2, material: 3, descripcion: 4, lote: 5, tipoLote: 6, estado: 7, ronda: 8,
  cantidad: 9, umb: 10, legajo: 11, nombre: 12, origen: 13, obs: 14, anulado: 15, impreso: 16, alerta: 17,
  cargoLegajo: 18, cargoNombre: 19, pedido: 20, posicion: 21 };
/** Legajo y Nombre del registro son de quien contó; "Cargó" es quien lo cargó en el celular si fue otra persona. */
var C_CIE = { fecha: 0, almacen: 1, material: 2, estado: 3, ronda: 4, legajo: 5, nombre: 6, tipo: 7 };
var C_OBJ = { almacen: 0, material: 1, descripcion: 2, umb: 3, estado: 4, cantidad: 5, valor: 6, precio: 7, pctAcumulado: 8,
  clase: 9, prioridad: 10, tolerancia: 11, lider: 12, area: 13, lotes: 14 };
var C_JUST = { id: 0, fecha: 1, almacen: 2, material: 3, diferencia: 4, diferenciaValor: 5, motivo: 6, detalle: 7, evidencia: 8,
  lider: 9, estado: 10 };
var C_PSAP = { id: 0, estado: 1, opcion: 2, almacen: 3, pedido: 4, posicion: 5, material: 6, lote: 7, tipoStock: 8, cantidad: 9, um: 10,
  cero: 11, fecha: 12, texto: 13, difCantidad: 14, difValor: 15, aprobo: 16, fechaAprob: 17, doc: 18, estadoStock: 19, obs: 20 };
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
/** Lee una pestaña por nombre de columna. Los campos de `multiples` juntan todas las columnas que coinciden (separadas por coma). */
function tablaPorEncabezado_(nombre, campos, multiples) {
  var h = hoja_(nombre);
  var n = h.getLastRow();
  if (n < 1) return [];
  var valores = h.getRange(1, 1, n, h.getLastColumn()).getValues();
  var enc = valores[0].map(function (x) { return normalizarTexto_(x); });
  var idx = {};
  Object.keys(campos).forEach(function (k) {
    idx[k] = [];
    for (var i = 0; i < enc.length; i++) {
      if (campos[k].some(function (p) { return enc[i].indexOf(p) === 0; })) {
        idx[k].push(i);
        if (!multiples || multiples.indexOf(k) < 0) break;
      }
    }
  });
  return valores.slice(1).map(function (f) {
    var o = {};
    Object.keys(idx).forEach(function (k) {
      if (idx[k].length > 1) {
        o[k] = idx[k].map(function (i) { return String(f[i] === undefined ? '' : f[i]).trim(); }).filter(function (x) { return x; }).join(',');
      } else o[k] = idx[k].length ? f[idx[k][0]] : '';
    });
    return o;
  });
}

/** Lista de almacenes de un texto ("PRD1, SPP1" o varias columnas). TODO/TODOS = todos (lista vacía con todos = true). */
function listaAlmacenes_(texto) {
  var lista = [];
  var todos = false;
  normalizarTexto_(texto).split(/[,;\s]+/).forEach(function (a) {
    if (!a) return;
    if (a === 'TODO' || a === 'TODOS') todos = true;
    else if (lista.indexOf(a) < 0) lista.push(a);
  });
  return { todos: todos, lista: todos ? [] : lista };
}

/**
 * Usuarios. Los almacenes pueden ir en una columna separados por coma o en varias columnas "Almacén".
 * Si un legajo aparece en varias filas (por ejemplo, jefe de dos áreas), se unen sus almacenes:
 * rol, área, PIN y "reporta a" salen de la primera fila que los tenga.
 */
function leerUsuarios_() {
  var filas = tablaPorEncabezado_(HOJAS.USUARIOS, {
    legajo: ['LEGAJO'], nombre: ['NOMBRE'], rol: ['ROL'], area: ['ÁREA', 'AREA'], almacenes: ['ALMACEN', 'ALMACÉN'],
    reporta: ['REPORTA'], pin: ['PIN'], activo: ['ACTIVO']
  }, ['almacenes']).filter(function (u) { return String(u.legajo).trim() && normalizarTexto_(u.activo) !== 'NO'; });
  var porLegajo = {}, orden = [];
  filas.forEach(function (f) {
    var legajo = String(f.legajo).trim();
    var u = porLegajo[legajo];
    if (!u) {
      u = porLegajo[legajo] = { legajo: legajo, nombre: '', rol: '', rolOriginal: '', areaTexto: '', area: '', almacenes: '',
        reporta: '', pin: '', activo: true, filas: 0 };
      orden.push(legajo);
    }
    u.filas++;
    if (!u.nombre) u.nombre = String(f.nombre || '');
    // Si una fila es analista, gerente o jefe y otra es personal, queda el rol más alto.
    var rol = rolInterno_(f.rol);
    if (!u.rol || (ROLES[rol] && NIVEL_ROL[rol] > NIVEL_ROL[u.rol])) { u.rol = rol; u.rolOriginal = String(f.rol || ''); }
    if (!u.areaTexto && f.area) { u.areaTexto = String(f.area); u.area = normalizarArea_(f.area); }
    var alm = normalizarTexto_(f.almacenes);
    if (alm) u.almacenes = u.almacenes ? u.almacenes + ',' + alm : alm;
    if (!u.reporta) u.reporta = String(f.reporta || '').trim();
    if (!u.pin && String(f.pin).trim()) u.pin = String(f.pin).trim();
  });
  return orden.map(function (k) { return porLegajo[k]; });
}
var NIVEL_ROL = { OPERARIO: 1, LIDER: 2, JEFE: 3, GERENTE: 4, ANALISTA: 5 };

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
    pinInicial: String(p['PIN inicial'] === undefined || p['PIN inicial'] === '' ? '1234' : p['PIN inicial']).trim(),
    minutosDuplicado: v('Minutos para avisar posible doble conteo', 15),
    lineasPorDocumento: v('Líneas por documento MI10', 10),
    // Etapa 2: impresión apagada salvo que Config diga SI; cierre automático de artículos sin respuesta (0 = no cerrar);
    // almacenes donde el conteo pide pedido y posición (Vidrios).
    impresionHabilitada: si('Impresión habilitada', false),
    minutosCierreAuto: v('Minutos para cierre automático', 10),
    // Excel para SAP (zmm_inventario_proc). Tipo Stock: Libre = 1; Calidad y Bloqueado se completan en Config.
    fechaAjusteSap: fechaSap_(p['Fecha del ajuste SAP'], '06.12.2026'),
    textoAjusteSap: String(p['Texto libre ajuste SAP'] || 'INVENTARIO DIC 2026').trim().toUpperCase(),
    tipoStock: { Libre: String(p['Tipo Stock Libre'] === undefined || p['Tipo Stock Libre'] === '' ? '1' : p['Tipo Stock Libre']).trim(),
      Calidad: String(p['Tipo Stock Calidad'] === undefined ? '' : p['Tipo Stock Calidad']).trim(),
      Bloqueado: String(p['Tipo Stock Bloqueado'] === undefined ? '' : p['Tipo Stock Bloqueado']).trim() },
    almacenesConPedido: listaAlmacenes_(p['Almacenes con pedido y posición'] === undefined || p['Almacenes con pedido y posición'] === '' ? 'VIDR' :
      p['Almacenes con pedido y posición']).lista
  };
}

/** Fecha con puntos (dd.mm.aaaa) para SAP, aunque en Config la escriban como fecha o con barras. */
function fechaSap_(v, def) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'dd.MM.yyyy');
  var t = String(v === undefined || v === null ? '' : v).trim();
  if (!t) return def;
  var m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (!m) return t;
  var y = m[3].length === 2 ? '20' + m[3] : m[3];
  return ('0' + m[1]).slice(-2) + '.' + ('0' + m[2]).slice(-2) + '.' + y;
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

/**
 * Lee la MB52 de la pestaña Stock SAP por el nombre de las columnas, así sirve pegada tal cual sale de SAP
 * (con o sin la columna de descripción del almacén, y con el encabezado en cualquiera de las primeras filas).
 */
function columnasStock_(encabezado) {
  var enc = encabezado.map(function (x) { return normalizarTexto_(x); });
  var buscar = function (exactos, prefijos) {
    for (var i = 0; i < enc.length; i++) if (exactos.indexOf(enc[i]) >= 0) return i;
    for (var j = 0; j < enc.length; j++) if (prefijos.some(function (p) { return enc[j].indexOf(p) === 0; })) return j;
    return -1;
  };
  return {
    material: buscar(['MATERIAL'], []), centro: buscar(['CE.', 'CENTRO'], []), descripcion: buscar([], ['TEXTO BREVE']),
    almacen: buscar(['ALM.', 'ALMACÉN', 'ALMACEN'], []), umb: buscar(['UMB'], []), lote: buscar(['LOTE'], []),
    libre: buscar([], ['LIBRE UTILIZ']), valorLibre: buscar([], ['VALOR LIBRE']), traslado: buscar(['TRANS./TRASL.'], ['TRANS./TRASL', 'TRANS.', 'TRASL']),
    valorTraslado: buscar([], ['VAL.TRANS', 'VALOR TRANS']), devolucion: buscar([], ['DEVOLUCION']),
    valorDevolucion: buscar([], ['VAL.STOCK BL.DEV', 'VAL.STOCK BL. DEV', 'VALOR STOCK BL.DEV', 'VALOR STOCK BL. DEV']),
    calidad: buscar([], ['EN CONTROL CALIDAD', 'EN CTRLCAL']), valorCalidad: buscar([], ['VALOR EN INSP']),
    bloqueado: buscar(['BLOQUEADO'], []), valorBloqueado: buscar([], ['VALOR STOCK BLOQ'])
  };
}

function leerStockSap_() {
  var h = hoja_(HOJAS.STOCK);
  var n = h.getLastRow();
  if (n < 2) return [];
  var valores = h.getRange(1, 1, n, h.getLastColumn()).getValues();
  var fila = -1;
  for (var i = 0; i < Math.min(6, valores.length); i++) {
    if (valores[i].some(function (x) { return normalizarTexto_(x) === 'MATERIAL'; })) { fila = i; break; }
  }
  if (fila < 0) throw new Error('No encuentro la fila de encabezado (Material, Almacén, Lote...) en la pestaña Stock SAP.');
  var c = columnasStock_(valores[fila]);
  ['material', 'almacen', 'lote', 'libre', 'valorLibre'].forEach(function (k) {
    if (c[k] < 0) throw new Error('Falta la columna "' + k + '" en Stock SAP. Revisá que sea la MB52 completa.');
  });
  var v = function (f, k) { return c[k] >= 0 ? f[c[k]] : ''; };
  return valores.slice(fila + 1).filter(function (f) { return v(f, 'material') && v(f, 'almacen'); }).map(function (f) {
    return {
      material: material_(v(f, 'material')), descripcion: String(v(f, 'descripcion') || '').trim(), almacen: texto_(v(f, 'almacen')),
      umb: String(v(f, 'umb') || '').trim(), lote: texto_(v(f, 'lote')), libre: num_(v(f, 'libre')), valorLibre: num_(v(f, 'valorLibre')),
      calidad: num_(v(f, 'calidad')), valorCalidad: num_(v(f, 'valorCalidad')), bloqueado: num_(v(f, 'bloqueado')),
      valorBloqueado: num_(v(f, 'valorBloqueado')), traslado: num_(v(f, 'traslado')), valorTraslado: num_(v(f, 'valorTraslado')),
      devolucion: num_(v(f, 'devolucion')), valorDevolucion: num_(v(f, 'valorDevolucion'))
    };
  });
}

/**
 * Convierte el texto de una MB52 exportada de SAP (archivo .xls que en realidad es texto separado por tabulaciones)
 * en filas con las columnas de la pestaña Stock SAP. Lotes y materiales quedan como texto.
 */
function parsearMb52_(texto) {
  var lineas = String(texto).replace(/^\uFEFF/, '').split(/\r?\n/).map(function (l) { return l.split('\t'); });
  return mb52DesdeMatriz_(lineas);
}

/** Igual que parsearMb52_, a partir de una matriz de valores (por ejemplo, una planilla de Google). */
function mb52DesdeMatriz_(lineas) {
  var fila = -1;
  for (var i = 0; i < Math.min(10, lineas.length); i++) {
    if (lineas[i].some(function (x) { return normalizarTexto_(x) === 'MATERIAL'; })) { fila = i; break; }
  }
  if (fila < 0) throw new Error('El archivo no parece una MB52: no tiene la columna Material.');
  var c = columnasStock_(lineas[fila]);
  var idx = function (nombre) { var e = lineas[fila].map(normalizarTexto_); return e.indexOf(nombre); };
  var cols = [c.material, c.centro, c.descripcion, c.almacen, c.umb, c.lote, c.libre, idx('MON.'), c.valorLibre, c.traslado,
    c.valorTraslado, c.calidad, c.valorCalidad, idx('STOCK NO LIBRE'), idx('VALOR NO LIBRE'), c.bloqueado, c.valorBloqueado,
    c.devolucion, c.valorDevolucion];
  var numericas = [6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  return lineas.slice(fila + 1).filter(function (l) {
    return c.material >= 0 && l[c.material] && String(l[c.material]).trim() && c.almacen >= 0 && String(l[c.almacen] || '').trim();
  }).map(function (l) {
    return cols.map(function (ci, j) {
      var x = ci >= 0 ? String(l[ci] === undefined ? '' : l[ci]).trim() : '';
      if (numericas.indexOf(j) >= 0) return num_(x);
      if (j === 0) return normalizarMaterial_(x);
      return x;
    });
  });
}

/** Nombres de rol que se pueden usar en la pestaña Usuarios. "Personal de planta" es el operario. */
var ROL_TEXTO = { OPERARIO: 'Personal de planta', LIDER: 'Líder', JEFE: 'Jefe', GERENTE: 'Gerente', ANALISTA: 'Analista' };
/** "Personal de Logística", "Personal de Calidad"... El área sale del nombre del rol si la columna Área está vacía. */
var PERSONAL = { PLANTA: ['Personal de planta', 'Producción'], PRODUCCION: ['Personal de Producción', 'Producción'],
  LOGISTICA: ['Personal de Logística', 'Logística'], CALIDAD: ['Personal de Calidad', 'Calidad'], INGENIERIA: ['Personal de Ingeniería', 'Ingeniería'] };
function personalDe_(v) {
  var t = normalizarTexto_(v).replace(/Á/g, 'A').replace(/É/g, 'E').replace(/Í/g, 'I').replace(/Ó/g, 'O').replace(/Ú/g, 'U');
  var m = t.match(/^PERSONAL( DE)? (\w+)/);
  return m && PERSONAL[m[2]] ? PERSONAL[m[2]] : null;
}
function rolTexto_(u) {
  if (u.rol === 'OPERARIO') { var p = personalDe_(u.rolOriginal); return p ? p[0] : 'Personal de planta'; }
  return ROL_TEXTO[u.rol] || u.rol;
}
function rolInterno_(v) {
  var r = normalizarTexto_(v).replace(/Í/g, 'I');
  if (!r || r.indexOf('PERSONAL') === 0 || r === 'OPERARIO') return 'OPERARIO';
  return r;
}
