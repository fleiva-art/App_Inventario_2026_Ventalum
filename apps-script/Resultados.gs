/**
 * Modelo en memoria y cálculo de resultados a partir de los registros.
 * Resultados y el estado de cada marbete se derivan siempre de Conteos, Justificaciones y Aprobaciones,
 * así se pueden recalcular en cualquier momento sin perder información.
 */

function cargarModelo_() {
  var cfg = leerConfig_();
  var excepciones = leerExcepciones_();
  var lideres = {};
  leerAlmacenes_().forEach(function (a) { lideres[a.codigo] = a.lider || ''; });

  var objetivos = {};
  var precioMaterial = {};
  var descMaterial = {};
  datos_(HOJAS.OBJETIVOS).forEach(function (f) {
    if (!f[C_OBJ.almacen]) return;
    var g = {
      almacen: texto_(f[C_OBJ.almacen]), material: texto_(f[C_OBJ.material]), descripcion: f[C_OBJ.descripcion],
      umb: f[C_OBJ.umb], estado: f[C_OBJ.estado] || 'Libre', cantidad: num_(f[C_OBJ.cantidad]),
      valor: num_(f[C_OBJ.valor]), precio: num_(f[C_OBJ.precio]), clase: f[C_OBJ.clase] || 'C',
      prioridad: num_(f[C_OBJ.prioridad]) || 99999, enSap: true
    };
    g.clave = claveResultado_(g.almacen, g.material, g.estado);
    objetivos[g.clave] = g;
    if (g.precio) precioMaterial[g.material] = g.precio;
    descMaterial[g.material] = { descripcion: g.descripcion, umb: g.umb };
  });

  var marbetes = [];
  var marbetePorNumero = {};
  var marbetesPorClave = {};
  var hMarb = datos_(HOJAS.MARBETES);
  hMarb.forEach(function (f, i) {
    if (!f[C_MARB.numero]) return;
    var m = {
      fila: i + 2, numero: String(f[C_MARB.numero]), tipo: f[C_MARB.tipo], almacen: texto_(f[C_MARB.almacen]),
      material: texto_(f[C_MARB.material]), descripcion: f[C_MARB.descripcion], lote: texto_(f[C_MARB.lote]),
      umb: f[C_MARB.umb], estado: f[C_MARB.estado] || 'Libre', clase: f[C_MARB.clase],
      prioridad: num_(f[C_MARB.prioridad]) || 99999, estadoMarbete: f[C_MARB.estadoMarbete], impreso: f[C_MARB.impreso]
    };
    marbetes.push(m);
    marbetePorNumero[m.numero] = m;
    if (m.material && m.estadoMarbete !== 'ANULADO') {
      var k = claveResultado_(m.almacen, m.material, m.estado);
      (marbetesPorClave[k] = marbetesPorClave[k] || []).push(m);
    }
  });

  var conteosPorClave = {};
  var conteosPorMarbete = {};
  datos_(HOJAS.CONTEOS).forEach(function (f, i) {
    if (!f[C_CONT.marbete]) return;
    var c = {
      orden: i, marbete: String(f[C_CONT.marbete]), almacen: texto_(f[C_CONT.almacen]), material: texto_(f[C_CONT.material]),
      lote: texto_(f[C_CONT.lote]), estado: f[C_CONT.estado] || 'Libre', ronda: num_(f[C_CONT.ronda]) || 1,
      cantidad: num_(f[C_CONT.cantidad]), legajo: String(f[C_CONT.legajo]), fecha: f[C_CONT.fecha]
    };
    var k = claveResultado_(c.almacen, c.material, c.estado);
    (conteosPorClave[k] = conteosPorClave[k] || []).push(c);
    (conteosPorMarbete[c.marbete] = conteosPorMarbete[c.marbete] || []).push(c);
  });

  var justificaciones = {};
  datos_(HOJAS.JUSTIFICACIONES).forEach(function (f) {
    if (!f[C_JUST.almacen]) return;
    var k = claveResultado_(f[C_JUST.almacen], texto_(f[C_JUST.material]), f[C_JUST.estado] || 'Libre');
    justificaciones[k] = { motivo: f[C_JUST.motivo], detalle: f[C_JUST.detalle], evidencia: f[C_JUST.evidencia],
      lider: f[C_JUST.lider], fecha: f[C_JUST.fecha] };
  });
  var aprobaciones = {};
  datos_(HOJAS.APROBACIONES).forEach(function (f) {
    if (!f[C_APROB.almacen]) return;
    var k = claveResultado_(f[C_APROB.almacen], texto_(f[C_APROB.material]), f[C_APROB.estado] || 'Libre');
    aprobaciones[k] = { decision: f[C_APROB.decision], aprobador: f[C_APROB.aprobador], comentario: f[C_APROB.comentario],
      fecha: f[C_APROB.fecha] };
  });

  return {
    cfg: cfg, excepciones: excepciones, lideres: lideres, objetivos: objetivos, precioMaterial: precioMaterial,
    descMaterial: descMaterial, marbetes: marbetes, marbetePorNumero: marbetePorNumero,
    marbetesPorClave: marbetesPorClave, conteosPorClave: conteosPorClave, conteosPorMarbete: conteosPorMarbete,
    justificaciones: justificaciones, aprobaciones: aprobaciones
  };
}

