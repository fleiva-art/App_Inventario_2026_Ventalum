// Prueba de punta a punta del código Apps Script con un Sheets simulado en memoria.
// Uso: node test/flujo.test.js <datos2025.json>
const fs = require('fs'), assert = require('assert');
const datos = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

const { ctx, hojas, alertas, cache } = require('./mock').crearEntorno(datos);
const alm = ['ALG1', 'ALG2', 'PTE1', 'PTE2'];
const t0 = Date.now();

ctx.menuPrepararInventario();
console.log(alertas.pop());
assert(hojas['Registro de marbetes'] && hojas['Cierres'], 'crea pestañas nuevas');

// Login, bloqueo por intentos y jerarquía
for (let i = 0; i < 5; i++) assert.throws(() => ctx.apiLogin('524', '0000'), /incorrecto/);
assert.throws(() => ctx.apiLogin('524', '1234'), /Demasiados intentos/);
delete cache['int_524'];
// PIN: con el PIN inicial nada funciona hasta elegir uno nuevo
const pins = {};
const primero = ctx.apiLogin('9002', '1234');
assert(primero.debeCambiarPin, 'con el PIN inicial pide cambiarlo');
assert.throws(() => ctx.apiInicio(primero.token), /CAMBIAR_PIN/);
assert.throws(() => ctx.apiCambiarPin(primero.token, '1234'), /distinto del inicial/);
assert.throws(() => ctx.apiCambiarPin(primero.token, '4567'), /seguidos/);
assert.throws(() => ctx.apiCambiarPin(primero.token, '9002'), /legajo/);
assert.throws(() => ctx.apiCambiarPin(primero.token, '12'), /4 a 6/);
ctx.apiCambiarPin(primero.token, '582913'); pins['9002'] = '582913';
assert(ctx.apiInicio(primero.token).usuario, 'después de cambiarlo funciona');
assert.throws(() => ctx.apiLogin('9002', '1234'), /incorrecto/);
assert(!ctx.apiLogin('9002', '582913').debeCambiarPin);
const L = l => {
  const r = ctx.apiLogin(l, pins[l] || '1234');
  if (r.debeCambiarPin) { pins[l] = '58' + ('0000' + l).slice(-4).replace(/(\d)\1+$/, '7$1'); if (ctx.problemaPin_(pins[l], l, '1234')) pins[l] = '583917'; ctx.apiCambiarPin(r.token, pins[l]); }
  return r;
};
const op = L('523'), op2 = L('524'), lid = L('700'), jefe = L('9010'), ger = L('9002'), an = L('9001'), cal = L('800'), gprod = L('9003');
assert.strictEqual(JSON.stringify(op.usuario.almacenes), '["ALG2"]', 'operario hereda almacenes del líder');
assert.strictEqual(op.usuario.area, 'Logística', 'operario hereda área del líder');
assert.strictEqual(ctx.apiInicio(op.token).almacenes.map(a => a.codigo).join(), 'ALG2');
const almJefe = ctx.apiInicio(jefe.token).almacenes.map(a => a.codigo);
assert(almJefe.every(a => alm.concat('MANT').includes(a)) && almJefe.includes('MANT') && almJefe.includes('ALG1'), 'jefe: sus columnas de almacén y las de su otra fila: ' + almJefe);
assert.strictEqual(jefe.usuario.rol, 'JEFE');
const almCal = ctx.apiInicio(cal.token).almacenes.map(a => a.codigo);
assert(almCal.length > 3 && almCal.includes('PRD1'), 'calidad ve todos los almacenes con stock de calidad: ' + almCal);
assert.strictEqual(JSON.stringify(cal.usuario.propios), '["RET1","RET2","DEV1"]', 'SGEN es compartido con producción: ' + cal.usuario.propios);
const catCal = ctx.apiCatalogo(cal.token, 'PRD1');
assert(catCal.articulos.length && catCal.articulos.every(a => ['Calidad', 'Bloqueado', 'Devolución'].includes(a.e)), 'calidad en PRD1 solo ve calidad, bloqueado y devolución');
assert.strictEqual(catCal.estados.join(), 'Calidad,Bloqueado,Devolución');
const catRet = ctx.apiCatalogo(cal.token, 'RET1');
assert.strictEqual(catRet.estados.join(), 'Libre,Traslado,Calidad,Bloqueado,Devolución', 'en RET1 calidad ve todo');
assert(catRet.articulos.some(a => a.e === 'Libre') && catRet.articulos.some(a => a.e === 'Devolución'), 'RET1: libre y devoluciones');
assert(!ctx.apiCatalogo(cal.token, 'SGEN').articulos.some(a => a.e === 'Libre'), 'SGEN libre es de producción');
assert(ctx.apiInicio(gprod.token).almacenes.every(a => ['PRD1', 'PRD2', 'SGEN', 'VIDR'].includes(a.codigo)), 'gerente de producción ve sus almacenes');
assert(!ctx.resultadosVisibles_({ u: gprod.usuario, cat: ctx.catalogo_(), reg: ctx.cargarRegistros_(), cfg: ctx.leerConfig_(), exc: ctx.leerExcepciones_() }, 'PRD1').some(r => r.grupo.e === 'Calidad'), 'producción no ve el stock en calidad');
assert(ctx.apiInicio(ger.token).almacenes.length >= 20, 'gerente con "Todo" ve todos los almacenes');
const catOp = ctx.apiCatalogo(op.token, 'ALG2');
assert.strictEqual(catOp.estados.join(), 'Libre,Traslado', 'operario: libre y trans./trasl.');
const artTras = catOp.articulos.find(a => a.e === 'Traslado');
assert(artTras, 'hay artículos en trans./trasl.');
let rt = ctx.apiRegistrar(op2.token, [{ numero: '524-800', almacen: 'ALG2', material: artTras.m, lote: artTras.l[0] || '', estado: 'Traslado', cantidad: 5 }]);
assert(rt[0].ok && rt[0].clave === artTras.k, 'registra en trans./trasl.: ' + JSON.stringify(rt));
rt = ctx.apiRegistrar(op2.token, [{ numero: '524-801', almacen: 'ALG2', material: artTras.m, lote: artTras.l[0] || '', estado: 'Calidad', cantidad: 5 }]);
assert(!rt[0].ok, 'el operario no registra stock en calidad');
assert.throws(() => ctx.apiCatalogo(op.token, 'PRD1').articulos.length || (() => { throw new Error('vacío'); })(), /vacío|permiso/);
assert.throws(() => ctx.apiAvance(op.token), /permiso/);

