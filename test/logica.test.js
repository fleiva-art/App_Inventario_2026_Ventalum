// Prueba la lógica con los datos del inventario 2025: node test/logica.test.js <datos2025.json>
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const ctx = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../apps-script/Logica.gs'), 'utf8'), ctx);
const L = ctx.module.exports;

const cfg = { tolerancias: { A: 0.01, B: 0.03, C: 0.05 }, toleranciaMedida: 0.02, montoMinimo: 50000, montoSiempre: 1000000, conteosAntesDeJustificar: 2 };

// Casos unitarios
const ev = (sap, fis, precio, clase = 'A', umb = 'UN', exc) => L.evaluarDiferencia_({ cantidadSap: sap, cantidadFisica: fis, precio, clase, umb }, cfg, exc);
assert.strictEqual(ev(100, 100, 10).dentro, true);
assert.strictEqual(ev(100, 98, 100000).dentro, false, 'A 2% y $200k afuera');
assert.strictEqual(ev(100, 98, 100).dentro, true, 'debajo del mínimo');
assert.strictEqual(ev(1000, 999, 2000000).dentro, false, 'supera monto máximo aunque 0,1%');
assert.strictEqual(ev(100, 96, 100000, 'C').dentro, true, 'C 4% dentro');
assert.strictEqual(ev(100, 94, 100000, 'C').dentro, false, 'C 6% afuera');
assert.strictEqual(ev(100, 97, 100000, 'A', 'KG').dentro, true, 'A KG 3% dentro (1%+2%)');
assert.strictEqual(ev(0, 5, 0).dentro, false, 'sin SAP sin precio');
assert.strictEqual(ev(0, 5, 100).dentro, true, 'sin SAP pero monto chico');
assert.strictEqual(ev(100, 90, 10000, 'A', 'UN', { tolerancia: 0.15 }).dentro, true, 'excepción');
assert.deepStrictEqual(JSON.parse(JSON.stringify(L.interpretarQR_('585A7071,150,261127M,20261127'))), { tipo: 'ETIQUETA', material: '585A7071', cantidad: 150, lote: '261127M', fecha: '20261127' });
assert.strictEqual(L.interpretarQR_('MB|100123').numero, '100123');
assert.strictEqual(L.num_('0,006'), 0.006);
assert.strictEqual(L.num_('1.5'), 1.5);

// Flujo: grupo con 2 marbetes
const g = { cantidad: 100, precio: 100000, clase: 'A', umb: 'UN' };
const mb = [{ numero: '1' }, { numero: '2' }];
let r = L.derivarResultado_(g, mb, [{ marbete: '1', ronda: 1, cantidad: 50, orden: 1 }], null, null, cfg);
assert.strictEqual(r.estado, 'EN CONTEO');
r = L.derivarResultado_(g, mb, [{ marbete: '1', ronda: 1, cantidad: 50, orden: 1 }, { marbete: '2', ronda: 1, cantidad: 40, orden: 2 }], null, null, cfg);
assert.strictEqual(r.estado, 'RECONTAR');
const c2 = [{ marbete: '1', ronda: 1, cantidad: 50, orden: 1 }, { marbete: '2', ronda: 1, cantidad: 40, orden: 2 }, { marbete: '2', ronda: 2, cantidad: 41, orden: 3 }];
r = L.derivarResultado_(g, mb, c2, null, null, cfg);
assert.strictEqual(r.estado, 'RECONTAR', 'falta recontar marbete 1');
c2.push({ marbete: '1', ronda: 2, cantidad: 50, orden: 4 });
r = L.derivarResultado_(g, mb, c2, null, null, cfg);
assert.strictEqual(r.estado, 'JUSTIFICAR'); assert.strictEqual(r.cantidadFisica, 91);
assert.strictEqual(L.derivarResultado_(g, mb, c2, { motivo: 'M02' }, null, cfg).estado, 'JUSTIFICADO');
assert.strictEqual(L.derivarResultado_(g, mb, c2, { motivo: 'M02' }, { decision: 'APROBADO' }, cfg).estado, 'APROBADO');
console.log('Casos unitarios OK');

// Simulación con datos 2025
const file = process.argv[2];
if (file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const obj = L.clasificarABC_(L.agruparStock_(d.stock), 0.8, 0.95);
  const cnt = (f) => obj.filter(f).length;
  console.log('Objetivos', obj.length, 'A', cnt(o => o.clase === 'A'), 'B', cnt(o => o.clase === 'B'), 'C', cnt(o => o.clase === 'C'));
  const lotesAB = obj.filter(o => o.clase !== 'C').reduce((s, o) => s + o.lotes.length, 0);
  console.log('Marbetes pre-impresos (A+B, un marbete por lote):', lotesAB);
  const almacenes = [...new Set(obj.map(o => o.almacen))];
  console.log('Almacenes', almacenes.length, 'en blanco (20 c/u):', almacenes.length * 20);
  const idx = Object.fromEntries(obj.map(o => [o.clave, o]));
  const grupos = {};
  d.sim.forEach((s, i) => {
    const k = L.claveResultado_(s.almacen, s.material, s.estado);
    (grupos[k] = grupos[k] || []).push({ marbete: s.marbete, ronda: 1, cantidad: s.cantidad, orden: i });
  });
  const tally = {};
  let sinSap = 0;
  Object.entries(grupos).forEach(([k, cs]) => {
    let o = idx[k];
    if (!o) { sinSap++; o = { cantidad: 0, precio: 0, clase: 'C', umb: 'UN' }; }
    const marb = cs.map(c => ({ numero: c.marbete }));
    const r = L.derivarResultado_(o, marb, cs, null, null, cfg);
    tally[r.estado] = (tally[r.estado] || 0) + 1;
  });
  console.log('Simulación ronda 1 sobre', Object.keys(grupos).length, 'códigos 2025:', tally, 'sin stock SAP:', sinSap);
}
