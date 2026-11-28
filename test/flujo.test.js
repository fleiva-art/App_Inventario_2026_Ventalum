// Prueba de punta a punta del código Apps Script con un Sheets simulado en memoria.
// Uso: node test/flujo.test.js <datos2025.json>
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const datos = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

function Hoja(nombre, filas) {
  this.nombre = nombre; this.d = filas.map(r => r.slice()); this.max = Math.max(1000, this.d.length);
}
Hoja.prototype = {
  getLastRow() { for (let i = this.d.length - 1; i >= 0; i--) if (this.d[i] && this.d[i].some(v => v !== '' && v !== null && v !== undefined)) return i + 1; return 0; },
  getLastColumn() { return Math.max(1, ...this.d.map(r => { let k = r.length; while (k > 0 && (r[k - 1] === '' || r[k - 1] === undefined)) k--; return k; })); },
  getMaxRows() { return Math.max(this.max, this.d.length); },
  insertRowsAfter(_, n) { this.max += n; },
  getName() { return this.nombre; },
  appendRow(v) { const r = this.getLastRow(); this.d[r] = v.map(x => typeof x === 'string' && x[0] === "'" ? x.slice(1) : x); },
  getRange(a, b, c, e) {
    const h = this;
    if (typeof a === 'string') { const m = a.match(/([A-Z]+)(\d+):([A-Z]+)(\d+)/); const col = s => s.charCodeAt(0) - 64; return h.getRange(+m[2], col(m[1]), +m[4] - +m[2] + 1, col(m[3]) - col(m[1]) + 1); }
    const fil = a, co = b, nf = c || 1, nc = e || 1;
    return {
      getValues() { const out = []; for (let i = 0; i < nf; i++) { const r = h.d[fil - 1 + i] || []; out.push(Array.from({ length: nc }, (_, j) => r[co - 1 + j] === undefined ? '' : r[co - 1 + j])); } return out; },
      setValues(v) { for (let i = 0; i < nf; i++) { h.d[fil - 1 + i] = h.d[fil - 1 + i] || []; for (let j = 0; j < nc; j++) h.d[fil - 1 + i][co - 1 + j] = v[i][j]; } return this; },
      setValue(v) { return this.setValues([[v]]); },
      clearContent() { for (let i = 0; i < nf; i++) { if (!h.d[fil - 1 + i]) continue; for (let j = 0; j < nc; j++) h.d[fil - 1 + i][co - 1 + j] = ''; } return this; },
      setNumberFormat() { return this; }
    };
  }
};
const HD = {
  'Config': [['Parámetros'], [''], ['Parámetro', 'Valor'], ['Fecha de inventario', '07/12/2026'], ['Centro SAP', '1000'],
    ['Corte clase A (% del valor acumulado)', 0.8], ['Corte clase B (% del valor acumulado)', 0.95], ['Tolerancia clase A', 0.01],
    ['Tolerancia clase B', 0.03], ['Tolerancia clase C', 0.05], ['Tolerancia adicional KG, L, M, M2', 0.02],
    ['Diferencia mínima para reconteo ($)', 50000], ['Diferencia que siempre pide reconteo ($)', 1000000], ['Conteos antes de justificar', 2],
    ['Carpeta de evidencias (ID de Drive)', ''], ['Marbetes por hoja A4', 8], ['Marbetes en blanco por almacén', 20], ['Aprobaciones habilitadas', 'NO']],
  'Usuarios': [['Legajo', 'Nombre', 'Rol', 'Área', 'Almacenes', 'PIN', 'Activo'], ['9001', 'Analista', 'ANALISTA', 'PCP', 'TODOS', '1234', 'SI'],
    ['9002', 'Hector', 'GERENTE', 'SC', 'TODOS', '1234', 'SI'], ['523', 'Operario', 'OPERARIO', 'LOGIS', 'ALG2', '1234', 'SI'], ['700', 'Lider', 'LIDER', '', 'ALG2,PRD2', '1234', 'SI']],
  'Almacenes': [['Almacén', 'Desc', 'Planta', 'Tipo', 'Líder', 'Incluir'], ['ALG2', 'Depósito P2', '2', 'Interno', 'Lider', 'SI'], ['PRD2', '', '2', 'Interno', '', 'SI']],
  'Motivos': [['Código', 'Motivo'], ['M01', 'Error de conteo'], ['M02', 'Consumo no notificado']],
  'Stock SAP': [['h']].concat(datos.stock.map(s => [s.material, '1000', s.descripcion, s.almacen, s.umb, s.lote, s.libre, 'ARS', s.valorLibre, 0, 0, s.calidad, s.valorCalidad, 0, 0, s.bloqueado, s.valorBloqueado, 0, 0])),
  'Excepciones': [['Almacén', 'Material', 'Tol', 'Min', 'Obs']],
  'Objetivos': [['h']], 'Marbetes': [['h']], 'Conteos': [['h']], 'Resultados': [['h']], 'Justificaciones': [['h']], 'Aprobaciones': [['h']], 'Ajuste SAP': [['h']],
  'Simulación 2025': [['h']].concat(datos.sim.map(s => ['x', s.almacen, s.material, s.lote, s.estado, s.cantidad, '523']))
};
const hojas = {}; Object.keys(HD).forEach(k => hojas[k] = new Hoja(k, HD[k]));
const alertas = [];
const cache = {};
const ctx = {
  console, Math, Date, JSON, String, Number, Object, Array, isNaN,
  SpreadsheetApp: {
    getActiveSpreadsheet: () => ({ getSheetByName: n => hojas[n], getId: () => 'X' }),
    getUi: () => ({ alert: (...a) => { alertas.push(a.slice(0, 2).join(': ')); return 'YES'; }, Button: { YES: 'YES' }, ButtonSet: {} }),
    getActive: () => ({ toast: () => {} })
  },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'X', setProperty() {} }) },
  Utilities: { formatDate: (d) => d.toISOString().slice(0, 10).replace(/-/g, ''), getUuid: () => 'tok' + Math.random(), base64Decode: () => [], newBlob: () => ({}) },
  module: undefined
};
vm.createContext(ctx);
['Logica.gs', 'Config.gs', 'Resultados.gs', 'Preparar.gs', 'Api.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script', f), 'utf8'), ctx, { filename: f }));
const R = (cod, ...a) => vm.runInContext(cod, ctx)(...a);