// Catálogo sin cantidades de SAP y ordenado por valor total del artículo
const cat = ctx.apiCatalogo(op.token, 'ALG2');
assert(cat.articulos.length > 50);
assert(!JSON.stringify(cat.articulos[0]).match(/"q"|"p"|"v"/), 'sin cantidades ni precios');
assert(cat.articulos.every((a, i, arr) => !i || arr[i - 1].o <= a.o), 'orden por prioridad');
const idx = ctx.apiIndice(op.token);
assert(idx.materiales['17400017'] || Object.keys(idx.materiales).length > 1000);

// Artículo A con 2 lotes: varias posiciones
const art = cat.articulos.find(a => a.c === 'A' && a.l.length >= 2) || cat.articulos.find(a => a.c === 'A' && a.l.length === 1);
const modeloCat = ctx.catalogo_(); const g = modeloCat.grupos[art.k];
console.log('Artículo', art.k, 'SAP', g.q, 'lotes', art.l.join(','));
const reg = (tok, items) => ctx.apiRegistrar(tok, items);
let r = reg(op.token, [{ numero: '523-1', almacen: 'ALG2', material: '00000000' + art.m.replace(/^0+/, ''), lote: art.l[0], estado: 'Libre', cantidad: g.q * 0.4 }]);
assert(r[0].ok, JSON.stringify(r)); assert.strictEqual(r[0].estado, 'EN CONTEO', 'faltante espera más posiciones');
assert(!JSON.stringify(r).includes(String(g.q)), 'respuesta sin cantidad SAP');
r = reg(op.token, [{ numero: '523-1', almacen: 'ALG2', material: art.m, lote: art.l[0], cantidad: 999 }]);
assert(r[0].repetido, 'reintento no duplica');
r = reg(op.token, [{ numero: '523-2', almacen: 'ALG2', material: art.m, lote: 'LOTEXX', cantidad: 1 },
  { numero: '523-3', almacen: 'ALG2', material: '99999999', lote: '', cantidad: 1 }]);
assert(!r[0].ok && /no existe en SAP/.test(r[0].error)); assert(!r[1].ok && /listado de stock/.test(r[1].error));
r = ctx.apiCerrarArticulo(op.token, art.k);
assert.strictEqual(r.estado, 'RECONTAR', 'cerrar con faltante pide reconteo');
r = reg(op.token, [{ numero: '523-4', almacen: 'ALG2', material: art.m, lote: art.l[0], estado: 'Libre', cantidad: g.q }]);
assert(!r[0].ok && /líder, jefe o analista/.test(r[0].error), 'el operario no recuenta');
r = reg(op2.token, [{ numero: '524-9', almacen: 'ALG2', material: art.m, lote: art.l[0], estado: 'Libre', cantidad: g.q }]);
assert(!r[0].ok && /líder, jefe o analista/.test(r[0].error), 'otro operario tampoco recuenta');
// Mejora 3: el líder carga el reconteo de otra persona de su área, nunca de quien hizo el conteo anterior.
const contLid = ctx.apiContadores(lid.token);
assert(contLid.length && contLid.every(u => u.area === 'Logística'), 'el líder ve solo usuarios de su área: ' + JSON.stringify(contLid));
assert(!contLid.some(u => u.legajo === '800' || u.legajo === '9002'), 'sin Calidad ni gerentes');
assert(ctx.apiContadores(an.token).some(u => u.legajo === '800'), 'el analista ve todas las áreas');
assert.throws(() => ctx.apiContadores(op.token), /permiso/);
assert.strictEqual(ctx.apiCatalogo(lid.token, 'ALG2').articulos.find(a => a.k === art.k).st.pl.join(), '523', 'legajos de la ronda anterior');
r = reg(lid.token, [{ numero: '700-90', almacen: 'ALG2', material: art.m, lote: art.l[0], estado: 'Libre', cantidad: 1, conto: '523' }]);
assert(!r[0].ok && /hizo el conteo anterior/.test(r[0].error), 'no puede elegir a quien contó antes');
r = reg(lid.token, [{ numero: '700-91', almacen: 'ALG2', material: art.m, lote: art.l[0], estado: 'Libre', cantidad: 1, conto: '800' }]);
assert(!r[0].ok && /no es de tu área/.test(r[0].error), 'no puede elegir a alguien de otra área');
r = reg(op.token, [{ numero: '523-90', almacen: 'ALG2', material: art.m, lote: art.l[0], estado: 'Libre', cantidad: 1, conto: '524' }]);
assert(!r[0].ok && /líder, el jefe o el analista/.test(r[0].error), 'el operario no carga por otro');
const lotes = art.l.length >= 2 ? [art.l[0], art.l[1]] : [art.l[0], art.l[0]];
r = reg(lid.token, [{ numero: '700-1', almacen: 'ALG2', material: art.m, lote: lotes[0], estado: 'Libre', cantidad: g.q * 0.3, conto: '524' },
  { numero: '700-2', almacen: 'ALG2', material: art.m, lote: lotes[1], estado: 'Libre', cantidad: g.q * 0.3, conto: '524' }]);
