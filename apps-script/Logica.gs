/**
 * Lógica pura del inventario: no usa servicios de Google, así se puede probar con Node.
 */

var UMB_MEDIDA = ['KG', 'G', 'L', 'M', 'M2', 'M3'];
var ESTADOS_CERRADOS = ['JUSTIFICAR', 'JUSTIFICADO', 'PREAPROBADO', 'APROBADO', 'RECHAZADO'];

function normalizarTexto_(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim().toUpperCase();
}

function num_(v) {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return 0;
  var t = String(v).trim().replace(/\s/g, '');
  // SAP con notación argentina: "24.000" = 24000, "1.234,5" = 1234,5 y el signo menos puede ir al final ("24.000-").
  var neg = /-$/.test(t);
  if (neg) t = '-' + t.slice(0, -1);
  var n;
  if (t.indexOf(',') >= 0) n = Number(t.replace(/\./g, '').replace(',', '.'));
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) n = Number(t.replace(/\./g, ''));
  else n = Number(t);
  return isNaN(n) ? 0 : n;
}

/** Código de material: sin espacios, en mayúsculas y sin los ceros de relleno de SAP (000000000017400017 -> 17400017). */
function normalizarMaterial_(v) {
  var t = normalizarTexto_(v).replace(/^C[OÓ]DIGO\s*:?\s*/, '').replace(/\s+/g, '');
  if (/^\d+$/.test(t)) t = t.replace(/^0+(?=\d)/, '');
  return t;
}

function claveResultado_(almacen, material, estado) {
  return normalizarTexto_(almacen) + '|' + normalizarMaterial_(material) + '|' + (estado || 'Libre');
}

function partirClave_(clave) {
  var p = clave.split('|');
  return { almacen: p[0], material: p[1], estado: p[2] || 'Libre' };
}

/** Área que cuenta un grupo: Calidad cuenta el stock en Calidad y Bloqueado de cualquier almacén. */
function areaDeGrupo_(almacen, estado, areaPorAlmacen) {
  if (estado === 'Calidad' || estado === 'Bloqueado' || estado === 'Devolución') return 'Calidad';
  return (areaPorAlmacen && areaPorAlmacen[almacen]) || 'Producción';
}

/** Lleva el texto del área de un usuario a Logística, Producción, Calidad o vacío. */
function normalizarArea_(v) {
  var t = normalizarTexto_(v);
  if (!t) return '';
  if (t.indexOf('LOG') >= 0 || t.indexOf('SUPPLY') >= 0) return 'Logística';
  if (t.indexOf('PROD') >= 0) return 'Producción';
  if (t.indexOf('CAL') >= 0) return 'Calidad';
  if (t.indexOf('ING') >= 0) return 'Ingeniería';
  return '';
}

/**
 * Agrupa las filas de la MB52 por almacén + material + estado de stock.
 * filas: {material, descripcion, almacen, umb, lote, libre, valorLibre, calidad, valorCalidad, bloqueado, valorBloqueado}
 */
/** Estados de stock de la MB52: [estado, columna de cantidad, columna de valor]. Traslado = "Trans./Trasl.". */
var ESTADOS_MB52 = [['Libre', 'libre', 'valorLibre'], ['Traslado', 'traslado', 'valorTraslado'], ['Calidad', 'calidad', 'valorCalidad'],
  ['Bloqueado', 'bloqueado', 'valorBloqueado'], ['Devolución', 'devolucion', 'valorDevolucion']];
var CAMPO_ESTADO = { 'Libre': 'libre', 'Traslado': 'traslado', 'Calidad': 'calidad', 'Bloqueado': 'bloqueado', 'Devolución': 'devolucion' };
function agruparStock_(filas) {
  var mapa = {};
  var estados = ESTADOS_MB52;
  filas.forEach(function (f) {
    estados.forEach(function (e) {
      var cant = num_(f[e[1]]);
      var valor = num_(f[e[2]]);
      if (cant === 0 && valor === 0) return;
      var k = claveResultado_(f.almacen, f.material, e[0]);
      if (!mapa[k]) {
        mapa[k] = { clave: k, almacen: normalizarTexto_(f.almacen), material: normalizarMaterial_(f.material),
          descripcion: f.descripcion, umb: f.umb, estado: e[0], cantidad: 0, valor: 0, lotes: [] };
      }
      mapa[k].cantidad += cant;
      mapa[k].valor += valor;
      if (cant !== 0) mapa[k].lotes.push({ lote: normalizarTexto_(f.lote), cantidad: cant });
    });
  });
  return Object.keys(mapa).map(function (k) {
    var o = mapa[k];
    o.precio = o.cantidad ? o.valor / o.cantidad : 0;
    return o;
  });
}