/** Grupo (almacén + material + estado) con datos de SAP, o uno sin stock en SAP si no existe. */
function grupoDe_(modelo, clave) {
  if (modelo.objetivos[clave]) return modelo.objetivos[clave];
  var partes = clave.split('|');
  var mb = (modelo.marbetesPorClave[clave] || [])[0] || {};
  var d = modelo.descMaterial[partes[1]] || {};
  return {
    clave: clave, almacen: partes[0], material: partes[1], estado: partes[2], cantidad: 0, valor: 0,
    precio: modelo.precioMaterial[partes[1]] || 0, clase: 'C', prioridad: 99999,
    descripcion: mb.descripcion || d.descripcion || '', umb: mb.umb || d.umb || '', enSap: false
  };
}

function resultadoDe_(modelo, clave) {
  var g = grupoDe_(modelo, clave);
  var r = derivarResultado_(g, modelo.marbetesPorClave[clave] || [], modelo.conteosPorClave[clave] || [],
    modelo.justificaciones[clave], modelo.aprobaciones[clave], modelo.cfg,
    excepcionPara_(modelo.excepciones, g.almacen, g.material));
  r.grupo = g;
  return r;
}

/** Ronda en la que tiene que contarse ahora un marbete. */
function rondaParaMarbete_(modelo, marbete) {
  if (!marbete.material) return 1;
  var clave = claveResultado_(marbete.almacen, marbete.material, marbete.estado);
  var r = resultadoDe_(modelo, clave);
  var propios = modelo.conteosPorMarbete[marbete.numero] || [];
  var ultima = propios.reduce(function (s, c) { return Math.max(s, c.ronda); }, 0);
  var objetivo = Math.max(r.rondaRequerida || 0, r.ronda || 0, 1);
  return { ronda: ultima >= objetivo ? ultima : objetivo, yaContado: ultima >= objetivo, resultado: r };
}

function estadoMarbete_(modelo, m, r) {
  if (m.estadoMarbete === 'ANULADO') return 'ANULADO';
  if (!m.material) return 'LIBRE';
  var propios = modelo.conteosPorMarbete[m.numero] || [];
  if (!propios.length) return 'PENDIENTE';
  var ultima = propios.reduce(function (s, c) { return Math.max(s, c.ronda); }, 0);
  if (r && r.estado === 'RECONTAR' && ultima < Math.max(r.rondaRequerida || 0, r.ronda)) return 'RECONTAR';
  return 'CONTADO';
}

function filaResultado_(modelo, r) {
  var g = r.grupo;
  var e = r.evaluacion;
  return [g.almacen, g.material, g.descripcion, g.umb, g.estado, g.clase, g.cantidad,
    r.completo || r.cantidadFisica ? r.cantidadFisica : '',
    e ? e.diferencia : '', e ? e.diferenciaPct : '', e ? e.diferenciaValor : '', e ? e.regla : '',
    r.ronda || '', r.estado, modelo.lideres[g.almacen] || '', ahora_()];
}