assert(r[0].ok && r[1].ok, JSON.stringify(r));
assert.strictEqual(r[1].estado, 'EN RECONTEO');
const filaOtro = hojas['Registro de marbetes'].d.find(f => f[0] === '700-1');
assert.deepStrictEqual([filaOtro[11], filaOtro[12], filaOtro[18], filaOtro[19]], ['524', 'Operario B', '700', 'Líder ALG2'], 'contó y cargó');
assert.strictEqual(hojas['Registro de marbetes'].d[0][18], 'Cargó (legajo)', 'encabezado de las columnas nuevas');
assert.strictEqual(ctx.cargarRegistros_().marbetes['700-1'].cargo, '700');
ctx.apiCerrarArticulo(lid.token, art.k);
assert.strictEqual(ctx.resultadoDe_(ctx.catalogo_(), ctx.cargarRegistros_(), art.k, ctx.leerConfig_(), ctx.leerExcepciones_()).estado, 'JUSTIFICAR');
r = reg(op.token, [{ numero: '523-5', almacen: 'ALG2', material: art.m, lote: lotes[0], estado: 'Libre', cantidad: 1 }]);
assert(!r[0].ok && /revisión del líder/.test(r[0].error));

// Líder: urgente, justificar, anular
const urg = ctx.apiUrgente(lid.token);
const uj = urg.justificar.find(x => x.clave === art.k);
assert(uj && uj.cantidadSap === g.q && uj.marbetes.length === 3);
assert(urg.justificar.concat(urg.recontar, urg.enConteo).every(x => x.almacen === 'ALG2'), 'líder solo ve su almacén');
assert.throws(() => ctx.apiJustificar(op.token, { clave: art.k, motivo: 'M01', detalle: 'xxxxxx' }), /permiso/);
ctx.apiJustificar(lid.token, { clave: art.k, motivo: 'M02', detalle: 'Consumo sin notificar en la semana' });

// Sin lote y lote de otro almacén
const otro = idx.materiales[art.m][2].find(x => x[0] !== 'ALG2' && x[1] && !art.l.includes(x[1]));
const art2 = cat.articulos.find(a => a.c !== 'C' && a.l.length && a.k !== art.k);
r = reg(op.token, [{ numero: '523-6', almacen: 'ALG2', material: art2.m, lote: '', estado: 'Libre', cantidad: 1, observacion: 'sin etiqueta' }]);
assert(r[0].ok);
assert.strictEqual(hojas['Registro de marbetes'].d.find(f => f[0] === '523-6')[6], 'SIN_LOTE');
if (otro) { r = reg(op.token, [{ numero: '523-7', almacen: 'ALG2', material: art.m, lote: otro[1], estado: 'Libre', cantidad: 1 }]); assert(!r[0].ok, 'cerrado para operario'); }
ctx.apiAnular(lid.token, '523-6', 'Contado dos veces');
assert(hojas['Registro de marbetes'].d.find(f => f[0] === '523-6')[15]);

// Simulación 2025 y cierre de almacén
ctx.menuSimular2025();
console.log(alertas.pop());
const cer = ctx.apiCerrarAlmacen(lid.token, 'ALG2');
console.log('Cierre ALG2:', cer.cerrados, 'artículos');
assert.throws(() => ctx.apiCerrarAlmacen(op.token, 'ALG2'), /permiso/);

// Avance por rol
const avAn = ctx.apiAvance(an.token), avJefe = ctx.apiAvance(jefe.token), avLid = ctx.apiAvance(lid.token);
console.log('Avance analista', JSON.stringify(avAn.totales), JSON.stringify(avAn.estados));
assert(avAn.montos && avAn.pareto.length && avAn.pareto[0].pctAcumulado > 0);
assert(avJefe.montos && avJefe.almacenes.every(a => alm.concat('MANT').includes(a.almacen)));
assert(!avLid.montos && avLid.pareto.every(p => !('valor' in p)) && avLid.almacenes.every(a => a.almacen === 'ALG2'));
const det = ctx.apiDetalle(jefe.token, 'ALG2');
assert(det.find(x => x.clave === art.k && x.motivo === 'M02'));
assert.throws(() => ctx.apiDetalle(lid.token, 'ALG2'), /permiso/);