ctx.menuPrepararInventario();
console.log(alertas.pop());
const marb = hojas['Marbetes'];
assert(marb.getLastRow() > 1000, 'marbetes generados');

// Login y permisos
assert.throws(() => ctx.apiLogin('523', '0000'), /incorrecto/);
const op = ctx.apiLogin('523', '1234').token, lid = ctx.apiLogin('700', '1234').token, an = ctx.apiLogin('9001', '1234').token, ger = ctx.apiLogin('9002', '1234').token;
const ini = ctx.apiInicio(op);
assert.deepStrictEqual(ini.almacenes.map(a => a.codigo), ['ALG2'], 'operario ve solo su almacén');
assert.throws(() => ctx.apiListaAlmacen(op, 'PRD2'), /No tenés asignado/);
assert.throws(() => ctx.apiDashboard(op), /permiso/);

// Lista y conteo de un artículo A con un solo marbete
const lista = ctx.apiListaAlmacen(op, 'ALG2');
assert(lista[0].clase === 'A' && lista[0].estadoMarbete === 'PENDIENTE');
assert(!('cantidad' in lista[0]), 'la lista no muestra cantidades de SAP');
const modelo = ctx.cargarModelo_();
const clavesUnMarb = Object.keys(modelo.marbetesPorClave).filter(k => k.startsWith('ALG2|') && modelo.marbetesPorClave[k].length === 1 && modelo.objetivos[k] && modelo.objetivos[k].clase === 'A' && modelo.objetivos[k].cantidad > 10);
const k = clavesUnMarb[0], g = modelo.objetivos[k], nro = modelo.marbetesPorClave[k][0].numero;
console.log('Probando', k, 'SAP', g.cantidad, 'precio', Math.round(g.precio));
const mInfo = ctx.apiMarbete(op, nro);
assert.strictEqual(mInfo.ronda, 1); assert(!('cantidadSap' in mInfo));
let r = ctx.apiRegistrarConteo(op, { numero: nro, cantidad: g.cantidad * 0.5, contadores: '523 y 983' });
assert.strictEqual(r.estado, 'RECONTAR', 'mitad de lo de SAP pide reconteo');
assert(!JSON.stringify(r).includes(String(g.cantidad)), 'respuesta sin cantidad SAP');
const m2 = ctx.apiMarbete(op, nro);
assert.strictEqual(m2.ronda, 2, 'pasa a ronda 2'); assert(m2.esReconteo);
assert.strictEqual(ctx.apiListaAlmacen(op, 'ALG2')[0].estadoMarbete, 'RECONTAR', 'reconteos primero en la lista');
r = ctx.apiRegistrarConteo(op, { numero: nro, cantidad: g.cantidad * 0.5 });
assert.strictEqual(r.estado, 'JUSTIFICAR');
assert.strictEqual(ctx.apiRegistrarConteo(op, { numero: nro, cantidad: 3 }).estado, 'YA_CONTADO');
assert.throws(() => ctx.apiRegistrarConteo(op, { numero: nro, cantidad: 3, corregir: true }), /Solo el líder/);