/** Recalcula todo: Resultados completo y estado de cada marbete. */
function recalcularTodo_() {
  var modelo = cargarModelo_();
  var claves = {};
  Object.keys(modelo.objetivos).forEach(function (k) { claves[k] = true; });
  Object.keys(modelo.marbetesPorClave).forEach(function (k) { claves[k] = true; });
  Object.keys(modelo.conteosPorClave).forEach(function (k) { claves[k] = true; });

  var resultados = Object.keys(claves).map(function (k) { return resultadoDe_(modelo, k); });
  resultados.sort(function (a, b) {
    return a.grupo.almacen < b.grupo.almacen ? -1 : a.grupo.almacen > b.grupo.almacen ? 1 : a.grupo.prioridad - b.grupo.prioridad;
  });
  var porClave = {};
  resultados.forEach(function (r) { porClave[r.grupo.clave] = r; });

  var h = hoja_(HOJAS.RESULTADOS);
  h.getRange(2, 1, Math.max(h.getMaxRows() - 1, 1), ENCABEZADO_RESULTADOS.length).clearContent();
  var filas = resultados.map(function (r) { return filaResultado_(modelo, r); });
  if (filas.length) {
    if (h.getMaxRows() < filas.length + 1) h.insertRowsAfter(h.getMaxRows(), filas.length + 1 - h.getMaxRows());
    h.getRange(2, 1, filas.length, filas[0].length).setValues(filas);
  }

  if (modelo.marbetes.length) {
    var estados = modelo.marbetes.map(function (m) {
      var clave = m.material ? claveResultado_(m.almacen, m.material, m.estado) : null;
      return [estadoMarbete_(modelo, m, clave ? porClave[clave] : null)];
    });
    hoja_(HOJAS.MARBETES).getRange(2, C_MARB.estadoMarbete + 1, estados.length, 1).setValues(estados);
  }
  return resultados.length;
}

/** Recalcula un solo grupo después de un conteo, justificación o aprobación. */
function recalcularGrupo_(clave, modelo) {
  modelo = modelo || cargarModelo_();
  var r = resultadoDe_(modelo, clave);
  var h = hoja_(HOJAS.RESULTADOS);
  var n = h.getLastRow();
  var fila = -1;
  if (n >= 2) {
    var claves = h.getRange(2, 1, n - 1, 5).getValues();
    for (var i = 0; i < claves.length; i++) {
      if (claveResultado_(claves[i][0], texto_(claves[i][1]), claves[i][4]) === clave) { fila = i + 2; break; }
    }
  }
  var valores = [filaResultado_(modelo, r)];
  if (fila < 0) h.appendRow(valores[0]);
  else h.getRange(fila, 1, 1, valores[0].length).setValues(valores);

  var hm = hoja_(HOJAS.MARBETES);
  (modelo.marbetesPorClave[clave] || []).forEach(function (m) {
    var est = estadoMarbete_(modelo, m, r);
    if (est !== m.estadoMarbete) { hm.getRange(m.fila, C_MARB.estadoMarbete + 1).setValue(est); m.estadoMarbete = est; }
  });
  return r;
}

/** Agrega marbetes en blanco al final de la pestaña Marbetes y devuelve sus números. */
function crearBlancos_(almacen, cantidad) {
  var h = hoja_(HOJAS.MARBETES);
  var n = h.getLastRow();
  var max = 100000;
  if (n > 1) h.getRange(2, 1, n - 1, 1).getValues().forEach(function (f) { max = Math.max(max, num_(f[0])); });
  var filas = [];
  for (var i = 1; i <= cantidad; i++) {
    filas.push([String(max + i), 'BLANCO', almacen, '', '', '', '', 'Libre', '', 99999, 'LIBRE', '', ahora_()]);
  }
  if (h.getMaxRows() < n + filas.length) h.insertRowsAfter(h.getMaxRows(), n + filas.length - h.getMaxRows());
  h.getRange(n + 1, 1, filas.length, 1).setNumberFormat('@');
  h.getRange(n + 1, 1, filas.length, 13).setValues(filas);
  return filas.map(function (f, j) { return { numero: f[0], fila: n + 1 + j, almacen: almacen, material: '', lote: '', estado: 'Libre' }; });
}
