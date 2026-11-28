/**
 * App web: acceso con legajo y PIN, y funciones que llama la pantalla (google.script.run).
 */

var ROLES = {
  OPERARIO: ['contar'],
  LIDER: ['contar', 'pendientes', 'justificar', 'imprimir', 'dashboard'],
  GERENTE: ['dashboard', 'aprobar'],
  ANALISTA: ['contar', 'pendientes', 'justificar', 'imprimir', 'dashboard', 'aprobar', 'verSap']
};

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Inventario Ventalum')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function sesion_(token) {
  var u = token && CacheService.getScriptCache().get('s_' + token);
  if (!u) throw new Error('SESION_VENCIDA');
  CacheService.getScriptCache().put('s_' + token, u, 21600);
  return JSON.parse(u);
}

function exigir_(usuario, permiso) {
  if ((ROLES[usuario.rol] || []).indexOf(permiso) < 0) throw new Error('Tu usuario no tiene permiso para esta acción.');
}

function puedeAlmacen_(usuario, almacen) {
  return usuario.almacenes === 'TODOS' || usuario.almacenes.split(',').map(function (a) { return a.trim().toUpperCase(); }).indexOf(almacen) >= 0;
}

function apiLogin(legajo, pin) {
  legajo = String(legajo || '').trim();
  pin = String(pin || '').trim();
  var fila = datos_(HOJAS.USUARIOS).filter(function (f) {
    return String(f[0]).trim() === legajo && normalizarTexto_(f[6]) !== 'NO';
  })[0];
  if (!fila || String(fila[5]).trim() !== pin) throw new Error('Legajo o PIN incorrecto.');
  var usuario = {
    legajo: legajo, nombre: fila[1], rol: normalizarTexto_(fila[2]) || 'OPERARIO', area: fila[3],
    almacenes: normalizarTexto_(fila[4]) || 'TODOS'
  };
  if (!ROLES[usuario.rol]) usuario.rol = 'OPERARIO';
  usuario.permisos = ROLES[usuario.rol];
  var token = Utilities.getUuid();
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(usuario), 21600);
  return { token: token, usuario: usuario };
}

/** Almacenes del usuario con avance de marbetes. */
function apiInicio(token) {
  var u = sesion_(token);
  var modelo = cargarModelo_();
  var avance = {};
  modelo.marbetes.forEach(function (m) {
    if (m.estadoMarbete === 'ANULADO' || m.estadoMarbete === 'LIBRE') return;
    var a = avance[m.almacen] = avance[m.almacen] || { total: 0, contados: 0, recontar: 0 };
    a.total++;
    if (m.estadoMarbete === 'CONTADO') a.contados++;
    if (m.estadoMarbete === 'RECONTAR') a.recontar++;
  });
  var almacenes = leerAlmacenes_().filter(function (a) { return a.incluir && puedeAlmacen_(u, a.codigo); })
    .map(function (a) {
      var av = avance[a.codigo] || { total: 0, contados: 0, recontar: 0 };
      return { codigo: a.codigo, descripcion: a.descripcion || '', planta: a.planta, total: av.total, contados: av.contados, recontar: av.recontar };
    }).filter(function (a) { return a.total > 0 || u.rol === 'ANALISTA'; });
  var motivos = datos_(HOJAS.MOTIVOS).filter(function (f) { return f[0]; }).map(function (f) { return { codigo: f[0], texto: f[1] }; });
  return { usuario: u, almacenes: almacenes, motivos: motivos, aprobacionesHabilitadas: modelo.cfg.aprobacionesHabilitadas };
}