// Aprobación: solo el gerente
assert.throws(() => ctx.apiAprobar(ger.token, { claves: [art.k], decision: 'APROBADO' }), /no están habilitadas/);
hojas['Config'].d.find(f => f[0] === 'Aprobaciones habilitadas')[1] = 'SI';
assert.throws(() => ctx.apiAprobar(jefe.token, { claves: [art.k], decision: 'APROBADO' }), /Solo el gerente/);
assert.throws(() => ctx.apiAprobar(an.token, { claves: [art.k], decision: 'APROBADO' }), /Solo el gerente/, 'el analista ya no aprueba');
assert.throws(() => ctx.apiAprobar(jefe.token, { claves: [art.k], decision: 'PREAPROBADO' }), /Solo el gerente/, 'el jefe ya no pre-aprueba');
assert.throws(() => ctx.apiAprobar(ger.token, { claves: [art.k], decision: 'PREAPROBADO' }), /inválida/);
assert.throws(() => ctx.apiAprobaciones(an.token), /permiso/);
assert.throws(() => ctx.apiAprobaciones(jefe.token), /permiso/);
assert.strictEqual(ctx.apiAprobar(gprod.token, { claves: [art.k], decision: 'APROBADO' }).registradas, 0, 'gerente de otra área no aprueba');
assert.strictEqual(ctx.apiAprobar(ger.token, { claves: [art.k], decision: 'APROBADO' }).registradas, 1);

// Resultados completos coinciden con el cálculo incremental
const antes = JSON.stringify(hojas['Resultados'].d.find(f => f[0] === 'ALG2' && f[1] === art.m && f[4] === 'Libre').slice(0, 14));
ctx.recalcularTodo_();
const despues = JSON.stringify(hojas['Resultados'].d.find(f => f[0] === 'ALG2' && f[1] === art.m && f[4] === 'Libre').slice(0, 14));
assert.strictEqual(antes, despues, 'incremental = completo');
assert(despues.includes('APROBADO'));

// Ajuste SAP
ctx.menuGenerarAjuste();
console.log(alertas.pop());
// Aprobar todo lo justificado para tener más líneas
const aRecontar = ctx.apiUrgente(an.token).recontar.slice(0, 15);
// Un reconteo no se puede terminar vacío si la ronda anterior encontró stock: hay que cargar "No hay" (marbete en 0).
const conStock = aRecontar.filter(x => (ctx.cargarRegistros_().porClave[x.clave] || []).some(c => c.ronda === 1 && c.cantidad > 0));
assert(conStock.length > 0, 'hay reconteos con stock en la ronda 1');
assert.throws(() => ctx.apiCerrarArticulo(an.token, conStock[0].clave), /no tiene ningún marbete/, 'no se cierra un reconteo vacío');
let nNoHay = 0;
aRecontar.forEach(x => {
  const p = x.clave.split('|');
  const lote = (ctx.grupoDe_(ctx.catalogo_(), x.clave).l || [])[0] || '';
  const rr = ctx.apiRegistrar(an.token, [{ numero: '1098-9' + String(++nNoHay).padStart(3, '0'), almacen: p[0], material: p[1], lote: lote,
    estado: p[2], cantidad: 0, origen: 'NO_HAY', pedido: 'P', posicion: '1' }]);
  assert(rr[0].ok, 'No hay en el reconteo: ' + rr[0].error);
  ctx.apiCerrarArticulo(an.token, x.clave);
});
const pend = ctx.apiUrgente(an.token).justificar.map(x => x.clave);
assert(pend.length > 5, 'reconteos cerrados en 0 pasan a justificar');
pend.forEach(k => ctx.apiJustificar(an.token, { clave: k, motivo: 'M01', detalle: 'Error de conteo en prueba' }));
ctx.apiAprobar(ger.token, { claves: ctx.apiAprobaciones(ger.token).lista.filter(x => x.estado === 'JUSTIFICADO').map(x => x.clave), decision: 'APROBADO' });
ctx.menuGenerarAjuste();
console.log(alertas.pop().replace(/\n/g, ' | '));
const todas = hojas['Ajuste SAP'].d.slice(1).filter(f => f[0]);
const aj = todas.filter(f => f[5] === art.m);
console.log('Ajuste', art.m, aj.map(f => f[0] + ' ' + f[1] + ' ' + (f[6] || 'sin lote') + ':' + f[7]).join(' · '));
assert(aj.length >= 1);
const porGrupo = {};
todas.forEach(f => { (porGrupo[f[0]] = porGrupo[f[0]] || []).push(f); });
Object.keys(porGrupo).filter(g => g !== 'REVISAR').forEach(g => {
  const fs_ = porGrupo[g];
  assert(fs_.length <= 10, 'máximo 10 líneas por documento');
  assert(new Set(fs_.map(f => f[1] + f[3] + f[4])).size === 1, 'un grupo = un almacén, un estado y un tipo');
  assert(fs_.every(f => f[1] === 'CERO' ? f[7] === 0 : f[7] > 0), 'CERO solo con cantidad 0');
});
assert(todas.some(f => f[1] === 'CERO') && todas.some(f => f[1] === 'CANTIDAD'));

// Detalle del artículo desde el Pareto y Pareto de causas
const av = ctx.apiAvance(ger.token);
const det1 = ctx.apiArticulo(ger.token, av.pareto[0].clave);
assert(det1.material === av.pareto[0].material && det1.marbetes.length && det1.lotes.length);
const dj = ctx.apiArticulo(ger.token, art.k);
assert(dj.justificacion && /M02/.test(dj.justificacion.motivo) && dj.decisiones.length === 1);
assert.throws(() => ctx.apiArticulo(lid.token, art.k), /permiso/);
assert(av.motivos.length >= 2 && av.motivos.every((m, i, l) => !i || l[i - 1].valor >= m.valor), 'causas ordenadas por monto');
assert(Math.abs(av.motivos[av.motivos.length - 1].pctAcumulado - 1) < 1e-9 && av.motivos[0].lista.length);
console.log('Causas:', av.motivos.map(m => m.motivo + ' ' + m.articulos + ' art. ' + Math.round(m.pctAcumulado * 100) + '%').join(' · '));

