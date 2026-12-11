/**
 * Catálogo (objetivos y lotes de SAP, en caché) y registros (marbetes, cierres, justificaciones, aprobaciones).
 * El estado de cada artículo se deriva siempre de los registros, así se puede recalcular en cualquier momento.
 */

/** Objetivos, lotes válidos y materiales. Se guarda en caché porque no cambia durante el conteo. */
function catalogo_() {
  var clave = 'cat' + versionCatalogo_();
  var cat = cacheLeer_(clave);
  if (cat) return cat;
  cat = construirCatalogo_();
  try { cacheGuardar_(clave, cat); } catch (e) {}
  return cat;
}

function construirCatalogo_() {
  var almacenes = leerAlmacenes_();
  var areaPorAlmacen = {}, descAlmacen = {};
  var incluidos = [];
  almacenes.forEach(function (a) { areaPorAlmacen[a.codigo] = a.area; descAlmacen[a.codigo] = a.descripcion; if (a.incluir) incluidos.push(a.codigo); });
  // Asignación de materiales a líderes: almacén|material -> legajos de líder.
  var asig = {};
  if (ss_().getSheetByName(HOJAS.ASIGNACION)) {
    datos_(HOJAS.ASIGNACION, 6).forEach(function (f) {
      var leg = String(f[5] || '').trim();
      if (!f[0] || !f[1] || !leg) return;
      var k = texto_(f[0]) + '|' + material_(f[1]);
      leg.split(/[,;\s]+/).forEach(function (x) { if (x) (asig[k] = asig[k] || []).push(x); });
    });
  }
  var grupos = {};
  datos_(HOJAS.OBJETIVOS, 15).forEach(function (f) {
    if (!f[C_OBJ.almacen]) return;
    var g = {
      a: texto_(f[C_OBJ.almacen]), m: material_(f[C_OBJ.material]), d: String(f[C_OBJ.descripcion] || ''), u: String(f[C_OBJ.umb] || ''),
      e: f[C_OBJ.estado] || 'Libre', q: num_(f[C_OBJ.cantidad]), v: num_(f[C_OBJ.valor]), p: num_(f[C_OBJ.precio]),
      c: f[C_OBJ.clase] || 'C', o: num_(f[C_OBJ.prioridad]) || 99999,
      l: String(f[C_OBJ.lotes] || '').split(' ').filter(function (x) { return x; })
    };
    g.ar = areaDeGrupo_(g.a, g.e, areaPorAlmacen);
    if (asig[g.a + '|' + g.m]) g.as = asig[g.a + '|' + g.m];
    grupos[claveResultado_(g.a, g.m, g.e)] = g;
  });
  // Índice de materiales del listado de stock: descripción, UMB, precio y lotes por almacén.
  var materiales = {};
  leerStockSap_().forEach(function (f) {
    var m = f.material;
    var x = materiales[m] = materiales[m] || { d: f.descripcion, u: f.umb, p: 0, l: [] };
    var cant = 0, valor = 0;
    ESTADOS_MB52.forEach(function (e) { cant += f[e[1]] || 0; valor += f[e[2]] || 0; });
    if (!x.p && cant) x.p = valor / cant;
    if (!x.l.some(function (y) { return y[0] === f.almacen && y[1] === f.lote; })) x.l.push([f.almacen, f.lote]);
  });
  return { grupos: grupos, materiales: materiales, asig: asig, areaPorAlmacen: areaPorAlmacen, descAlmacen: descAlmacen, incluidos: incluidos, version: versionCatalogo_() };
}

/** Grupo de un artículo; si no está en SAP para ese almacén, se arma con datos del material. */
function grupoDe_(cat, clave) {
  var g = cat.grupos[clave];
  if (g) return g;
  var k = partirClave_(clave);
  var mat = cat.materiales[k.material] || {};
  return { a: k.almacen, m: k.material, d: mat.d || '', u: mat.u || '', e: k.estado, q: 0, v: 0, p: mat.p || 0, c: 'C', o: 99999,
    l: [], ar: areaDeGrupo_(k.almacen, k.estado, cat.areaPorAlmacen), fueraSap: true,
    as: (cat.asig || {})[k.almacen + '|' + k.material] };
}