/** Lista de marbetes de un almacén por prioridad. Sin cantidades de SAP. */
function apiListaAlmacen(token, almacen) {
  var u = sesion_(token);
  exigir_(u, 'contar');
  if (!puedeAlmacen_(u, almacen)) throw new Error('No tenés asignado el almacén ' + almacen);
  var modelo = cargarModelo_();
  var lista = modelo.marbetes.filter(function (m) { return m.almacen === almacen && m.estadoMarbete !== 'ANULADO'; })
    .map(function (m) {
      return { numero: m.numero, tipo: m.tipo, material: m.material, descripcion: m.descripcion, lote: m.lote, umb: m.umb,
        estado: m.estado, clase: m.clase, prioridad: m.prioridad, estadoMarbete: m.estadoMarbete };
    });
  var orden = { RECONTAR: 0, PENDIENTE: 1, CONTADO: 2, LIBRE: 3 };
  lista.sort(function (a, b) { return (orden[a.estadoMarbete] - orden[b.estadoMarbete]) || (a.prioridad - b.prioridad); });
  return lista;
}

/** Datos de un marbete para cargar su cantidad. */
function apiMarbete(token, numero) {
  var u = sesion_(token);
  exigir_(u, 'contar');
  var modelo = cargarModelo_();
  var m = modelo.marbetePorNumero[String(numero).trim()];
  if (!m) throw new Error('No existe el marbete ' + numero);
  if (m.estadoMarbete === 'ANULADO') throw new Error('El marbete ' + numero + ' está anulado.');
  if (!puedeAlmacen_(u, m.almacen)) throw new Error('El marbete es del almacén ' + m.almacen + ', que no tenés asignado.');
  var info = rondaParaMarbete_(modelo, m);
  return {
    numero: m.numero, tipo: m.tipo, almacen: m.almacen, material: m.material, descripcion: m.descripcion, lote: m.lote,
    umb: m.umb, estado: m.estado, clase: m.clase, ronda: info.ronda, yaContado: info.yaContado,
    esReconteo: info.ronda > 1 && !info.yaContado
  };
}

function apiBuscarMaterial(token, texto) {
  sesion_(token);
  texto = normalizarTexto_(texto);
  if (texto.length < 3) return [];
  var vistos = {};
  var res = [];
  datos_(HOJAS.OBJETIVOS).some(function (f) {
    var mat = texto_(f[C_OBJ.material]);
    if (vistos[mat]) return false;
    if (mat.indexOf(texto) >= 0 || normalizarTexto_(f[C_OBJ.descripcion]).indexOf(texto) >= 0) {
      vistos[mat] = true;
      res.push({ material: mat, descripcion: f[C_OBJ.descripcion], umb: f[C_OBJ.umb] });
    }
    return res.length >= 15;
  });
  return res;
}

/**
 * Registra un conteo.
 * datos: {numero, cantidad, contadores, origen, observacion, corregir, material, lote, estado, descripcion, umb}
 * Devuelve solo si quedó OK, en conteo o si hay que recontar: nunca la cantidad de SAP.
 */