// Impresión: deshabilitada por defecto (Config "Impresión habilitada")
assert.throws(() => ctx.apiFormularios(lid.token, 'ALG2', ['A'], 2), /permiso/);
assert(!ctx.apiInicio(lid.token).usuario.permisos.includes('imprimir'), 'sin pestaña Imprimir');
hojas['Config'].d.push(['Impresión habilitada', 'SI']);
assert(ctx.apiInicio(lid.token).usuario.permisos.includes('imprimir'));
const form = ctx.apiFormularios(lid.token, 'ALG2', ['A'], 2);
assert(form.length && form[0].material && form.filter(f => f.material === form[0].material && f.lote === form[0].lote).length === 2);
const mbs = ctx.apiMarbetes(lid.token, 'ALG2', true);
assert(mbs.find(m => m.numero === '700-1' && m.cantidad > 0));
ctx.apiMarcarImpresos(lid.token, ['700-1']);
assert(!ctx.apiMarbetes(lid.token, 'ALG2', true).find(m => m.numero === '700-1'));

// Asignación de materiales a líderes
const asignado = ctx.apiCatalogo(op.token, 'ALG2').articulos.find(a => a.e === 'Libre' && a.c === 'A' && a.k !== art.k);
ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Asignación de materiales').d =
  [['Almacén', 'Material', 'Descripción', 'Clase', 'Valor', 'Líder (legajo)'], ['ALG2', asignado.m, '', 'A', 0, '701']];
ctx.invalidarCatalogo_();
const opC = L('525'), lid2 = L('701');
assert.strictEqual(opC.usuario.lider, '701');
const verA = ctx.apiCatalogo(L('523').token, 'ALG2').articulos.map(a => a.k), verC = ctx.apiCatalogo(opC.token, 'ALG2').articulos.map(a => a.k);
assert(!verA.includes(asignado.k), 'el equipo del líder 700 no ve el artículo asignado al 701');
assert(verC.includes(asignado.k), 'el equipo del líder 701 lo ve');
assert.strictEqual(verC.length, verA.length + 1, 'los artículos sin asignar los ven todos y el asignado solo su equipo');
assert(!ctx.apiCatalogo(lid.token, 'ALG2').articulos.some(a => a.k === asignado.k), 'el líder 700 tampoco lo ve');
assert(ctx.apiCatalogo(an.token, 'ALG2').articulos.some(a => a.k === asignado.k), 'el analista ve todo');
let rr = ctx.apiRegistrar(L('523').token, [{ numero: '523-990', almacen: 'ALG2', material: asignado.m, lote: asignado.l[0] || '', estado: 'Libre', cantidad: 1 }]);
assert(!rr[0].ok && /No tenés asignado/.test(rr[0].error), 'no puede cargar un artículo de otro líder');
// Estado para el celular: lotes ya cargados en la ronda
rr = ctx.apiRegistrar(opC.token, [{ numero: '525-1', almacen: 'ALG2', material: asignado.m, lote: asignado.l[0] || '', estado: 'Libre', cantidad: 1 }]);
assert(rr[0].ok && rr[0].st.n >= 1 && rr[0].st.lc.includes(asignado.l[0] || ''), 'el celular recibe los lotes ya cargados en la ronda');
console.log('Asignación por líder OK:', asignado.m, '→ líder 701');

// Posible doble conteo: mismo lote, otra persona, pocos minutos
const dupArt = ctx.apiCatalogo(L('523').token, 'ALG2').articulos.find(a => a.st.s === 'OK' && a.l.length >= 1 && a.k !== art.k && !a.st.yo);
let d1 = ctx.apiRegistrar(L('523').token, [{ numero: '523-9501', almacen: 'ALG2', material: dupArt.m, lote: dupArt.l[0], estado: 'Libre', cantidad: 0 }]);
assert(d1[0].ok && !d1[0].repetido, 'el primero se guarda');
let d2 = ctx.apiRegistrar(L('524').token, [{ numero: '524-9501', almacen: 'ALG2', material: dupArt.m, lote: dupArt.l[0], estado: 'Libre', cantidad: 0 }]);
assert(d2[0].ok && /Posible doble conteo con 523-9501/.test(d2[0].alerta) && d2[0].aviso, 'el segundo se marca como posible doble conteo');
const urgD = ctx.apiUrgente(lid.token).duplicados;
assert(urgD.some(x => x.numero === '524-9501'), 'el líder lo ve en Urgente');
ctx.apiRevisarAlerta(lid.token, '524-9501');
assert(!ctx.apiUrgente(lid.token).duplicados.some(x => x.numero === '524-9501'), 'revisado sale de la lista');
// Reintento del mismo número no duplica
const filasAntes = hojas['Registro de marbetes'].getLastRow();
assert(ctx.apiRegistrar(L('523').token, [{ numero: '523-9501', almacen: 'ALG2', material: dupArt.m, lote: dupArt.l[0], estado: 'Libre', cantidad: 3 }])[0].repetido);
assert.strictEqual(hojas['Registro de marbetes'].getLastRow(), filasAntes);
// Legajo repetido en Usuarios: se unen las filas (almacenes de todas, PIN y rol de la primera que los tenga)
hojas['Usuarios'].d.push(['523', 'Otro', 'OPERARIO', '', 'PTE1', '', '', '', '', 'SI', '']);
assert.strictEqual(JSON.stringify(ctx.apiLogin('523', pins['523']).usuario.almacenes), '["PTE1"]', 'filas del mismo legajo se unen');
hojas['Usuarios'].d.pop();
hojas['Usuarios'].d.pop();
console.log('PIN, doble conteo y reintentos OK');

