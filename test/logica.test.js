// Pruebas de la lógica pura: node test/logica.test.js [datos2025.json]
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const ctx = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../apps-script/Logica.gs'), 'utf8'), ctx);
const L = ctx.module.exports;
const cfg = { tolerancias: { A: 0.01, B: 0.03, C: 0.05 }, toleranciaMedida: 0.02, montoMinimo: 50000, montoSiempre: 1000000, conteosAntesDeJustificar: 2 };
const ev = (sap, fis, precio, clase = 'A', umb = 'UN', exc) => L.evaluarDiferencia_({ cantidadSap: sap, cantidadFisica: fis, precio, clase, umb }, cfg, exc);

// Tolerancias
assert.strictEqual(ev(100, 100, 10).dentro, true);
assert.strictEqual(ev(100, 98, 100000).dentro, false, 'A 2% y $200k afuera');
assert.strictEqual(ev(100, 98, 100).dentro, true, 'debajo del mínimo');
assert.strictEqual(ev(1000, 999, 2000000).dentro, false, 'supera monto máximo');
assert.strictEqual(ev(100, 96, 100000, 'C').dentro, true);
assert.strictEqual(ev(100, 94, 100000, 'C').dentro, false);
assert.strictEqual(ev(100, 97, 100000, 'A', 'KG').dentro, true, 'KG suma 2%');
assert.strictEqual(ev(0, 5, 0).dentro, false, 'sin SAP sin precio');
assert.strictEqual(ev(100, 90, 10000, 'A', 'UN', { tolerancia: 0.15 }).dentro, true, 'excepción');

// Códigos y QR
assert.strictEqual(L.normalizarMaterial_('000000000017400017'), '17400017');
assert.strictEqual(L.normalizarMaterial_(' 585a7071 '), '585A7071');
assert.strictEqual(L.normalizarMaterial_('CODIGO:000000000017400017'), '17400017');
assert.strictEqual(L.normalizarMaterial_('0'), '0');
let q = L.interpretarQR_('585A7071,150,261127M,20261127');
assert.strictEqual(q.material, '585A7071'); assert.strictEqual(q.lote, '261127M');
q = L.interpretarQR_('000000000017400017');
assert.strictEqual(q.material, '17400017'); assert.strictEqual(q.lote, '');
q = L.interpretarQR_('583B8096,,2026S48,');
assert.strictEqual(q.material, '583B8096'); assert.strictEqual(q.lote, '2026S48');
q = L.interpretarQR_('CODIGO:583B8096\nCantidad:88ST\nLote:2026S48');
assert.strictEqual(q.material, '583B8096'); assert(q.partes.includes('2026S48'));

// Lotes
assert.strictEqual(L.tipoDeLote_('L1', ['L1', 'L2'], ['L1', 'L2', 'L3']), 'SAP');
assert.strictEqual(L.tipoDeLote_('L3', ['L1'], ['L1', 'L3']), 'OTRO_ALMACEN');
assert.strictEqual(L.tipoDeLote_('', ['L1'], ['L1']), 'SIN_LOTE');
assert.strictEqual(L.tipoDeLote_('XX', ['L1'], ['L1']), 'INVALIDO');
assert.strictEqual(L.tipoDeLote_('', [], ['', '']), 'NO_APLICA');

// Áreas
assert.strictEqual(L.areaDeGrupo_('PRD1', 'Calidad', { PRD1: 'Producción' }), 'Calidad');
assert.strictEqual(L.areaDeGrupo_('ALG1', 'Libre', { ALG1: 'Logística' }), 'Logística');
assert.strictEqual(L.normalizarArea_('Supply Chain'), 'Logística');
assert.strictEqual(L.normalizarArea_('Ingenieria'), 'Ingeniería');

