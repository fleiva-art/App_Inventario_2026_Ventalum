/**
 * Lógica pura del inventario: no usa servicios de Google, así se puede probar con Node.
 */

var UMB_MEDIDA = ['KG', 'G', 'L', 'M', 'M2', 'M3'];

function normalizarTexto_(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim().toUpperCase();
}

function num_(v) {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return 0;
  var t = String(v).trim();
  var n = t.indexOf(',') >= 0 ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return isNaN(n) ? 0 : n;
}

function claveResultado_(almacen, material, estado) {
  return normalizarTexto_(almacen) + '|' + normalizarTexto_(material) + '|' + (estado || 'Libre');
}

/**
 * Convierte filas de la MB52 en objetivos por almacén + material + estado de stock.
 * filas: objetos {material, descripcion, almacen, umb, lote, libre, valorLibre, calidad, valorCalidad, bloqueado, valorBloqueado}
 */
function agruparStock_(filas) {
  var mapa = {};
  var lotes = {};
  var estados = [
    ['Libre', 'libre', 'valorLibre'],
    ['Calidad', 'calidad', 'valorCalidad'],
    ['Bloqueado', 'bloqueado', 'valorBloqueado']
  ];
  filas.forEach(function (f) {
    estados.forEach(function (e) {
      var cant = num_(f[e[1]]);
      var valor = num_(f[e[2]]);
      if (cant === 0 && valor === 0) return;
      var k = claveResultado_(f.almacen, f.material, e[0]);
      if (!mapa[k]) {
        mapa[k] = {
          clave: k, almacen: normalizarTexto_(f.almacen), material: normalizarTexto_(f.material),
          descripcion: f.descripcion, umb: f.umb, estado: e[0], cantidad: 0, valor: 0
        };
        lotes[k] = [];
      }
      mapa[k].cantidad += cant;
      mapa[k].valor += valor;
      lotes[k].push({ lote: f.lote || '', cantidad: cant });
    });
  });
  var lista = Object.keys(mapa).map(function (k) {
    var o = mapa[k];
    o.precio = o.cantidad ? o.valor / o.cantidad : 0;
    o.lotes = lotes[k];
    return o;
  });
  return lista;
}

/**
 * Clasificación ABC por valor dentro de cada almacén y prioridad de conteo.
 * Un artículo es A si el acumulado ANTES de él es menor al corte A (así el primero siempre es A).
 */
function clasificarABC_(objetivos, corteA, corteB) {
  var porAlmacen = {};
  objetivos.forEach(function (o) {
    (porAlmacen[o.almacen] = porAlmacen[o.almacen] || []).push(o);
  });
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

/** Tolerancia % aplicable a un artículo. */
function toleranciaPara_(clase, umb, cfg, excepcion) {
  if (excepcion && excepcion.tolerancia !== '' && excepcion.tolerancia !== null && excepcion.tolerancia !== undefined) {
    return num_(excepcion.tolerancia);
  }
  var base = cfg.tolerancias[clase] !== undefined ? cfg.tolerancias[clase] : cfg.tolerancias.C;
  if (UMB_MEDIDA.indexOf(normalizarTexto_(umb)) >= 0) base += cfg.toleranciaMedida;
  return base;
}

/**
 * Evalúa una diferencia. Devuelve {dentro, diferencia, diferenciaPct, diferenciaValor, tolerancia, regla}
 */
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
 * Estado de un almacén+material+estado a partir de sus marbetes y conteos.
 * marbetes: [{numero}] activos del grupo
 * conteos: [{marbete, ronda, cantidad, fecha}] del grupo
 * Devuelve {estado, ronda, cantidadFisica, completo, evaluacion}
 */
function derivarResultado_(grupo, marbetes, conteos, justificacion, aprobacion, cfg, excepcion) {
  var ultimo = {};
  var rondaMax = 0;
  conteos.forEach(function (c) {
    var u = ultimo[c.marbete];
    if (!u || c.ronda > u.ronda || (c.ronda === u.ronda && c.orden > u.orden)) ultimo[c.marbete] = c;
    if (c.ronda > rondaMax) rondaMax = c.ronda;
  });
  var r = { ronda: rondaMax, cantidadFisica: 0, completo: false, evaluacion: null };
  if (!conteos.length) {
    r.estado = marbetes.length ? 'PENDIENTE' : 'NO CONTADO';
    return r;
  }
  var faltan = marbetes.filter(function (m) {
    return !ultimo[m.numero] || ultimo[m.numero].ronda < rondaMax;
  });
  Object.keys(ultimo).forEach(function (k) { r.cantidadFisica += num_(ultimo[k].cantidad); });
  r.cantidadFisica = Math.round(r.cantidadFisica * 1e6) / 1e6;
  if (faltan.length) {
    r.estado = rondaMax > 1 ? 'RECONTAR' : 'EN CONTEO';
    r.faltan = faltan.map(function (m) { return m.numero; });
    return r;
  }
  r.completo = true;
  r.evaluacion = evaluarDiferencia_({
    cantidadSap: grupo.cantidad, cantidadFisica: r.cantidadFisica, precio: grupo.precio,
    clase: grupo.clase, umb: grupo.umb
  }, cfg, excepcion);
  if (r.evaluacion.dentro) { r.estado = 'OK'; return r; }
  if (rondaMax < cfg.conteosAntesDeJustificar) { r.estado = 'RECONTAR'; r.rondaRequerida = rondaMax + 1; return r; }
  if (!justificacion) { r.estado = 'JUSTIFICAR'; return r; }
  if (!aprobacion) { r.estado = 'JUSTIFICADO'; return r; }
  r.estado = aprobacion.decision === 'APROBADO' ? 'APROBADO' : 'RECHAZADO';
  return r;
}

/**
 * Lee un QR. Marbete propio: "MB|100001". Etiqueta de material: "material,cantidad,lote,fecha".
 */
function interpretarQR_(texto) {
  var t = String(texto || '').trim();
  var m = t.match(/^MB\|(\d+)$/i);
  if (m) return { tipo: 'MARBETE', numero: m[1] };
  if (/^\d{5,8}$/.test(t)) return { tipo: 'MARBETE', numero: t };
  var partes = t.split(',');
  if (partes.length >= 3 && partes[0].trim()) {
    return {
      tipo: 'ETIQUETA', material: normalizarTexto_(partes[0]),
      cantidad: num_(partes[1]), lote: normalizarTexto_(partes[2]), fecha: (partes[3] || '').trim()
    };
  }
  return { tipo: 'DESCONOCIDO', texto: t };
}

/** Reparte la cantidad física aprobada por lote para la carga en SAP. */
function repartirPorLote_(grupo, conteosUltimos) {
  var porLote = {};
  (grupo.lotes || []).forEach(function (l) { porLote[l.lote] = 0; });
  conteosUltimos.forEach(function (c) {
    porLote[c.lote || ''] = (porLote[c.lote || ''] || 0) + num_(c.cantidad);
  });
  return Object.keys(porLote).map(function (l) { return { lote: l, cantidad: Math.round(porLote[l] * 1e6) / 1e6 }; });
}

if (typeof module !== 'undefined') {
  module.exports = {
    agruparStock_: agruparStock_, clasificarABC_: clasificarABC_, evaluarDiferencia_: evaluarDiferencia_,
    derivarResultado_: derivarResultado_, interpretarQR_: interpretarQR_, toleranciaPara_: toleranciaPara_,
    repartirPorLote_: repartirPorLote_, claveResultado_: claveResultado_, num_: num_
  };
}