// Etapa 2: quién cuenta. El gerente no cuenta; el jefe cuenta y recuenta.
const pAlg = ctx.apiCatalogo(jefe.token, 'ALG1').articulos.filter(a => a.st.s === 'PENDIENTE' && a.e === 'Libre' && a.l.length);
assert.throws(() => ctx.apiCatalogo(ger.token, 'ALG1'), /permiso/, 'el gerente no cuenta');
let rj = ctx.apiRegistrar(jefe.token, [{ numero: '9010-1', almacen: 'ALG1', material: pAlg[0].m, lote: pAlg[0].l[0], estado: 'Libre', cantidad: 0 }]);
assert(rj[0].ok, 'el jefe cuenta: ' + JSON.stringify(rj));

// Etapa 2: cierre automático de artículos sin respuesta
const gA = ctx.catalogo_().grupos;
const a1 = pAlg[1], a2 = pAlg[2];
let ra = ctx.apiRegistrar(jefe.token, [{ numero: '9010-7001', almacen: 'ALG1', material: a1.m, lote: a1.l[0], estado: 'Libre', cantidad: gA[a1.k].q * 0.2 }]);
assert.strictEqual(ra[0].estado, 'EN CONTEO');
let ca = ctx.apiCerrarArticulo(jefe.token, a1.k, 'AUTO');
assert(!ca.omitido && ca.estado === 'RECONTAR', 'al volver a entrar se cierra solo: ' + JSON.stringify(ca));
assert.strictEqual(hojas['Cierres'].d[hojas['Cierres'].getLastRow() - 1][7], 'AUTO');
assert(ctx.apiCerrarArticulo(jefe.token, a1.k, 'AUTO').omitido, 'si ya estaba cerrado no hace nada');
ctx.apiRegistrar(jefe.token, [{ numero: '9010-7002', almacen: 'ALG1', material: a2.m, lote: a2.l[0], estado: 'Libre', cantidad: gA[a2.k].q * 0.1 }]);
ctx.apiRegistrar(an.token, [{ numero: '9001-7002', almacen: 'ALG1', material: a2.m, lote: a2.l[0], estado: 'Libre', cantidad: gA[a2.k].q * 0.1 }]);
ca = ctx.apiCerrarArticulo(jefe.token, a2.k, 'AUTO');
assert(ca.omitido && /Otra persona/.test(ca.mensaje), 'no corta a otra persona que está contando');
assert.strictEqual(ctx.cerrarSinRespuesta_(true).lista.filter(r => r.clave === a2.k).length, 0, 'todavía no pasaron los minutos');
hojas['Registro de marbetes'].d.forEach(f => { if (f[0] === '9010-7002' || f[0] === '9001-7002') f[1] = new Date(Date.now() - 11 * 60000); });
const prevAuto = ctx.cerrarSinRespuesta_(true);
assert(prevAuto.lista.some(r => r.clave === a2.k), 'pasados los minutos queda para cerrar');
const nAuto = ctx.cerrarSinRespuesta_().cerrados;
assert(nAuto >= 1);
assert.strictEqual(ctx.resultadoDe_(ctx.catalogo_(), ctx.cargarRegistros_(), a2.k, ctx.leerConfig_(), ctx.leerExcepciones_()).estado, 'RECONTAR');
assert.strictEqual(ctx.cerrarSinRespuesta_(true).lista.filter(r => r.clave === a2.k).length, 0, 'no se cierra dos veces');
hojas['Config'].d.push(['Minutos para cierre automático', 0]);
assert(ctx.cerrarSinRespuesta_().desactivado, 'con 0 minutos no cierra');
hojas['Config'].d.pop();
console.log('Cierre automático OK:', nAuto, 'artículos');

// Etapa 2: Vidrios pide pedido y posición
const vidr = ctx.apiCatalogo(an.token, 'VIDR').articulos.find(a => a.st.s === 'PENDIENTE' && a.e === 'Libre');
let rv = ctx.apiRegistrar(an.token, [{ numero: '9001-501', almacen: 'VIDR', material: vidr.m, lote: vidr.l[0] || '', estado: 'Libre', cantidad: 84.5 }]);
assert(!rv[0].ok && /pedido y la posición/.test(rv[0].error), 'VIDR sin pedido no se guarda');
rv = ctx.apiRegistrar(an.token, [{ numero: '9001-502', almacen: 'VIDR', material: vidr.m, lote: vidr.l[0] || '', estado: 'Libre', cantidad: '84.5', pedido: '4500012345', posicion: '10' }]);
assert(rv[0].ok, JSON.stringify(rv));
const fv = hojas['Registro de marbetes'].d.find(f => f[0] === '9001-502');
assert.deepStrictEqual([fv[9], fv[20], fv[21]], [84.5, '4500012345', '10'], 'cantidad con decimales, pedido y posición');
assert.strictEqual(ctx.apiInicio(an.token).almacenesConPedido.join(), 'VIDR');
rv = ctx.apiRegistrar(an.token, [{ numero: '9001-503', almacen: 'ALG1', material: pAlg[3].m, lote: pAlg[3].l[0], estado: 'Libre', cantidad: 3.5 }]);
assert(rv[0].ok, 'en otros almacenes no se pide pedido');
console.log('Vidrios OK');