// Varios marbetes por artículo (posiciones) y cierre
const g = { cantidad: 100, precio: 100000, clase: 'A', umb: 'UN' };
const d = (conteos, cierres, j, dec) => L.derivarResultado_(g, conteos, cierres, j, dec, cfg);
assert.strictEqual(d([], {}).estado, 'PENDIENTE');
assert.strictEqual(d([{ ronda: 1, cantidad: 60 }], {}).estado, 'EN CONTEO', 'faltante sin cerrar espera más posiciones');
assert.strictEqual(d([{ ronda: 1, cantidad: 60 }, { ronda: 1, cantidad: 40 }], {}).estado, 'OK', 'dos posiciones suman lo de SAP');
assert.strictEqual(d([{ ronda: 1, cantidad: 130 }], {}).estado, 'EN CONTEO', 'sobrante: la ronda sigue abierta hasta el cierre');
let rs = d([{ ronda: 1, cantidad: 130 }], {});
assert.strictEqual(L.rondaParaContar_(rs), 1, 'otra posición del sobrante sigue en la ronda 1');
rs = d([{ ronda: 1, cantidad: 130 }], { 1: true });
assert.strictEqual(rs.estado, 'RECONTAR', 'sobrante cerrado pide reconteo'); assert.strictEqual(L.rondaParaContar_(rs), 2);
let r = d([{ ronda: 1, cantidad: 60 }], { 1: true });
assert.strictEqual(r.estado, 'RECONTAR'); assert.strictEqual(L.rondaParaContar_(r), 2);
assert.strictEqual(d([], { 1: true }).estado, 'RECONTAR', 'cerrado sin contar = 0');
assert.strictEqual(d([{ ronda: 1, cantidad: 60 }, { ronda: 2, cantidad: 70 }], { 1: true }).estado, 'EN RECONTEO');
assert.strictEqual(d([{ ronda: 1, cantidad: 60 }, { ronda: 2, cantidad: 100 }], { 1: true }).estado, 'OK', 'el reconteo reemplaza al primer conteo');
const c2 = [{ ronda: 1, cantidad: 60 }, { ronda: 2, cantidad: 70 }];
assert.strictEqual(d(c2, { 1: true, 2: true }).estado, 'JUSTIFICAR');
assert.strictEqual(d([{ ronda: 1, cantidad: 60 }], { 1: true, 2: true }).estado, 'JUSTIFICAR', 'reconteo cerrado sin contar = 0');
assert.strictEqual(d(c2, { 1: true, 2: true }, [{ fecha: 10 }]).estado, 'JUSTIFICADO');
assert.strictEqual(d(c2, { 1: true, 2: true }, [{ fecha: 10 }], [{ fecha: 20, decision: 'PREAPROBADO' }]).estado, 'PREAPROBADO');
assert.strictEqual(d(c2, { 1: true, 2: true }, [{ fecha: 10 }], [{ fecha: 20, decision: 'PREAPROBADO' }, { fecha: 30, decision: 'APROBADO' }]).estado, 'APROBADO');
assert.strictEqual(d(c2, { 1: true, 2: true }, [{ fecha: 10 }], [{ fecha: 20, decision: 'RECHAZADO' }]).estado, 'RECHAZADO');
assert.strictEqual(d(c2, { 1: true, 2: true }, [{ fecha: 10 }, { fecha: 40 }], [{ fecha: 20, decision: 'RECHAZADO' }]).estado, 'JUSTIFICADO', 'nueva justificación después del rechazo');

// Reparto por lote para SAP
const rep = L.repartirPorLote_(['L1', 'L2'], [{ lote: 'L1', cantidad: 5, tipoLote: 'SAP' }, { lote: 'L1', cantidad: 3, tipoLote: 'SAP' }, { lote: '', cantidad: 2, tipoLote: 'SIN_LOTE' }]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(rep)), [{ lote: 'L1', cantidad: 8, tipoLote: 'SAP' }, { lote: 'L2', cantidad: 0, tipoLote: 'SAP' }, { lote: '', cantidad: 2, tipoLote: 'SIN_LOTE' }]);
// Posible doble conteo
const prev = [{ numero: 'A-1', ronda: 1, lote: 'L1', fecha: 1000, legajo: '1', cantidad: 5 }];
assert(L.posibleDuplicado_(prev, { numero: 'B-1', ronda: 1, lote: 'L1', fecha: 1000 + 5 * 60000, legajo: '2', cantidad: 9 }, 15), 'otra persona, mismo lote');
assert(!L.posibleDuplicado_(prev, { numero: 'A-2', ronda: 1, lote: 'L1', fecha: 1000 + 60000, legajo: '1', cantidad: 9 }, 15), 'misma persona, otra cantidad');
assert(L.posibleDuplicado_(prev, { numero: 'A-2', ronda: 1, lote: 'L1', fecha: 1000 + 60000, legajo: '1', cantidad: 5 }, 15), 'misma persona, misma cantidad');
assert(!L.posibleDuplicado_(prev, { numero: 'B-1', ronda: 1, lote: 'L1', fecha: 1000 + 20 * 60000, legajo: '2', cantidad: 5 }, 15), 'pasados 15 minutos');
assert(!L.posibleDuplicado_(prev, { numero: 'B-1', ronda: 1, lote: 'L2', fecha: 1000, legajo: '2', cantidad: 5 }, 15), 'otro lote');
assert(!L.posibleDuplicado_(prev, { numero: 'B-1', ronda: 2, lote: 'L1', fecha: 1000, legajo: '2', cantidad: 5 }, 15), 'otra ronda');
// PIN
assert.strictEqual(L.problemaPin_('582913', '523', '1234'), '');
['1234', '0000', '4321', '6789', '523', '12', 'abcd', '1234567'].forEach(p => assert(L.problemaPin_(p, '523', '1234'), 'rechaza ' + p));
console.log('Casos unitarios OK');

if (process.argv[2]) {
  const datos = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const obj = L.clasificarABC_(L.agruparStock_(datos.stock), 0.8, 0.95);
  const cuenta = f => obj.filter(f).length;
  console.log('Objetivos', obj.length, 'A', cuenta(o => o.clase === 'A'), 'B', cuenta(o => o.clase === 'B'), 'C', cuenta(o => o.clase === 'C'),
    '· Calidad/Bloqueado', cuenta(o => o.estado !== 'Libre'));
  console.log('Formularios A+B (uno por lote):', obj.filter(o => o.clase !== 'C').reduce((s, o) => s + Math.max(1, o.lotes.length), 0));
}