function lotesDeMaterial_(cat, material) {
  var mat = cat.materiales[material];
  return mat ? mat.l.map(function (x) { return x[1]; }) : [];
}

/** Lee los registros que cambian durante el conteo. */
function cargarRegistros_() {
  var r = { marbetes: {}, porClave: {}, cierres: {}, justificaciones: {}, decisiones: {}, reaperturas: {}, maxPorLegajo: {} };
  datos_(HOJAS.REGISTRO).forEach(function (f, i) {
    if (!f[C_REG.numero]) return;
    var c = {
      fila: i + 2, numero: String(f[C_REG.numero]), fecha: f[C_REG.fecha] instanceof Date ? f[C_REG.fecha].getTime() : 0,
      almacen: texto_(f[C_REG.almacen]), material: material_(f[C_REG.material]), descripcion: f[C_REG.descripcion],
      lote: texto_(f[C_REG.lote]), tipoLote: f[C_REG.tipoLote], estado: f[C_REG.estado] || 'Libre', ronda: num_(f[C_REG.ronda]) || 1,
      cantidad: num_(f[C_REG.cantidad]), umb: f[C_REG.umb], legajo: String(f[C_REG.legajo]), nombre: f[C_REG.nombre],
      anulado: f[C_REG.anulado], impreso: f[C_REG.impreso], alerta: f[C_REG.alerta] || '', obs: f[C_REG.obs],
      cargo: String(f[C_REG.cargoLegajo] === undefined ? '' : f[C_REG.cargoLegajo]).trim(),
      pedido: String(f[C_REG.pedido] === undefined ? '' : f[C_REG.pedido]).trim(),
      posicion: String(f[C_REG.posicion] === undefined ? '' : f[C_REG.posicion]).trim()
    };
    r.marbetes[c.numero] = c;
    var m = c.numero.match(/^(\w+)-(\d+)$/);
    if (m) r.maxPorLegajo[m[1]] = Math.max(r.maxPorLegajo[m[1]] || 0, Number(m[2]));
    if (c.anulado) return;
    var k = claveResultado_(c.almacen, c.material, c.estado);
    (r.porClave[k] = r.porClave[k] || []).push(c);
  });
  datos_(HOJAS.CIERRES, 8).forEach(function (f) {
    if (!f[C_CIE.almacen]) return;
    var k = claveResultado_(f[C_CIE.almacen], material_(f[C_CIE.material]), f[C_CIE.estado] || 'Libre');
    (r.cierres[k] = r.cierres[k] || {})[num_(f[C_CIE.ronda]) || 1] = true;
  });
  datos_(HOJAS.JUSTIFICACIONES, 11).forEach(function (f) {
    if (!f[C_JUST.almacen]) return;
    var k = claveResultado_(f[C_JUST.almacen], material_(f[C_JUST.material]), f[C_JUST.estado] || 'Libre');
    (r.justificaciones[k] = r.justificaciones[k] || []).push({
      fecha: f[C_JUST.fecha] instanceof Date ? f[C_JUST.fecha].getTime() : 0, motivo: f[C_JUST.motivo],
      detalle: f[C_JUST.detalle], evidencia: f[C_JUST.evidencia], lider: f[C_JUST.lider]
    });
  });
  datos_(HOJAS.APROBACIONES, 11).forEach(function (f) {
    if (!f[C_APROB.almacen]) return;
    var k = claveResultado_(f[C_APROB.almacen], material_(f[C_APROB.material]), f[C_APROB.estado] || 'Libre');
    // "RECONTEO": el analista reabrió un rechazado. El comentario dice qué ronda se reabrió ("ronda 2").
    if (f[C_APROB.decision] === 'RECONTEO') {
      (r.reaperturas[k] = r.reaperturas[k] || []).push({ fecha: f[C_APROB.fecha] instanceof Date ? f[C_APROB.fecha].getTime() : 0,
        ronda: num_(String(f[C_APROB.comentario]).match(/ronda (\d+)/i) ? String(f[C_APROB.comentario]).match(/ronda (\d+)/i)[1] : 0) });
      return;
    }
    (r.decisiones[k] = r.decisiones[k] || []).push({
      fecha: f[C_APROB.fecha] instanceof Date ? f[C_APROB.fecha].getTime() : 0, decision: f[C_APROB.decision],
      aprobador: f[C_APROB.aprobador], comentario: f[C_APROB.comentario], rol: f[C_APROB.rol]
    });
  });
  return r;
}