function apiRegistrarConteo(token, datos) {
  var u = sesion_(token);
  exigir_(u, 'contar');
  var cantidad = num_(datos.cantidad);
  if (datos.cantidad === '' || datos.cantidad === null || isNaN(cantidad) || cantidad < 0) throw new Error('Cantidad inválida.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var modelo = cargarModelo_();
    var m = modelo.marbetePorNumero[String(datos.numero).trim()];
    if (!m) throw new Error('No existe el marbete ' + datos.numero);
    if (!puedeAlmacen_(u, m.almacen)) throw new Error('No tenés asignado el almacén ' + m.almacen);

    if (!m.material) {
      var mat = normalizarTexto_(datos.material);
      if (!mat) throw new Error('El marbete está en blanco: indicá el material.');
      var d = modelo.descMaterial[mat] || {};
      m.material = mat;
      m.lote = normalizarTexto_(datos.lote);
      m.estado = datos.estado || 'Libre';
      m.descripcion = d.descripcion || datos.descripcion || '';
      m.umb = d.umb || datos.umb || '';
      hoja_(HOJAS.MARBETES).getRange(m.fila, C_MARB.material + 1, 1, 5)
        .setValues([[m.material, m.descripcion, m.lote, m.umb, m.estado]]);
      var k = claveResultado_(m.almacen, m.material, m.estado);
      (modelo.marbetesPorClave[k] = modelo.marbetesPorClave[k] || []).push(m);
    }

    var info = rondaParaMarbete_(modelo, m);
    if (info.yaContado && !datos.corregir) {
      return { estado: 'YA_CONTADO', mensaje: 'Este marbete ya tiene conteo en esta ronda. Si querés corregirlo, marcá "Corregir".' };
    }
    if (datos.corregir && u.rol === 'OPERARIO') throw new Error('Solo el líder puede corregir un conteo.');

    var fila = [nuevoId_('C'), ahora_(), m.numero, m.almacen, m.material, m.lote, m.estado, info.ronda, cantidad, m.umb,
      u.legajo, datos.contadores || '', datos.origen || 'MANUAL', datos.foto || '', datos.observacion || ''];
    var hc = hoja_(HOJAS.CONTEOS);
    var r0 = hc.getLastRow() + 1;
    hc.getRange(r0, 1, 1, 6).setNumberFormat('@');
    hc.getRange(r0, 1, 1, fila.length).setValues([fila]);

    var clave = claveResultado_(m.almacen, m.material, m.estado);
    var c = { orden: 1e9, marbete: m.numero, almacen: m.almacen, material: m.material, lote: m.lote, estado: m.estado,
      ronda: info.ronda, cantidad: cantidad, legajo: u.legajo };
    (modelo.conteosPorClave[clave] = modelo.conteosPorClave[clave] || []).push(c);
    (modelo.conteosPorMarbete[m.numero] = modelo.conteosPorMarbete[m.numero] || []).push(c);
    var r = recalcularGrupo_(clave, modelo);

    var respuesta = { estado: r.estado, ronda: info.ronda };
    if (r.estado === 'RECONTAR') {
      respuesta.mensaje = 'Hay que recontar este artículo con otra pareja.';
      respuesta.marbetes = (modelo.marbetesPorClave[clave] || []).map(function (x) { return x.numero; });
    } else if (r.estado === 'EN CONTEO') {
      respuesta.mensaje = 'Guardado. Faltan otros marbetes de este artículo: ' + (r.faltan || []).join(', ');
    } else if (r.estado === 'JUSTIFICAR') {
      respuesta.mensaje = 'Guardado. El líder tiene que justificar la diferencia.';
    } else {
      respuesta.mensaje = 'Guardado.';
    }
    return respuesta;
  } finally {
    lock.releaseLock();
  }
}

/** Para el líder: artículos para recontar y para justificar en su almacén. */
function apiPendientes(token, almacen) {
  var u = sesion_(token);
  exigir_(u, 'pendientes');
  var modelo = cargarModelo_();
  var recontar = [], justificar = [], enConteo = [];
  var claves = {};
  Object.keys(modelo.marbetesPorClave).forEach(function (k) { claves[k] = true; });
  Object.keys(modelo.conteosPorClave).forEach(function (k) { claves[k] = true; });
  Object.keys(claves).forEach(function (k) {
    if (k.split('|')[0] !== almacen) return;
    var r = resultadoDe_(modelo, k);
    var g = r.grupo;
    var base = { clave: k, material: g.material, descripcion: g.descripcion, umb: g.umb, estado: g.estado, clase: g.clase, prioridad: g.prioridad };
    if (r.estado === 'RECONTAR') {
      base.marbetes = (modelo.marbetesPorClave[k] || []).filter(function (m) { return estadoMarbete_(modelo, m, r) === 'RECONTAR'; })
        .map(function (m) { return { numero: m.numero, lote: m.lote }; });
      recontar.push(base);
    } else if (r.estado === 'JUSTIFICAR') {
      base.cantidadSap = g.cantidad;
      base.cantidadFisica = r.cantidadFisica;
      base.diferencia = r.evaluacion.diferencia;
      base.diferenciaValor = r.evaluacion.diferenciaValor;
      justificar.push(base);
    } else if (r.estado === 'EN CONTEO') {
      base.faltan = r.faltan;
      enConteo.push(base);
    }
  });
  var orden = function (a, b) { return a.prioridad - b.prioridad; };
  return { recontar: recontar.sort(orden), justificar: justificar.sort(orden), enConteo: enConteo.sort(orden) };
}