/**
 * ABC por valor total del artículo dentro de cada almacén (suma de todos sus lotes).
 * Es A si el acumulado ANTES de él es menor al corte A (así el primero siempre es A).
 */
function clasificarABC_(objetivos, corteA, corteB) {
  var porAlmacen = {};
  objetivos.forEach(function (o) { (porAlmacen[o.almacen] = porAlmacen[o.almacen] || []).push(o); });
  Object.keys(porAlmacen).forEach(function (alm) {
    var lista = porAlmacen[alm];
    lista.sort(function (a, b) { return Math.abs(b.valor) - Math.abs(a.valor); });
    var total = lista.reduce(function (s, o) { return s + Math.abs(o.valor); }, 0);
    var acum = 0;
    lista.forEach(function (o, i) {
      var antes = total ? acum / total : 1;
      acum += Math.abs(o.valor);
      o.pctAcumulado = total ? acum / total : 1;
      if (Math.abs(o.valor) <= 0) o.clase = 'C';
      else if (antes < corteA) o.clase = 'A';
      else if (antes < corteB) o.clase = 'B';
      else o.clase = 'C';
      o.prioridad = i + 1;
    });
  });
  return objetivos;
}

function toleranciaPara_(clase, umb, cfg, excepcion) {
  if (excepcion && excepcion.tolerancia !== '' && excepcion.tolerancia !== null && excepcion.tolerancia !== undefined) {
    return num_(excepcion.tolerancia);
  }
  var base = cfg.tolerancias[clase] !== undefined ? cfg.tolerancias[clase] : cfg.tolerancias.C;
  if (UMB_MEDIDA.indexOf(normalizarTexto_(umb)) >= 0) base += cfg.toleranciaMedida;
  return base;
}

/** Evalúa una diferencia. Devuelve {dentro, diferencia, diferenciaPct, diferenciaValor, tolerancia, regla}. */
function evaluarDiferencia_(p, cfg, excepcion) {
  var sap = num_(p.cantidadSap);
  var fisico = num_(p.cantidadFisica);
  var precio = num_(p.precio);
  var dif = Math.round((fisico - sap) * 1e6) / 1e6;
  var difValor = dif * precio;
  var tol = toleranciaPara_(p.clase, p.umb, cfg, excepcion);
  var minimo = (excepcion && excepcion.minimo !== '' && excepcion.minimo !== null && excepcion.minimo !== undefined)
    ? num_(excepcion.minimo) : cfg.montoMinimo;
  var pct = sap ? dif / sap : (fisico ? 1 : 0);
  var r = { diferencia: dif, diferenciaPct: pct, diferenciaValor: difValor, tolerancia: tol };
  if (dif === 0) { r.dentro = true; r.regla = 'Sin diferencia'; return r; }
  if (Math.abs(difValor) >= cfg.montoSiempre) { r.dentro = false; r.regla = 'Supera monto máximo'; return r; }
  if (sap === 0 && precio === 0) { r.dentro = false; r.regla = 'Sin stock en SAP y sin precio'; return r; }
  if (Math.abs(difValor) < minimo) { r.dentro = true; r.regla = 'Debajo del monto mínimo'; return r; }
  if (sap === 0) { r.dentro = false; r.regla = 'Sin stock en SAP'; return r; }
  if (Math.abs(pct) > tol + 1e-9) { r.dentro = false; r.regla = 'Supera tolerancia %'; return r; }
  r.dentro = true; r.regla = 'Dentro de tolerancia';
  return r;
}

/**
 * Estado de un artículo (almacén + material + estado de stock).
 * Un artículo puede tener varios marbetes (uno por posición y lote) y no se sabe de antemano cuántos.
 *  - Si lo contado está dentro de tolerancia: OK (se reevalúa si aparece otro marbete).
 *  - Si está fuera de tolerancia (falte o sobre): queda EN CONTEO hasta que se cierre la ronda ("no hay más
 *    posiciones", cierre automático o cierre del almacén); recién ahí pide reconteo o justificación.
 * conteos: [{ronda, cantidad, fecha}] sin anulados. cierres: {ronda: true}.
 * justificaciones / decisiones: listas con {fecha (ms)}; decisiones con {decision}.
 */