// Etapa 2: prueba de lectura de la MB52
const lect = ctx.pruebaLectura_(ctx.leerStockSap_());
console.log('Prueba de lectura:', JSON.stringify(lect));
const mal = ctx.pruebaLectura_([{ libre: 24, lote: '7062023' }, { libre: 140, lote: '07062023' }]);
assert(!mal.ok && mal.mil === 0 && mal.lotes7 === 1, 'detecta miles leídos como coma y lotes sin el 0');
const bien = ctx.pruebaLectura_([{ libre: 24000, lote: '07062023' }, { libre: 140000, lote: 'A1' }, { libre: 3.5, lote: '' }]);
assert(bien.ok && bien.mil === 2 && bien.veinteMil === 2 && bien.cientoCuarentaMil === 1 && bien.conDecimales === 1);

// Etapa 2: lo aprobado pasa a "Para SAP" con el formato de zmm_inventario_proc
const psap = ctx.apiParaSap(an.token);
assert(psap.lineas.length > 0, 'hay líneas para SAP después de aprobar');
assert.throws(() => ctx.apiParaSap(ger.token), /permiso/, 'el gerente no ve Para SAP');
const lArt = psap.lineas.filter(l => l.material === art.m && l.almacen === 'ALG2');
assert(lArt.length >= 1 && lArt.every(l => l.opcion === 3 && l.fecha === '06.12.2026' && l.texto === 'INVENTARIO DIC 2026'), JSON.stringify(lArt));
assert(psap.lineas.every(l => (l.cero === 'X') === (l.cantidad === '' || l.cantidad === 0)), 'Cero = X solo con cantidad vacía');
assert(psap.lineas.filter(l => l.estado === 'PENDIENTE').every(l => String(l.tipoStock) === '1'), 'Libre = 1');
const pendSap = psap.lineas.filter(l => l.estado === 'PENDIENTE');
assert.throws(() => ctx.apiMarcarAjustado(an.token, [pendSap[0].id], 'abc'), /número de documento/);
const idsArt = pendSap.filter(l => l.material === pendSap[0].material && l.almacen === pendSap[0].almacen).map(l => l.id);
assert.strictEqual(ctx.apiMarcarAjustado(an.token, idsArt, '4901479999').marcadas, idsArt.length);
assert.strictEqual(ctx.apiParaSap(an.token).lineas.find(l => l.id === pendSap[0].id).doc, '4901479999');
// Ajustado en SAP: la diferencia queda congelada aunque cambie el stock SAP, y no se puede volver a decidir.
const lAj = pendSap.filter(l => idsArt.includes(l.id));
const kAj = ctx.claveResultado_(lAj[0].almacen, lAj[0].material, lAj[0].estadoStock || 'Libre');
const catNuevo = JSON.parse(JSON.stringify(ctx.catalogo_()));
catNuevo.grupos[kAj].q += 777;
const rAj = ctx.resultadoDe_(catNuevo, ctx.cargarRegistros_(), kAj, ctx.leerConfig_(), ctx.leerExcepciones_());
const difAj = Math.round(lAj.reduce((t, l) => t + l.difCantidad, 0) * 1e6) / 1e6;
assert(rAj.ajustado && rAj.estado === 'APROBADO' && rAj.evaluacion.diferencia === difAj, JSON.stringify(rAj.evaluacion) + ' ' + difAj);
assert.strictEqual(ctx.sapDe_(rAj), Math.round((rAj.cantidadFisica - difAj) * 1e6) / 1e6);
assert.strictEqual(ctx.apiAprobar(ger.token, { claves: [kAj], decision: 'APROBADO' }).registradas, 0, 'un ajustado no se vuelve a aprobar');
console.log('Para SAP OK:', psap.lineas.length, 'líneas,', pendSap.length, 'pendientes');

// Etapa 2: tabla de estado y avance en pesos
const est = ctx.apiEstado(ger.token);
assert(est.filas.length && est.filas.every(f => f.s !== 'PENDIENTE'));
const fArt = est.filas.find(f => f.k === art.k);
assert(fArt && fArt.c1 !== null && fArt.c2 !== null && fArt.n2.includes('Operario B'), JSON.stringify(fArt));
assert.throws(() => ctx.apiEstado(lid.token), /permiso/);
assert(ctx.apiEstado(jefe.token).filas.length);
const avG = ctx.apiAvance(ger.token);
assert(avG.grupos && avG.grupos.AJUSTADO.n >= 1 && avG.items.length && avG.almacenes[0].grupos, 'avance con grupos en pesos');
assert.strictEqual(ctx.apiAvance(lid.token).grupos, null, 'el líder no ve montos');
const apr = ctx.apiAprobaciones(ger.token);
assert(apr.resumen.length && apr.resumen.some(r => r.aprobado !== 0), 'resumen por almacén');