// Líder justifica
const pend = ctx.apiPendientes(lid, 'ALG2');
const pj = pend.justificar.find(x => x.clave === k);
assert(pj && pj.cantidadSap === g.cantidad, 'líder ve SAP al justificar');
assert.throws(() => ctx.apiJustificar(lid, { clave: k, motivo: '', detalle: 'xxxxx' }), /motivo/);
ctx.apiJustificar(lid, { clave: k, motivo: 'M02', detalle: 'Consumo de la semana sin notificar' });
assert.strictEqual(ctx.resultadoDe_(ctx.cargarModelo_(), k).estado, 'JUSTIFICADO');

// Marbete en blanco con material fuera de listado
const blanco = ctx.apiListaAlmacen(op, 'ALG2').find(m => m.estadoMarbete === 'LIBRE');
assert.throws(() => ctx.apiRegistrarConteo(op, { numero: blanco.numero, cantidad: 5 }), /indicá el material/);
r = ctx.apiRegistrarConteo(op, { numero: blanco.numero, cantidad: 5, material: '585A7071', lote: '261127M', estado: 'Libre' });
console.log('Blanco 585A7071 en ALG2 ->', r.estado);

// Simulación 2025 completa
ctx.menuSimular2025();
console.log(alertas.pop());
const dash = ctx.apiDashboard(an);
console.log('Dashboard', JSON.stringify(dash.totales), JSON.stringify(dash.estados));
assert(dash.pareto.length > 0 && dash.verMontos);
const dashLid = ctx.apiDashboard(lid);
assert(!dashLid.verMontos && dashLid.pareto.every(p => !('valor' in p)), 'líder no ve $');
assert(dashLid.almacenes.every(a => ['ALG2', 'PRD2'].includes(a.almacen)));

// Aprobación
assert.throws(() => ctx.apiAprobar(ger, { claves: [k], decision: 'APROBADO' }), /no están habilitadas/);
hojas['Config'].d[17][1] = 'SI';
const ap = ctx.apiAprobaciones(ger);
assert(ap.habilitadas && ap.lista.some(x => x.clave === k));
assert.throws(() => ctx.apiAprobar(ger, { claves: [k], decision: 'RECHAZADO' }), /comentario/);
assert.strictEqual(ctx.apiAprobar(ger, { claves: [k], decision: 'APROBADO' }).registradas, 1);
assert.strictEqual(ctx.resultadoDe_(ctx.cargarModelo_(), k).estado, 'APROBADO');

// Recalcular todo da lo mismo que el incremental
ctx.recalcularTodo_();
const res = hojas['Resultados'].d.slice(1).filter(f => f[0]);
const fila = res.find(f => f[0] === g.almacen && f[1] === g.material && f[4] === g.estado);
assert.strictEqual(fila[13], 'APROBADO');

// Ajuste SAP
ctx.menuGenerarAjuste();
console.log(alertas.pop());
const aj = hojas['Ajuste SAP'].d.slice(1).filter(f => f[0]);
const ajK = aj.filter(f => f[0] === g.material && f[2] === g.almacen);
assert(ajK.length >= 1);
console.log('Ajuste', g.material, ajK.map(f => f[3] + ':' + f[6]).join(' '));

// Impresión
const imp = ctx.apiMarbetesImprimir(an, 'ALG2', 'LISTADO', true);
assert(imp.length > 0 && imp[0].numero);
ctx.apiMarcarImpresos(an, imp.slice(0, 3).map(m => m.numero));
assert.strictEqual(ctx.apiMarbetesImprimir(an, 'ALG2', 'LISTADO', true).length, imp.length - 3);
console.log('Flujo completo OK');