/**
 * reaperturas: [{fecha}] — el analista pidió volver a contar un artículo rechazado. Mientras no haya marbetes ni cierre
 * de una ronda nueva, el artículo queda para RECONTAR; justificaciones y decisiones anteriores dejan de contar.
 */
function derivarResultado_(grupo, conteos, cierres, justificaciones, decisiones, cfg, excepcion, reaperturas) {
  cierres = cierres || {};
  var ronda = conteos.reduce(function (s, c) { return Math.max(s, c.ronda); }, 0);
  Object.keys(cierres).forEach(function (k) { if (cierres[k]) ronda = Math.max(ronda, Number(k)); });
  var r = { ronda: ronda, cantidadFisica: 0, marbetes: 0, evaluacion: null, completo: false };
  if (!ronda) { r.estado = 'PENDIENTE'; return r; }
  var reap = (reaperturas || []).reduce(function (m, x) { return !m || x.fecha >= m.fecha ? x : m; }, null);
  if (reap) {
    if (reap.ronda >= ronda) {
      r.ronda = ronda;
      conteos.forEach(function (c) { if (c.ronda === ronda) { r.cantidadFisica += num_(c.cantidad); r.marbetes++; } });
      r.cantidadFisica = Math.round(r.cantidadFisica * 1e6) / 1e6;
      r.evaluacion = evaluarDiferencia_({ cantidadSap: grupo.cantidad, cantidadFisica: r.cantidadFisica, precio: grupo.precio, clase: grupo.clase, umb: grupo.umb }, cfg, excepcion);
      r.estado = 'RECONTAR'; r.rondaRequerida = reap.ronda + 1; r.reabierto = true;
      return r;
    }
    justificaciones = (justificaciones || []).filter(function (j) { return j.fecha > reap.fecha; });
    decisiones = (decisiones || []).filter(function (d) { return d.fecha > reap.fecha; });
    r.reabierto = true;
  }
  conteos.forEach(function (c) {
    if (c.ronda === ronda) { r.cantidadFisica += num_(c.cantidad); r.marbetes++; }
  });
  r.cantidadFisica = Math.round(r.cantidadFisica * 1e6) / 1e6;
  r.completo = !!cierres[ronda];
  var e = r.evaluacion = evaluarDiferencia_({
    cantidadSap: grupo.cantidad, cantidadFisica: r.cantidadFisica, precio: grupo.precio, clase: grupo.clase, umb: grupo.umb
  }, cfg, excepcion);
  if (e.dentro) { r.estado = 'OK'; return r; }
  // La ronda sigue abierta hasta que alguien la cierra ("No hay más posiciones" o cierre automático), aunque ya haya
  // sobrante: si se pasara a RECONTAR antes, el cierre y los marbetes siguientes se grabarían en la ronda siguiente.
  if (!r.completo) {
    r.estado = ronda > 1 ? 'EN RECONTEO' : 'EN CONTEO';
    return r;
  }
  if (ronda < cfg.conteosAntesDeJustificar) { r.estado = 'RECONTAR'; r.rondaRequerida = ronda + 1; return r; }
  var ultimaJ = (justificaciones || []).reduce(function (m, j) { return !m || j.fecha >= m.fecha ? j : m; }, null);
  if (!ultimaJ) { r.estado = 'JUSTIFICAR'; return r; }
  r.justificacion = ultimaJ;
  var posteriores = (decisiones || []).filter(function (d) { return d.fecha >= ultimaJ.fecha; })
    .sort(function (a, b) { return a.fecha - b.fecha; });
  var ultima = posteriores[posteriores.length - 1];
  r.decisiones = posteriores;
  r.estado = ultima ? ultima.decision : 'JUSTIFICADO';
  return r;
}

/** Ronda en la que se cuenta ahora un artículo. */
function rondaParaContar_(r) {
  if (r.estado === 'RECONTAR') return r.rondaRequerida;
  return Math.max(r.ronda || 0, 1);
}

/**
 * Lee el texto de un QR. Acepta las etiquetas de planta ("585A7071,150,261127M,20261127"),
 * solo el código ("000000000017400017") y los formularios de la app ("585A7071,,261127M,").
 */