/** datos: {clave, motivo, detalle, foto: {base64, tipo, nombre}} */
function apiJustificar(token, datos) {
  var u = sesion_(token);
  exigir_(u, 'justificar');
  if (!datos.motivo) throw new Error('Elegí un motivo.');
  if (!datos.detalle || String(datos.detalle).trim().length < 5) throw new Error('Escribí el detalle de la diferencia.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var modelo = cargarModelo_();
    var r = resultadoDe_(modelo, datos.clave);
    if (r.estado !== 'JUSTIFICAR' && r.estado !== 'JUSTIFICADO' && r.estado !== 'RECHAZADO') {
      throw new Error('Este artículo no está para justificar (estado ' + r.estado + ').');
    }
    var evidencia = '';
    if (datos.foto && datos.foto.base64) evidencia = guardarFoto_(modelo.cfg, datos.foto, r.grupo);
    var g = r.grupo;
    hoja_(HOJAS.JUSTIFICACIONES).appendRow([nuevoId_('J'), ahora_(), g.almacen, "'" + g.material, r.evaluacion.diferencia,
      r.evaluacion.diferenciaValor, datos.motivo, datos.detalle, evidencia, u.nombre + ' (' + u.legajo + ')', g.estado]);
    modelo.justificaciones[datos.clave] = { motivo: datos.motivo };
    delete modelo.aprobaciones[datos.clave];
    recalcularGrupo_(datos.clave, modelo);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function guardarFoto_(cfg, foto, grupo) {
  if (!cfg.carpetaEvidencias) return '';
  var bytes = Utilities.base64Decode(foto.base64);
  var nombre = grupo.almacen + '_' + grupo.material + '_' +
    Utilities.formatDate(new Date(), 'America/Argentina/Buenos_Aires', 'yyyyMMdd_HHmmss') + '.jpg';
  var archivo = DriveApp.getFolderById(cfg.carpetaEvidencias).createFile(Utilities.newBlob(bytes, foto.tipo || 'image/jpeg', nombre));
  return archivo.getUrl();
}

/** Guarda una foto de un marbete escrito a mano o del material y devuelve el link. */
function apiSubirFoto(token, foto, almacen, material) {
  sesion_(token);
  return guardarFoto_(leerConfig_(), foto, { almacen: almacen || 'SIN', material: material || 'FOTO' });
}

/** Datos del dashboard. Las diferencias en $ solo las ven gerencia y analista. */
function apiDashboard(token) {
  var u = sesion_(token);
  exigir_(u, 'dashboard');
  var verMontos = u.rol === 'GERENTE' || u.rol === 'ANALISTA';
  var modelo = cargarModelo_();
  var porAlmacen = {};
  var totales = { marbetes: 0, contados: 0, recontar: 0, aContar: 0, aContados: 0 };
  modelo.marbetes.forEach(function (m) {
    if (m.estadoMarbete === 'ANULADO' || m.estadoMarbete === 'LIBRE') return;
    if (u.rol === 'LIDER' && !puedeAlmacen_(u, m.almacen)) return;
    var a = porAlmacen[m.almacen] = porAlmacen[m.almacen] || { almacen: m.almacen, marbetes: 0, contados: 0, recontar: 0, estados: {}, valorSap: 0, valorDif: 0 };
    a.marbetes++; totales.marbetes++;
    if (m.estadoMarbete === 'CONTADO') { a.contados++; totales.contados++; }
    if (m.estadoMarbete === 'RECONTAR') { a.recontar++; totales.recontar++; }
  });
  var claves = {};
  Object.keys(modelo.objetivos).forEach(function (k) { claves[k] = true; });
  Object.keys(modelo.conteosPorClave).forEach(function (k) { claves[k] = true; });
  var estados = {};
  var diferencias = [];
  var motivos = {};
  Object.keys(claves).forEach(function (k) {
    var alm = k.split('|')[0];
    if (u.rol === 'LIDER' && !puedeAlmacen_(u, alm)) return;
    var r = resultadoDe_(modelo, k);
    var g = r.grupo;
    var a = porAlmacen[alm] = porAlmacen[alm] || { almacen: alm, marbetes: 0, contados: 0, recontar: 0, estados: {}, valorSap: 0, valorDif: 0 };
    a.estados[r.estado] = (a.estados[r.estado] || 0) + 1;
    estados[r.estado] = (estados[r.estado] || 0) + 1;
    a.valorSap += g.valor || 0;
    if (g.clase === 'A') {
      totales.aContar++;
      if (r.ronda) totales.aContados++;
    }
    if (r.evaluacion && r.evaluacion.diferencia !== 0) {
      a.valorDif += r.evaluacion.diferenciaValor;
      diferencias.push({ almacen: alm, material: g.material, descripcion: g.descripcion, estado: r.estado,
        diferencia: r.evaluacion.diferencia, umb: g.umb, valor: r.evaluacion.diferenciaValor });
    }
    var j = modelo.justificaciones[k];
    if (j && r.evaluacion) {
      var mo = motivos[j.motivo] = motivos[j.motivo] || { motivo: j.motivo, cantidad: 0, valor: 0 };
      mo.cantidad++; mo.valor += r.evaluacion.diferenciaValor;
    }
  });
  diferencias.sort(function (a, b) { return Math.abs(b.valor) - Math.abs(a.valor); });
  var totalAbs = diferencias.reduce(function (s, d) { return s + Math.abs(d.valor); }, 0);
  var acum = 0;
  var pareto = diferencias.slice(0, 20).map(function (d) {
    acum += Math.abs(d.valor);
    d.pctAcumulado = totalAbs ? acum / totalAbs : 0;
    if (!verMontos) { delete d.valor; }
    return d;
  });
  var almacenes = Object.keys(porAlmacen).sort().map(function (k) {
    var a = porAlmacen[k];
    if (!verMontos) { delete a.valorSap; delete a.valorDif; }
    return a;
  });
  return {
    actualizado: Utilities.formatDate(new Date(), 'America/Argentina/Buenos_Aires', 'dd/MM HH:mm'),
    totales: totales, estados: estados, almacenes: almacenes, pareto: pareto, verMontos: verMontos,
    motivos: Object.keys(motivos).map(function (k) { var m = motivos[k]; if (!verMontos) delete m.valor; return m; }),
    totalDiferenciaAbs: verMontos ? totalAbs : null,
    totalDiferenciaNeta: verMontos ? diferencias.reduce(function (s, d) { return s + (d.valor || 0); }, 0) : null
  };
}

/** Artículos justificados para aprobar. */
function apiAprobaciones(token) {
  var u = sesion_(token);
  exigir_(u, 'aprobar');
  var modelo = cargarModelo_();
  var motivos = {};
  datos_(HOJAS.MOTIVOS).forEach(function (f) { motivos[f[0]] = f[1]; });
  var lista = [];
  Object.keys(modelo.justificaciones).forEach(function (k) {
    var r = resultadoDe_(modelo, k);
    if (['JUSTIFICADO', 'APROBADO', 'RECHAZADO'].indexOf(r.estado) < 0) return;
    var g = r.grupo, j = modelo.justificaciones[k], a = modelo.aprobaciones[k];
    lista.push({
      clave: k, almacen: g.almacen, material: g.material, descripcion: g.descripcion, umb: g.umb, estadoStock: g.estado,
      cantidadSap: g.cantidad, cantidadFisica: r.cantidadFisica, diferencia: r.evaluacion.diferencia,
      diferenciaValor: r.evaluacion.diferenciaValor, motivo: j.motivo + ' ' + (motivos[j.motivo] || ''),
      detalle: j.detalle, evidencia: j.evidencia || '', lider: j.lider, estado: r.estado,
      aprobador: a ? a.aprobador : '', comentario: a ? a.comentario : ''
    });
  });
  lista.sort(function (x, y) { return Math.abs(y.diferenciaValor) - Math.abs(x.diferenciaValor); });
  return { habilitadas: modelo.cfg.aprobacionesHabilitadas, lista: lista };
}

/** datos: {claves: [...], decision: 'APROBADO'|'RECHAZADO', comentario} */
function apiAprobar(token, datos) {
  var u = sesion_(token);
  exigir_(u, 'aprobar');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var modelo = cargarModelo_();
    if (!modelo.cfg.aprobacionesHabilitadas) throw new Error('Las aprobaciones todavía no están habilitadas (Config).');
    if (datos.decision === 'RECHAZADO' && !datos.comentario) throw new Error('Para rechazar escribí un comentario.');
    var h = hoja_(HOJAS.APROBACIONES);
    var filas = [];
    datos.claves.forEach(function (k) {
      var r = resultadoDe_(modelo, k);
      if (r.estado !== 'JUSTIFICADO' && r.estado !== 'APROBADO' && r.estado !== 'RECHAZADO') return;
      var g = r.grupo;
      filas.push([nuevoId_('A'), ahora_(), g.almacen, g.material, r.evaluacion.diferenciaValor, u.nombre, u.area,
        datos.decision, datos.comentario || '', g.estado]);
    });
    if (filas.length) {
      var r0 = h.getLastRow() + 1;
      h.getRange(r0, 4, filas.length, 1).setNumberFormat('@');
      h.getRange(r0, 1, filas.length, filas[0].length).setValues(filas);
      var modelo2 = cargarModelo_();
      datos.claves.forEach(function (k) { recalcularGrupo_(k, modelo2); });
    }
    return { registradas: filas.length };
  } finally {
    lock.releaseLock();
  }
}

/** Crea un marbete en blanco nuevo cuando se acabaron los impresos. Se escribe el número a mano en un marbete de papel. */
function apiNuevoBlanco(token, almacen) {
  var u = sesion_(token);
  exigir_(u, 'contar');
  if (!puedeAlmacen_(u, almacen)) throw new Error('No tenés asignado el almacén ' + almacen);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return crearBlancos_(almacen, 1)[0].numero; } finally { lock.releaseLock(); }
}

