// Prueba la lectura de una MB52 exportada de SAP: node test/mb52.test.js <archivo.xls>
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ctx = { module: undefined, console };
vm.createContext(ctx);
['Logica.gs', 'Config.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script', f), 'utf8'), ctx));
const buf = fs.readFileSync(process.argv[2]);
assert(buf[0] === 0xff && buf[1] === 0xfe, 'UTF-16LE con BOM');
const filas = ctx.parsearMb52_(buf.toString('utf16le'));
console.log('Filas:', filas.length);
console.log('Primera:', JSON.stringify(filas[0]));
assert.strictEqual(filas[0][0], '11000045'); assert.strictEqual(filas[0][3], 'ALG2'); assert.strictEqual(filas[0][5], '2026S41');
assert.strictEqual(filas[0][6], 133); assert.strictEqual(filas[0][8], 2809758);
assert(filas.every(f => f.length === 19 && f[0] && f[3]), 'todas con material y almacén');
const conCero = filas.filter(f => /^0\d/.test(f[5]));
console.log('Lotes con cero adelante conservados:', conCero.length, conCero.slice(0, 3).map(f => f[5]).join(', '));
const almacenes = {}; filas.forEach(f => almacenes[f[3]] = (almacenes[f[3]] || 0) + 1);
console.log('Almacenes:', JSON.stringify(almacenes));
const cal = filas.filter(f => f[11] || f[15]);
console.log('Filas con Calidad o Bloqueado:', cal.length);
const valor = filas.reduce((s, f) => s + f[8] + f[12] + f[16], 0);
console.log('Valor total (libre + calidad + bloqueado): $', Math.round(valor).toLocaleString('es-AR'));
const enTraslado = filas.filter(f => f[9] || f[10]), enDev = filas.filter(f => f[17] || f[18]);
console.log('Filas con Trans./Trasl.:', enTraslado.length, '· con Devoluciones:', enDev.length,
  enTraslado.slice(0, 2).map(f => f[3] + ' ' + f[0] + ' ' + f[9]).join(', '), enDev.slice(0, 2).map(f => f[3] + ' ' + f[0] + ' ' + f[17]).join(', '));
