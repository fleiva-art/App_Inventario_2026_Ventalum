// Entorno simulado de Google (Sheets, caché, propiedades) para probar el código Apps Script con Node.
const fs = require('fs'), path = require('path'), vm = require('vm');
function crearEntorno(datos) {
function Hoja(nombre, filas) { this.nombre = nombre; this.d = filas.map(r => r.slice()); this.max = Math.max(1000, this.d.length); }
const cadena = { setFontWeight() { return cadena; }, setBackground() { return cadena; }, setFontColor() { return cadena; }, setNumberFormat() { return cadena; } };
Hoja.prototype = {
  getLastRow() { for (let i = this.d.length - 1; i >= 0; i--) if (this.d[i] && this.d[i].some(v => v !== '' && v !== null && v !== undefined)) return i + 1; return 0; },
  getLastColumn() { return Math.max(1, ...this.d.map(r => { let k = (r || []).length; while (k > 0 && (r[k - 1] === '' || r[k - 1] === undefined)) k--; return k; })); },
  getMaxRows() { return Math.max(this.max, this.d.length); },
  getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), this.getLastColumn()); },
  deleteRow(n) { this.d.splice(n - 1, 1); },
  insertRowsAfter(_, n) { this.max += n; },
  setFrozenRows() {},
  appendRow(v) { const r = this.getLastRow(); this.d[r] = v.map(x => typeof x === 'string' && x[0] === "'" ? x.slice(1) : x); },
  getRange(a, b, c, e) {
    const h = this;
    if (typeof a === 'string') { const m = a.match(/([A-Z]+)(\d+):([A-Z]+)(\d+)/); const col = s => s.charCodeAt(0) - 64; return h.getRange(+m[2], col(m[1]), +m[4] - +m[2] + 1, col(m[3]) - col(m[1]) + 1); }
    const fil = a, co = b, nf = c || 1, nc = e || 1;
    const rango = Object.assign(Object.create(cadena), {
      getValues() { const out = []; for (let i = 0; i < nf; i++) { const r = h.d[fil - 1 + i] || []; out.push(Array.from({ length: nc }, (_, j) => r[co - 1 + j] === undefined ? '' : r[co - 1 + j])); } return out; },
      setValues(v) { for (let i = 0; i < nf; i++) { h.d[fil - 1 + i] = h.d[fil - 1 + i] || []; for (let j = 0; j < nc; j++) h.d[fil - 1 + i][co - 1 + j] = v[i][j]; } return rango; },
      setValue(v) { return rango.setValues([[v]]); },
      getValue() { return rango.getValues()[0][0]; },
      setNumberFormat() { return rango; },
      clearContent() { for (let i = 0; i < nf; i++) { if (!h.d[fil - 1 + i]) continue; for (let j = 0; j < nc; j++) h.d[fil - 1 + i][co - 1 + j] = ''; } return rango; }
    });
    return rango;
  }
};
const alm = ['ALG1', 'ALG2', 'PTE1', 'PTE2'];
const almacenes = [...new Set(datos.stock.map(s => s.almacen))].sort();
const HD = {
  'Config': [['Parámetros'], [''], ['Parámetro', 'Valor'], ['Corte clase A (% del valor acumulado)', 0.8], ['Corte clase B (% del valor acumulado)', 0.95],
    ['Tolerancia clase A', 0.01], ['Tolerancia clase B', 0.03], ['Tolerancia clase C', 0.05], ['Tolerancia adicional KG, L, M, M2', 0.02],
    ['Diferencia mínima para reconteo ($)', 50000], ['Diferencia que siempre pide reconteo ($)', 1000000], ['Conteos antes de justificar', 2],
    ['Aprobaciones habilitadas', 'NO'], ['Centro SAP', '1000'], ['PIN inicial', '1234'], ['Minutos para avisar posible doble conteo', 15]],
  // Como la planilla real: varias columnas "Almacén" y un legajo repetido (jefe de dos áreas).
  'Usuarios': [['Legajo', 'Nombre', 'Rol', 'Área', 'Almacén', 'Almacén', 'Almacén', 'Almacén', 'PIN', 'Activo', 'Reporta a (legajo)'],
    ['9001', 'Analista', 'ANALISTA', 'PCP', 'TODOS', '', '', '', '1234', 'SI', ''],
    ['9002', 'Gerente SC', 'GERENTE', 'Supply Chain', 'Todo', '', '', '', '1234', 'SI', ''],
    ['9010', 'Jefe Logística', 'JEFE', 'Logística', 'ALG1', 'ALG2', 'PTE1', 'PTE2', '1234', 'SI', '9002'],
    ['700', 'Líder ALG2', 'LIDER', 'Logística', 'ALG2', '', '', '', '1234', 'SI', '9010'],
    ['523', 'Operario A', 'Personal de Logística', '', '', '', '', '', '1234', 'SI', '700'],
    ['524', 'Operario B', 'OPERARIO', '', '', '', '', '', '1234', 'SI', '700'],
    ['800', 'Calidad', 'Personal de Calidad', '', '', '', '', '', '1234', 'SI', '9020'],
    ['9020', 'Gerente Calidad', 'GERENTE', 'Calidad', 'RET1', 'RET2', 'SGEN', 'DEV1', '1234', 'SI', ''],
    ['9003', 'Gerente Producción', 'GERENTE', 'Producción', 'PRD1', 'PRD2', 'SGEN', 'VIDR', '1234', 'SI', ''],
    ['701', 'Líder 2 ALG2', 'LIDER', 'Logística', 'ALG2', '', '', '', '1234', 'SI', '9010'],
    ['525', 'Operario C', 'OPERARIO', '', '', '', '', '', '1234', 'SI', '701'],
    ['9010', 'Jefe Logística', 'JEFE', 'Mantenimiento', 'MANT', '', '', '', '', 'SI', '9002']],
  'Almacenes': [['Almacén', 'Descripción', 'Planta', 'Tipo', 'Líder responsable', 'Incluir en conteo', 'Área']].concat(
    almacenes.map(a => [a, '', '', 'Interno', '', 'SI', alm.includes(a) ? 'Logística' : 'Producción'])),
  'Motivos': [['Código', 'Motivo'], ['M01', 'Error de conteo'], ['M02', 'Consumo no notificado']],
  'Stock SAP': [['Material', 'Centro', 'Texto breve de material', 'Almacén', 'UMB', 'Lote', 'Libre utilización', 'Moneda', 'Valor libre util.',
    'Trans./Trasl.', 'Valor trans.', 'En control calidad', 'Valor en insp. cal.', 'Stock no libre', 'Valor no libre', 'Bloqueado',
    'Valor stock bloq.', 'Devoluciones', 'Valor stock bl. dev.']].concat(datos.stock.map((s, i) => [s.material, '1000', s.descripcion, s.almacen, s.umb, s.lote, s.libre, 'ARS', s.valorLibre,
      // Algunas filas con stock en tránsito (ALG2) y en devolución (RET1) para probar esos estados.
      s.almacen === 'ALG2' && i % 40 === 0 ? 5 : 0, s.almacen === 'ALG2' && i % 40 === 0 ? 5 * (s.valorLibre / (s.libre || 1) || 100) : 0,
      s.calidad, s.valorCalidad, 0, 0, s.bloqueado, s.valorBloqueado,
      s.almacen === 'RET1' && i % 10 === 0 ? 2 : 0, s.almacen === 'RET1' && i % 10 === 0 ? 2000 : 0])),
  'Excepciones': [['Almacén', 'Material', 'Tol', 'Min', 'Obs']],
  'Objetivos': [['h']], 'Resultados': [['h']], 'Justificaciones': [['h']], 'Aprobaciones': [['h']], 'Ajuste SAP': [['h']],
  'Simulación 2025': [['h']].concat(datos.sim.map(s => ['x', s.almacen, s.material, s.lote, s.estado, s.cantidad, '523']))
};
const hojas = {}; Object.keys(HD).forEach(k => hojas[k] = new Hoja(k, HD[k]));
const alertas = [], cache = {}, props = {};
const ss = { getSheetByName: n => hojas[n], getId: () => 'X', insertSheet: n => (hojas[n] = new Hoja(n, [])) };
const ctx = {
  console, Math, Date, JSON, String, Number, Object, Array, isNaN,
  SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss,
    getUi: () => ({ alert: (...a) => { alertas.push(a.slice(0, 2).join(': ')); return 'YES'; }, Button: { YES: 'YES' }, ButtonSet: {} }),
    getActive: () => ({ toast: () => {} }) },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; },
    putAll: m => Object.assign(cache, m), getAll: ks => Object.fromEntries(ks.filter(k => k in cache).map(k => [k, cache[k]])) }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
  Utilities: { formatDate: d => d.toISOString().slice(0, 10).replace(/-/g, ''), getUuid: () => 'tok' + Math.random(), base64Decode: () => [], newBlob: () => ({}) },
  ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } },
  module: undefined
};
vm.createContext(ctx);
['Logica.gs', 'Config.gs', 'Resultados.gs', 'Preparar.gs', 'Api.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script', f), 'utf8'), ctx, { filename: f }));
  return { ctx, hojas, alertas, cache };
}
module.exports = { crearEntorno };