// Etapa 2: rechazo → analista (urgente primero) → reconteo → informe → gerente
let paraRech = apr.lista.find(x => x.estado === 'JUSTIFICADO');
if (!paraRech) {
  const gJ = ctx.catalogo_().grupos;
  const pj = pAlg.filter(a => a.st.s === 'PENDIENTE' && !['9010-1'].includes(a.k)).sort((x, y) => (gJ[y.k].v || 0) - (gJ[x.k].v || 0))[0];
  assert(ctx.apiRegistrar(jefe.token, [{ numero: '9010-8501', almacen: 'ALG1', material: pj.m, lote: pj.l[0], estado: 'Libre', cantidad: 0 }])[0].ok);
  ctx.apiCerrarArticulo(jefe.token, pj.k);
  assert(ctx.apiRegistrar(an.token, [{ numero: '9001-8501', almacen: 'ALG1', material: pj.m, lote: pj.l[0], estado: 'Libre', cantidad: 0 }])[0].ok);
  ctx.apiCerrarArticulo(an.token, pj.k);
  const aJust = ctx.apiUrgente(an.token).justificar.find(x => x.clave === pj.k);
  assert(aJust, 'hay algo para justificar');
  ctx.apiJustificar(an.token, { clave: aJust.clave, motivo: 'M01', detalle: 'Faltante en planta' });
  paraRech = ctx.apiAprobaciones(ger.token).lista.find(x => x.clave === aJust.clave);
}
assert(paraRech, 'hay un justificado para rechazar');
assert.throws(() => ctx.apiAprobar(ger.token, { claves: [paraRech.clave], decision: 'RECHAZADO' }), /comentario/);
ctx.apiAprobar(ger.token, { claves: [paraRech.clave], decision: 'RECHAZADO', comentario: 'Monto alto, revisar' });
const urgAn = ctx.apiUrgente(an.token);
assert(urgAn.rechazados.some(x => x.clave === paraRech.clave && /Monto alto/.test(x.rechazo) && x.conteos.length), 'el analista lo ve en rechazados');
assert(!ctx.apiUrgente(lid.token).justificar.some(x => x.clave === paraRech.clave), 'el líder no lo ve');
assert.throws(() => ctx.apiReabrir(lid.token, paraRech.clave), /permiso/);
const rondaAntes = ctx.resultadoDe_(ctx.catalogo_(), ctx.cargarRegistros_(), paraRech.clave, ctx.leerConfig_(), ctx.leerExcepciones_()).ronda;
const reab = ctx.apiReabrir(an.token, paraRech.clave, 'Contar de nuevo');
assert.strictEqual(reab.estado, 'RECONTAR'); assert.strictEqual(reab.ronda, rondaAntes + 1);
assert(ctx.apiUrgente(an.token).recontar[0].clave === paraRech.clave, 'el reabierto aparece primero en recontar');
assert.throws(() => ctx.apiReabrir(an.token, paraRech.clave), /rechazados/);
const pr = paraRech.clave.split('|');
const gPR = ctx.catalogo_().grupos[paraRech.clave];
let rr3 = ctx.apiRegistrar(jefe.token, [{ numero: '9010-8001', almacen: pr[0], material: pr[1], lote: (gPR.l || [''])[0] || '', estado: pr[2], cantidad: 0 }]);
assert(rr3[0].ok, JSON.stringify(rr3));
ctx.apiCerrarArticulo(jefe.token, paraRech.clave);
let rPR = ctx.resultadoDe_(ctx.catalogo_(), ctx.cargarRegistros_(), paraRech.clave, ctx.leerConfig_(), ctx.leerExcepciones_());
assert.strictEqual(rPR.ronda, rondaAntes + 1);
assert(['JUSTIFICAR', 'OK'].includes(rPR.estado), 'la justificación vieja ya no vale: ' + rPR.estado);
if (rPR.estado === 'JUSTIFICAR') {
  ctx.apiJustificar(an.token, { clave: paraRech.clave, motivo: 'M01', detalle: 'No está en ningún almacén', informe: { movimientos: '-40' } });
  const apr2 = ctx.apiAprobaciones(ger.token).lista.find(x => x.clave === paraRech.clave);
  assert(apr2.estado === 'JUSTIFICADO' && apr2.informe && /INFORME DEL ANALISTA/.test(apr2.detalle) && /3º conteo|2º conteo/.test(apr2.detalle) && /-40/.test(apr2.detalle), apr2.detalle);
  assert.strictEqual(ctx.apiAprobaciones(ger.token).lista[0].clave, paraRech.clave, 'el informe aparece primero para el gerente');
}
const antesR = JSON.stringify(hojas['Resultados'].d.find(f => f[0] === pr[0] && f[1] === pr[1] && f[4] === pr[2]).slice(0, 14));
ctx.recalcularTodo_();
assert.strictEqual(JSON.stringify(hojas['Resultados'].d.find(f => f[0] === pr[0] && f[1] === pr[1] && f[4] === pr[2]).slice(0, 14)), antesR, 'reapertura: incremental = completo');
console.log('Rechazo, reconteo e informe OK');

// Etapa 2: carga de lo aprobado antes de Para SAP
const cuenta0 = ctx.paraSapAprobados_(true);
assert.strictEqual(cuenta0.aprobados, 0, 'todo lo aprobado ya tiene líneas');

// doPost
const resp = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ fn: 'inicio', args: [op.token] }) } }));
assert(resp.ok && resp.data.usuario.legajo === '523');
assert.strictEqual(JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ fn: 'recalcularTodo_', args: [] }) } })).ok, false, 'solo funciones públicas');
console.log('Flujo completo OK en', Date.now() - t0, 'ms');