/** Marbetes para imprimir de un almacén. tipo: 'LISTADO', 'BLANCO' o 'TODOS'. */
function apiMarbetesImprimir(token, almacen, tipo, soloNoImpresos) {
  var u = sesion_(token);
  exigir_(u, 'imprimir');
  if (!puedeAlmacen_(u, almacen)) throw new Error('No tenés asignado el almacén ' + almacen);
  var modelo = cargarModelo_();
  var desc = {};
  leerAlmacenes_().forEach(function (a) { desc[a.codigo] = a.descripcion || ''; });
  return modelo.marbetes.filter(function (m) {
    return m.almacen === almacen && m.estadoMarbete !== 'ANULADO' && (tipo === 'TODOS' || m.tipo === tipo) &&
      (!soloNoImpresos || !m.impreso);
  }).map(function (m) {
    return { numero: m.numero, tipo: m.tipo, almacen: m.almacen, almacenDesc: desc[m.almacen], material: m.material,
      descripcion: m.descripcion, lote: m.lote, umb: m.umb, estado: m.estado, clase: m.clase, prioridad: m.prioridad };
  });
}

function apiMarcarImpresos(token, numeros) {
  var u = sesion_(token);
  exigir_(u, 'imprimir');
  var modelo = cargarModelo_();
  var h = hoja_(HOJAS.MARBETES);
  var fecha = ahora_();
  numeros.forEach(function (n) {
    var m = modelo.marbetePorNumero[String(n)];
    if (m) h.getRange(m.fila, C_MARB.impreso + 1).setValue(fecha);
  });
  return numeros.length;
}