function resultadoDe_(cat, reg, clave, cfg, excepciones) {
  var g = grupoDe_(cat, clave);
  var r = derivarResultado_({ cantidad: g.q, precio: g.p, clase: g.c, umb: g.u }, reg.porClave[clave] || [], reg.cierres[clave],
    reg.justificaciones[clave], reg.decisiones[clave], cfg, excepciones[g.a + '|' + g.m], (reg.reaperturas || {})[clave]);
  r.grupo = g;
  r.clave = clave;
  return r;
}

/** Todas las claves que tienen objetivo o algún registro. */
function todasLasClaves_(cat, reg) {
  var claves = {};
  Object.keys(cat.grupos).forEach(function (k) { claves[k] = true; });
  Object.keys(reg.porClave).forEach(function (k) { claves[k] = true; });
  Object.keys(reg.cierres).forEach(function (k) { claves[k] = true; });
  return Object.keys(claves);
}

function filaResultado_(r) {
  var g = r.grupo, e = r.evaluacion;
  return [g.a, g.m, g.d, g.u, g.e, g.c, g.q, r.ronda ? r.cantidadFisica : '', e ? e.diferencia : '', e ? e.diferenciaPct : '',
    e ? e.diferenciaValor : '', e ? e.regla : '', r.ronda || '', r.estado, g.ar, r.marbetes || 0, ahora_()];
}

/** Reescribe la pestaña Resultados completa. */
function recalcularTodo_() {
  var cat = catalogo_(), reg = cargarRegistros_(), cfg = leerConfig_(), exc = leerExcepciones_();
  var lista = todasLasClaves_(cat, reg).map(function (k) { return resultadoDe_(cat, reg, k, cfg, exc); });
  lista.sort(function (a, b) {
    return a.grupo.a < b.grupo.a ? -1 : a.grupo.a > b.grupo.a ? 1 : a.grupo.o - b.grupo.o;
  });
  var h = hoja_(HOJAS.RESULTADOS);
  var enc = ENCABEZADOS[HOJAS.RESULTADOS].length;
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, enc).clearContent();
  var filas = lista.map(filaResultado_);
  var indice = {};
  lista.forEach(function (r, i) { indice[r.clave] = i + 2; });
  if (filas.length) {
    if (h.getMaxRows() < filas.length + 1) h.insertRowsAfter(h.getMaxRows(), filas.length + 1 - h.getMaxRows());
    h.getRange(2, 2, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 1, filas.length, enc).setValues(filas);
  }
  try { cacheGuardar_('resfila' + versionCatalogo_(), indice); } catch (e) {}
  return lista.length;
}

/** Actualiza en Resultados solo las filas de los artículos que cambiaron. */
function actualizarResultados_(resultados) {
  var h = hoja_(HOJAS.RESULTADOS);
  var clave = 'resfila' + versionCatalogo_();
  var indice = cacheLeer_(clave);
  if (!indice) {
    indice = {};
    var n = h.getLastRow();
    if (n > 1) h.getRange(2, 1, n - 1, 5).getValues().forEach(function (f, i) {
      indice[claveResultado_(f[0], material_(f[1]), f[4])] = i + 2;
    });
  }
  var nuevos = false;
  resultados.forEach(function (r) {
    var fila = indice[r.clave];
    if (!fila) { fila = Math.max(h.getLastRow(), 1) + 1; indice[r.clave] = fila; nuevos = true; h.getRange(fila, 2).setNumberFormat('@'); }
    h.getRange(fila, 1, 1, ENCABEZADOS[HOJAS.RESULTADOS].length).setValues([filaResultado_(r)]);
  });
  if (nuevos || !CacheService.getScriptCache().get(clave + '_n')) { try { cacheGuardar_(clave, indice); } catch (e) {} }
}