function interpretarQR_(texto) {
  var t = String(texto || '').trim();
  var partes = t.split(/[,;|\t\r\n]/).map(function (p) { return p.replace(/^[A-Za-zÁÉÍÓÚáéíóú .]+:\s*/, '').trim(); });
  var material = normalizarMaterial_(partes[0]);
  if (!material) return { tipo: 'DESCONOCIDO', texto: t };
  return { tipo: 'ETIQUETA', material: material, cantidad: partes[1] || '', lote: normalizarTexto_(partes[2] || ''),
    fecha: partes[3] || '', partes: partes.slice(1).map(normalizarTexto_) };
}

/**
 * Clasifica el lote elegido para un artículo.
 * lotesAlmacen: lotes con stock SAP en ese almacén+material+estado. lotesMaterial: lotes del material en cualquier almacén.
 * Devuelve SAP, OTRO_ALMACEN, SIN_LOTE, NO_APLICA (material sin lotes) o INVALIDO.
 */
function tipoDeLote_(lote, lotesAlmacen, lotesMaterial) {
  lote = normalizarTexto_(lote);
  var conLote = (lotesMaterial || []).some(function (l) { return l; });
  if (!conLote) return 'NO_APLICA';
  if (!lote) return 'SIN_LOTE';
  if ((lotesAlmacen || []).indexOf(lote) >= 0) return 'SAP';
  if ((lotesMaterial || []).indexOf(lote) >= 0) return 'OTRO_ALMACEN';
  return 'INVALIDO';
}

/**
 * Posible doble conteo: otro marbete del mismo artículo, ronda y lote cargado hace menos de N minutos,
 * por otra persona o con la misma cantidad. Devuelve el marbete anterior o null.
 */
function posibleDuplicado_(previos, nuevo, minutos) {
  var limite = (minutos || 15) * 60000;
  var candidatos = (previos || []).filter(function (c) {
    return c.numero !== nuevo.numero && c.ronda === nuevo.ronda && (c.lote || '') === (nuevo.lote || '') &&
      Math.abs((nuevo.fecha || 0) - (c.fecha || 0)) <= limite &&
      (c.legajo !== nuevo.legajo || num_(c.cantidad) === num_(nuevo.cantidad));
  });
  return candidatos.length ? candidatos[candidatos.length - 1] : null;
}

/** Un PIN tiene que tener 4 a 6 números y no ser fácil de adivinar. Devuelve el motivo si no sirve, o ''. */
function problemaPin_(pin, legajo, pinInicial) {
  pin = String(pin || '').trim();
  if (!/^\d{4,6}$/.test(pin)) return 'El PIN tiene que tener de 4 a 6 números.';
  if (pin === String(pinInicial)) return 'Elegí un PIN distinto del inicial.';
  if (/^(\d)\1+$/.test(pin)) return 'No uses el mismo número repetido.';
  var asc = '0123456789012345', desc = '9876543210987654';
  if (asc.indexOf(pin) >= 0 || desc.indexOf(pin) >= 0) return 'No uses números seguidos (1234, 4321).';
  if (pin === String(legajo)) return 'No uses tu legajo como PIN.';
  return '';
}

/** Cantidad física por lote (última ronda) para la carga en SAP. */
function repartirPorLote_(lotesSap, conteosRonda) {
  var porLote = {};
  (lotesSap || []).forEach(function (l) { porLote[l] = 0; });
  conteosRonda.forEach(function (c) { porLote[c.lote || ''] = (porLote[c.lote || ''] || 0) + num_(c.cantidad); });
  return Object.keys(porLote).map(function (l) {
    var tipo = conteosRonda.filter(function (c) { return (c.lote || '') === l; }).map(function (c) { return c.tipoLote; })[0] || 'SAP';
    return { lote: l, cantidad: Math.round(porLote[l] * 1e6) / 1e6, tipoLote: tipo };
  });
}

if (typeof module !== 'undefined') {
  module.exports = {
    agruparStock_: agruparStock_, clasificarABC_: clasificarABC_, evaluarDiferencia_: evaluarDiferencia_,
    derivarResultado_: derivarResultado_, interpretarQR_: interpretarQR_, toleranciaPara_: toleranciaPara_,
    repartirPorLote_: repartirPorLote_, claveResultado_: claveResultado_, num_: num_, normalizarMaterial_: normalizarMaterial_,
    tipoDeLote_: tipoDeLote_, areaDeGrupo_: areaDeGrupo_, posibleDuplicado_: posibleDuplicado_, problemaPin_: problemaPin_, normalizarArea_: normalizarArea_, rondaParaContar_: rondaParaContar_
  };
}
