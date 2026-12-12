/**
 * Servicio de la app: acceso con legajo y PIN y funciones que llama la pantalla.
 * Se puede llamar por google.script.run (pantalla dentro de Google) o por POST (pantalla publicada en GitHub Pages).
 */

/**
 * Permisos por rol. Cuentan todos menos el gerente; recuentan líder, jefe y analista (permiso "recontar").
 * El jefe es un líder con información de análisis (montos y detalle). Solo el gerente aprueba.
 * "imprimir" se quita a todos mientras Config diga "Impresión habilitada: NO" (ver permisosDe_).
 */
var ROLES = {
  OPERARIO: ['contar'],
  LIDER: ['contar', 'recontar', 'otraPersona', 'urgente', 'justificar', 'imprimir', 'avance', 'cerrar', 'anular'],
  JEFE: ['contar', 'recontar', 'otraPersona', 'urgente', 'justificar', 'imprimir', 'avance', 'montos', 'detalle', 'estado', 'cerrar', 'anular'],
  GERENTE: ['avance', 'montos', 'detalle', 'estado', 'aprobar'],
  ANALISTA: ['contar', 'recontar', 'otraPersona', 'urgente', 'justificar', 'imprimir', 'avance', 'montos', 'detalle', 'estado', 'cerrar', 'anular',
    'ajusteSap', 'reabrir']
};

/** Permisos vigentes de un rol según Config (se calculan siempre, no se guardan en la sesión). */
function permisosDe_(rol, cfg) {
  var p = (ROLES[rol] || []).slice();
  if (!(cfg || leerConfig_()).impresionHabilitada) p = p.filter(function (x) { return x !== 'imprimir'; });
  return p;
}
function tienePermiso_(u, permiso, cfg) { return permisosDe_(u.rol, cfg).indexOf(permiso) >= 0; }

var API = {
  login: apiLogin, inicio: apiInicio, indice: apiIndice, catalogo: apiCatalogo, registrar: apiRegistrar,
  cerrarArticulo: apiCerrarArticulo, cerrarAlmacen: apiCerrarAlmacen, anular: apiAnular, urgente: apiUrgente,
  justificar: apiJustificar, subirFoto: apiSubirFoto, avance: apiAvance, detalle: apiDetalle, aprobaciones: apiAprobaciones,
  aprobar: apiAprobar, articulo: apiArticulo, contadores: apiContadores, estado: apiEstado, paraSap: apiParaSap,
  marcarAjustado: apiMarcarAjustado, reabrir: apiReabrir, cambiarPin: apiCambiarPin, revisarAlerta: apiRevisarAlerta, formularios: apiFormularios, marbetes: apiMarbetes, marcarImpresos: apiMarcarImpresos
};

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Inventario Ventalum')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Entrada para la pantalla publicada fuera de Google: {fn, args}. */
function doPost(e) {
  var salida;
  try {
    var req = JSON.parse(e.postData.contents);
    if (!API[req.fn]) throw new Error('Función desconocida');
    salida = { ok: true, data: API[req.fn].apply(null, req.args || []) };
  } catch (err) {
    salida = { ok: false, error: err.message || String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(salida)).setMimeType(ContentService.MimeType.JSON);
}

/** Para google.script.run: una sola función con el mismo contrato que doPost. */
function llamar(fn, args) {
  if (!API[fn]) throw new Error('Función desconocida');
  return API[fn].apply(null, args || []);
}

/* ---------- Sesión y alcance ---------- */

function sesion_(token, sinPin) {
  var u = token && CacheService.getScriptCache().get('s_' + token);
  if (!u) throw new Error('SESION_VENCIDA');
  CacheService.getScriptCache().put('s_' + token, u, 21600);
  u = JSON.parse(u);
  if (u.debeCambiarPin && !sinPin) throw new Error('CAMBIAR_PIN');
  return u;
}

function exigir_(u, permiso, cfg) {
  if (!tienePermiso_(u, permiso, cfg)) throw new Error('Tu usuario no tiene permiso para esta acción.');
}

function apiLogin(legajo, pin) {
  legajo = String(legajo || '').trim();
  var cache = CacheService.getScriptCache();
  var intentos = Number(cache.get('int_' + legajo) || 0);
  if (intentos >= 5) throw new Error('Demasiados intentos. Esperá 10 minutos o pedile al analista que revise tu PIN.');
  var usuarios = leerUsuarios_();
  var coinciden = usuarios.filter(function (x) { return x.legajo === legajo && x.activo; });
  if (coinciden.length > 1) throw new Error('El legajo ' + legajo + ' está repetido en la pestaña Usuarios. Avisale al analista.');
  var u = coinciden[0];
  if (u && !u.pin) throw new Error('Tu usuario no tiene PIN cargado. Pedile al analista que te asigne el PIN inicial.');
  if (!u || u.pin !== String(pin || '').trim()) {
    cache.put('int_' + legajo, String(intentos + 1), 600);
    throw new Error('Legajo o PIN incorrecto.');
  }
  cache.remove('int_' + legajo);
  if (!ROLES[u.rol]) u.rol = 'OPERARIO';
  // Almacenes: los propios (una o varias columnas); si no tiene, los de a quien reporta; si tampoco, todos.
  var jefe = u.reporta ? usuarios.filter(function (x) { return x.legajo === u.reporta; })[0] : null;
  var alm = almacenesDe_(u, jefe);
  var area = areaDe_(u, jefe);
  var sesion = {
    legajo: u.legajo, nombre: u.nombre, rol: u.rol, rolTexto: rolTexto_(u),
    area: area, areaTexto: u.areaTexto,
    lider: u.rol === 'LIDER' ? u.legajo : (u.rol === 'OPERARIO' && jefe && jefe.rol === 'LIDER' ? jefe.legajo : ''),
    almacenes: alm.lista,
    // Calidad ve todo el stock (también Libre y Trans./Trasl.) solo en los almacenes que nadie de otra área tiene asignados.
    propios: area === 'Calidad' ? almacenesSoloDeCalidad_(usuarios, alm.lista) : [],
    permisos: permisosDe_(u.rol),
    debeCambiarPin: u.pin === leerConfig_().pinInicial
  };
  var token = Utilities.getUuid();
  cache.put('s_' + token, JSON.stringify(sesion), 21600);
  var reg = cargarRegistros_();
  return { token: token, usuario: sesion, ultimoMarbete: reg.maxPorLegajo[u.legajo] || 0, debeCambiarPin: sesion.debeCambiarPin };
}

/** El usuario elige su PIN (obligatorio mientras tenga el PIN inicial). */
function apiCambiarPin(token, nuevo) {
  var u = sesion_(token, true);
  var cfg = leerConfig_();
  var problema = problemaPin_(nuevo, u.legajo, cfg.pinInicial);
  if (problema) throw new Error(problema);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var h = hoja_(HOJAS.USUARIOS);
    var valores = h.getDataRange().getValues();
    var enc = valores[0].map(function (x) { return normalizarTexto_(x); });
    var cLeg = enc.indexOf('LEGAJO'), cPin = enc.indexOf('PIN');
    if (cLeg < 0 || cPin < 0) throw new Error('No encuentro las columnas Legajo y PIN en Usuarios.');
    var fila = -1;
    for (var i = 1; i < valores.length; i++) if (String(valores[i][cLeg]).trim() === u.legajo) { fila = i + 1; break; }
    if (fila < 0) throw new Error('No encuentro tu legajo en Usuarios.');
    h.getRange(fila, cPin + 1).setNumberFormat('@').setValue(String(nuevo).trim());
  } finally {
    lock.releaseLock();
  }
  u.debeCambiarPin = false;
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(u), 21600);
  return { ok: true };
}

/** ¿El usuario ve este artículo? Analista: todo. Jefe y gerente: su área. Líder y operario: sus almacenes y su área. */
function almacenesDe_(u, jefe) {
  var propios = listaAlmacenes_(u.almacenes);
  if (propios.todos || propios.lista.length) return propios;
  if (jefe) return listaAlmacenes_(jefe.almacenes);
  return { todos: true, lista: [] };
}
function areaDe_(u, jefe) {
  return u.area || (personalDe_(u.rolOriginal) || [])[1] || (jefe ? jefe.area : '');
}
/** Almacenes de la lista que no figuran en la lista de ningún usuario de otra área (RET1, DEV1...). */
function almacenesSoloDeCalidad_(usuarios, lista) {
  var porLegajo = {};
  usuarios.forEach(function (x) { porLegajo[x.legajo] = x; });
  var deOtros = {};
  usuarios.forEach(function (x) {
    if (x.rol === 'ANALISTA') return;
    if (areaDe_(x, porLegajo[x.reporta]) === 'Calidad') return;
    listaAlmacenes_(x.almacenes).lista.forEach(function (a) { deOtros[a] = true; });
  });
  return lista.filter(function (a) { return !deOtros[a]; });
}

/** Estados de stock que cuenta Calidad en cualquier almacén. */
var ESTADOS_CALIDAD = { 'Calidad': true, 'Bloqueado': true, 'Devolución': true };
var ESTADOS_STOCK = ['Libre', 'Traslado', 'Calidad', 'Bloqueado', 'Devolución'];

/**
 * Quién ve cada artículo:
 * - Analista y usuarios con TODOS (fuera de Calidad): todo.
 * - Calidad: Calidad, Bloqueado y Devolución de todos los almacenes, y todos los estados en sus almacenes propios.
 * - El resto: Libre y Trans./Trasl. de sus almacenes.
 */
function puede_(u, g) {
  if (u.rol === 'ANALISTA') return true;
  var lista = u.almacenes || [];
  if (u.area === 'Calidad') {
    if (!ESTADOS_CALIDAD[g.e] && (u.propios || []).indexOf(g.a) < 0) return false;
  } else if (lista.length) {
    if (lista.indexOf(g.a) < 0 || ESTADOS_CALIDAD[g.e]) return false;
  }
  // Si el artículo está asignado a uno o más líderes, solo lo ven esos líderes y sus operarios.
  if (u.lider && g.as && g.as.length && g.as.indexOf(u.lider) < 0) return false;
  return true;
}

function contexto_(token, permiso) {
  var u = sesion_(token);
  var cfg = leerConfig_();
  u.permisos = permisosDe_(u.rol, cfg);
  if (permiso) exigir_(u, permiso, cfg);
  return { u: u, cat: catalogo_(), reg: cargarRegistros_(), cfg: cfg, exc: leerExcepciones_() };
}

function resultadosVisibles_(x, almacen) {
  return todasLasClaves_(x.cat, x.reg).filter(function (k) {
    if (almacen && k.split('|')[0] !== almacen) return false;
    return puede_(x.u, grupoDe_(x.cat, k));
  }).map(function (k) { return resultadoDe_(x.cat, x.reg, k, x.cfg, x.exc); });
}

/* ---------- Inicio y catálogo ---------- */

function apiInicio(token) {
  var x = contexto_(token);
  var resumen = {};
  resultadosVisibles_(x).forEach(function (r) {
    var a = resumen[r.grupo.a] = resumen[r.grupo.a] || { codigo: r.grupo.a, descripcion: x.cat.descAlmacen[r.grupo.a] || '', articulos: 0, contados: 0, recontar: 0 };
    a.articulos++;
    if (r.estado !== 'PENDIENTE') a.contados++;
    if (r.estado === 'RECONTAR') a.recontar++;
  });
  // Almacenes asignados sin stock SAP visible: igual se muestran para poder registrar lo que se encuentre (Trans./Trasl., devoluciones...).
  (x.u.almacenes || []).forEach(function (a) {
    if (resumen[a] || (x.cat.incluidos || []).indexOf(a) < 0) return;
    if (!ESTADOS_STOCK.some(function (e) { return puede_(x.u, { a: a, e: e }); })) return;
    resumen[a] = { codigo: a, descripcion: x.cat.descAlmacen[a] || '', articulos: 0, contados: 0, recontar: 0 };
  });
  var motivos = datos_(HOJAS.MOTIVOS).filter(function (f) { return f[0]; }).map(function (f) { return { codigo: f[0], texto: f[1] }; });
  return { usuario: x.u, almacenes: Object.keys(resumen).sort().map(function (k) { return resumen[k]; }), motivos: motivos,
    aprobacionesHabilitadas: x.cfg.aprobacionesHabilitadas, versionIndice: x.cat.version,
    almacenesConPedido: x.cfg.almacenesConPedido, minutosCierreAuto: x.cfg.minutosCierreAuto };
}

/** Materiales del listado de stock (sin cantidades ni precios), para buscar y validar lotes en el celular. */
function apiIndice(token) {
  sesion_(token);
  var cat = catalogo_();
  var m = {};
  Object.keys(cat.materiales).forEach(function (k) { var x = cat.materiales[k]; m[k] = [x.d, x.u, x.l]; });
  return { version: cat.version, materiales: m };
}

/** Estado de un artículo para el celular: estado, ronda a contar, marbetes y lotes ya cargados en esa ronda. */
function estadoParaCelular_(x, r) {
  var ronda = rondaParaContar_(r);
  var propios = x.reg.porClave[r.clave] || [];
  var enRonda = propios.filter(function (c) { return c.ronda === ronda; });
  var lotes = {}, previos = {};
  enRonda.forEach(function (c) { lotes[c.lote] = true; });
  propios.forEach(function (c) { if (c.ronda === ronda - 1) previos[c.legajo] = true; });
  // pl: legajos que contaron la ronda anterior (no pueden hacer el reconteo).
  return { s: r.estado, r: ronda, n: enRonda.length, lc: Object.keys(lotes), pl: Object.keys(previos),
    yo: !!previos[x.u.legajo] };
}

/** Artículos de un almacén para contar, ordenados por valor total del artículo. Sin cantidades de SAP. */
function apiCatalogo(token, almacen) {
  var x = contexto_(token, 'contar');
  var lista = resultadosVisibles_(x, almacen).map(function (r) {
    var g = r.grupo;
    return { k: r.clave, m: g.m, d: g.d, u: g.u, e: g.e, c: g.c, o: g.o, l: g.l, f: g.fueraSap ? 1 : 0, st: estadoParaCelular_(x, r) };
  });
  lista.sort(function (a, b) { return a.o - b.o || (a.m < b.m ? -1 : 1); });
  // Estados que este usuario puede contar en el almacén (para elegir al entrar).
  var estados = ESTADOS_STOCK.filter(function (e) { return puede_(x.u, { a: almacen, e: e }); });
  return { almacen: almacen, articulos: lista, estados: estados };
}

/* ---------- Registro de marbetes ---------- */

var MENSAJES = {
  OK: 'Guardado.',
  'EN CONTEO': 'Guardado. Si hay más posiciones de este artículo, seguí cargando. Si no, tocá "No hay más posiciones".',
  'EN RECONTEO': 'Guardado. Si hay más posiciones, seguí cargando. Si no, tocá "No hay más posiciones".',
  RECONTAR: 'Hay que recontar este artículo. Lo recuenta un líder, jefe o analista que no haya hecho el conteo anterior.',
  JUSTIFICAR: 'Guardado. El líder tiene que revisar la diferencia.'
};

/**
 * Registra marbetes. items: [{numero, almacen, material, lote, estado, cantidad, observacion, origen, conto, pedido, posicion}]
 * conto: legajo de quien contó, si lo carga otra persona (líder, jefe o analista). El líder y el jefe solo pueden elegir
 * personas de su área; el analista, de todas. pedido y posicion: obligatorios en los almacenes de Config (Vidrios).
 * El número de marbete lo genera el celular (legajo-consecutivo), así el operario no espera al servidor.
 * Si un número ya existe se devuelve como repetido (reintentos sin duplicar).
 * Lee y valida sin bloquear; el bloqueo se toma solo para escribir, así muchos celulares no se esperan entre sí.
 */
function apiRegistrar(token, items) {
  var t0 = Date.now();
  var u = sesion_(token);
  exigir_(u, 'contar');
  var cache = CacheService.getScriptCache();
  var x = { u: u, cat: catalogo_(), reg: cargarRegistros_(), cfg: leerConfig_(), exc: leerExcepciones_() };
  var tLectura = Date.now() - t0;
  var numeros = (items || []).map(function (it) { return String(it.numero || '').trim(); });
  var marcas = numeros.length ? cache.getAll(numeros.map(function (n) { return 'mb_' + n; })) : {};
  var filas = [], cambiadas = {}, salida = [];
  var usuarios = null;
  (items || []).forEach(function (it) {
    var numero = String(it.numero || '').trim();
    try {
      if (!numero) throw new Error('Falta el número de marbete.');
      var previo = x.reg.marbetes[numero];
      if (previo || marcas['mb_' + numero]) {
        var kp = previo ? claveResultado_(previo.almacen, previo.material, previo.estado) : '';
        salida.push({ numero: numero, ok: true, clave: kp, repetido: true });
        return;
      }
      var mat = normalizarMaterial_(it.material);
      var info = x.cat.materiales[mat];
      if (!info) throw new Error('El material ' + mat + ' no está en el listado de stock.');
      var almacen = normalizarTexto_(it.almacen);
      var estado = ESTADOS_STOCK.indexOf(it.estado) >= 0 ? it.estado : (u.area === 'Calidad' ? 'Calidad' : 'Libre');
      var clave = claveResultado_(almacen, mat, estado);
      var g = grupoDe_(x.cat, clave);
      if (!puede_(u, g)) throw new Error('No tenés asignado ' + almacen + (estado !== 'Libre' ? ' (' + estado + ')' : '') + ' o este artículo es de otro líder.');
      var cantidad = num_(it.cantidad);
      if (it.cantidad === '' || it.cantidad === null || it.cantidad === undefined || isNaN(cantidad) || cantidad < 0) throw new Error('Cantidad inválida.');
      // Quién contó: el que carga o, si lo indica un líder, jefe o analista, otra persona.
      var conto = { legajo: u.legajo, nombre: u.nombre };
      var otro = String(it.conto || '').trim();
      if (otro && otro !== u.legajo) {
        if (!tienePermiso_(u, 'otraPersona', x.cfg)) throw new Error('Solo el líder, el jefe o el analista pueden cargar el conteo de otra persona.');
        usuarios = usuarios || leerUsuarios_();
        conto = contadorValido_(u, otro, usuarios);
      }
      var pedido = String(it.pedido || '').trim(), posicion = String(it.posicion || '').trim();
      if (x.cfg.almacenesConPedido.indexOf(almacen) >= 0 && it.origen !== 'NO_HAY' && (!pedido || !posicion)) {
        throw new Error('En ' + almacen + ' hay que cargar el pedido y la posición.');
      }
      var lote = normalizarTexto_(it.lote);
      var tipo = tipoDeLote_(lote, g.l, lotesDeMaterial_(x.cat, mat));
      if (tipo === 'INVALIDO') throw new Error('El lote ' + lote + ' no existe en SAP para ' + mat + '.');
      var r = resultadoDe_(x.cat, x.reg, clave, x.cfg, x.exc);
      if (ESTADOS_CERRADOS.indexOf(r.estado) >= 0 && u.rol === 'OPERARIO') {
        throw new Error('El artículo ya está en revisión del líder (' + r.estado + '). Avisale al líder.');
      }
      var ronda = rondaParaContar_(r);
      if (ronda > 1 && !tienePermiso_(u, 'recontar', x.cfg)) throw new Error('El reconteo lo hace un líder, jefe o analista. Avisale a tu líder.');
      // El analista que carga su propio reconteo sigue exceptuado, como antes; si carga el de otro, se controla a esa persona.
      var controlar = conto.legajo !== u.legajo || u.rol !== 'ANALISTA';
      if (x.cfg.reconteoOtraPersona && ronda > 1 && controlar &&
        (x.reg.porClave[clave] || []).some(function (c) { return c.ronda === ronda - 1 && c.legajo === conto.legajo; })) {
        throw new Error(conto.legajo === u.legajo ? 'El reconteo lo tiene que hacer otra persona.' :
          conto.nombre + ' (' + conto.legajo + ') hizo el conteo anterior. El reconteo lo tiene que hacer otra persona.');
      }
      var c = { numero: numero, almacen: almacen, material: mat, lote: lote, tipoLote: tipo, estado: estado, ronda: ronda,
        cantidad: cantidad, legajo: conto.legajo, nombre: conto.nombre, fecha: Date.now(),
        cargo: conto.legajo !== u.legajo ? u.legajo : '', pedido: pedido, posicion: posicion };
      var dup = it.origen === 'NO_HAY' ? null : posibleDuplicado_(x.reg.porClave[clave], c, x.cfg.minutosDuplicado);
      var alerta = dup ? 'Posible doble conteo con ' + dup.numero + ' (' + (dup.nombre || dup.legajo) + ', ' + num_(dup.cantidad) + ')' : '';
      filas.push([numero, ahora_(), almacen, mat, info.d, lote, tipo, estado, ronda, cantidad, info.u, conto.legajo, conto.nombre,
        it.origen || 'APP', it.observacion || '', '', '', alerta, c.cargo, c.cargo ? u.nombre : '', pedido, posicion]);
      x.reg.marbetes[numero] = c;
      (x.reg.porClave[clave] = x.reg.porClave[clave] || []).push(c);
      cambiadas[clave] = true;
      salida.push({ numero: numero, ok: true, clave: clave, alerta: alerta,
        aviso: dup ? 'Este lote ya lo cargó ' + (dup.nombre || dup.legajo) + ' (marbete ' + dup.numero + '). Si es otra posición, seguí; si no, avisale al líder.' : '' });
    } catch (e) {
      salida.push({ numero: numero, ok: false, error: e.message });
    }
  });
  var resultados = Object.keys(cambiadas).map(function (k) { return resultadoDe_(x.cat, x.reg, k, x.cfg, x.exc); });
  var tBloqueo = 0;
  if (filas.length) {
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    var tl = Date.now();
    try {
      // Otro pedido pudo escribir el mismo número mientras validábamos (reintento del celular).
      var ya = cache.getAll(filas.map(function (f) { return 'mb_' + f[0]; }));
      filas = filas.filter(function (f) { return !ya['mb_' + f[0]]; });
      escribirRegistros_(filas);
      var m = {};
      filas.forEach(function (f) { m['mb_' + f[0]] = '1'; });
      if (filas.length) cache.putAll(m, 21600);
      if (resultados.length) actualizarResultados_(resultados);
    } finally {
      lock.releaseLock();
    }
    tBloqueo = Date.now() - tl;
  }
  var porClave = {};
  resultados.forEach(function (r) { porClave[r.clave] = r; });
  salida.forEach(function (s) {
    if (!s.ok || s.repetido) return;
    var r = porClave[s.clave];
    s.estado = r.estado;
    s.mensaje = MENSAJES[r.estado] || 'Guardado.';
    s.st = estadoParaCelular_(x, r);
  });
  registrarTiempo_(Date.now() - t0, tLectura, tBloqueo, filas.length);
  return salida;
}

/**
 * Personas que un líder, jefe o analista puede indicar como "quién contó": activas, que no sean gerentes, y
 * de la misma área que quien carga (el analista ve todas las áreas).
 */
function contadoresDe_(u, usuarios) {
  var porLegajo = {};
  usuarios.forEach(function (x) { porLegajo[x.legajo] = x; });
  var area = function (x) { return areaDe_(x, porLegajo[x.reporta]); };
  return usuarios.filter(function (x) {
    if (!x.activo || x.rol === 'GERENTE' || x.legajo === u.legajo) return false;
    return u.rol === 'ANALISTA' || (u.area && area(x) === u.area);
  }).map(function (x) { return { legajo: x.legajo, nombre: x.nombre, area: area(x) }; })
    .sort(function (a, b) { return a.nombre < b.nombre ? -1 : 1; });
}
function contadorValido_(u, legajo, usuarios) {
  var x = contadoresDe_(u, usuarios).filter(function (y) { return y.legajo === legajo; })[0];
  if (!x) throw new Error('El legajo ' + legajo + ' no está activo o no es de tu área' + (u.area ? ' (' + u.area + ')' : '') + '.');
  return { legajo: x.legajo, nombre: x.nombre };
}
function apiContadores(token) {
  var u = sesion_(token);
  exigir_(u, 'otraPersona');
  return contadoresDe_(u, leerUsuarios_());
}

/** Guarda los tiempos de los últimos envíos para medir la velocidad del servidor. */
function registrarTiempo_(total, lectura, bloqueo, marbetes) {
  try {
    var c = CacheService.getScriptCache();
    var l = JSON.parse(c.get('tiempos') || '[]');
    l.push([Date.now(), total, lectura, bloqueo, marbetes]);
    c.put('tiempos', JSON.stringify(l.slice(-200)), 21600);
  } catch (e) {}
}

function registrarCierre_(x, r, tipo) {
  var g = r.grupo;
  var ronda = rondaParaContar_(r);
  hoja_(HOJAS.CIERRES).appendRow([ahora_(), g.a, "'" + g.m, g.e, ronda, "'" + x.u.legajo, x.u.nombre, tipo]);
  (x.reg.cierres[r.clave] = x.reg.cierres[r.clave] || {})[ronda] = true;
  return resultadoDe_(x.cat, x.reg, r.clave, x.cfg, x.exc);
}

/**
 * "No hay más posiciones": cierra la ronda actual del artículo y lo evalúa.
 * modo 'AUTO': el celular lo manda solo cuando la persona cerró la app sin responder. No cierra si otra persona
 * cargó un marbete del mismo artículo en los últimos minutos (está contando otra posición).
 */
function apiCerrarArticulo(token, clave, modo) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var x = contexto_(token, 'contar');
    var r = resultadoDe_(x.cat, x.reg, clave, x.cfg, x.exc);
    if (!puede_(x.u, r.grupo)) throw new Error('No tenés asignado este artículo.');
    if (modo === 'AUTO') {
      var ronda = rondaParaContar_(r);
      var abiertoAuto = ['EN CONTEO', 'EN RECONTEO'].indexOf(r.estado) >= 0 || (r.estado === 'OK' && !r.completo);
      var minutos = x.cfg.minutosCierreAuto || 10;
      var otroContando = (x.reg.porClave[clave] || []).some(function (c) {
        return c.ronda === ronda && c.legajo !== x.u.legajo && c.cargo !== x.u.legajo && Date.now() - c.fecha < minutos * 60000;
      });
      if (!abiertoAuto || otroContando) {
        return { clave: clave, estado: r.estado, omitido: true, st: estadoParaCelular_(x, r),
          mensaje: otroContando ? 'Otra persona está contando este artículo: se cierra cuando termine.' : 'Ya estaba cerrado.' };
      }
      var auto = registrarCierre_(x, r, 'AUTO');
      actualizarResultados_([auto]);
      return { clave: clave, estado: auto.estado, mensaje: MENSAJES[auto.estado] || auto.estado, st: estadoParaCelular_(x, auto) };
    }
    var abierto = ['EN CONTEO', 'EN RECONTEO', 'OK', 'PENDIENTE', 'RECONTAR'].indexOf(r.estado) >= 0;
    if (!abierto) throw new Error('El artículo ya está en revisión (' + r.estado + ').');
    var sinConteo = r.estado === 'PENDIENTE' || r.estado === 'RECONTAR';
    if (sinConteo && !tienePermiso_(x.u, 'cerrar', x.cfg)) throw new Error('Solo el líder puede cerrar un artículo sin contar.');
    // Un reconteo no se cierra vacío si la ronda anterior encontró stock: quedaría en 0 sin que nadie lo haya contado.
    // Si de verdad no hay nada, se carga "No hay" en cada lote (marbete en 0).
    var rondaCierre = rondaParaContar_(r);
    if (rondaCierre > 1) {
      var marbetesRonda = (x.reg.porClave[clave] || []).filter(function (c) { return c.ronda === rondaCierre; });
      var antes = (x.reg.porClave[clave] || []).reduce(function (s, c) { return c.ronda === rondaCierre - 1 ? s + num_(c.cantidad) : s; }, 0);
      if (!marbetesRonda.length && antes > 0) {
        throw new Error('El reconteo (ronda ' + rondaCierre + ') no tiene ningún marbete. Contá el artículo o cargá "No hay" en cada lote antes de terminar.');
      }
    }
    var nuevo = registrarCierre_(x, r, 'ARTICULO');
    actualizarResultados_([nuevo]);
    return { clave: clave, estado: nuevo.estado, mensaje: MENSAJES[nuevo.estado] || nuevo.estado, st: estadoParaCelular_(x, nuevo) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Cierre automático: artículos en conteo cuyo último marbete de la ronda tiene más de N minutos y nadie respondió
 * "No hay más posiciones". Se registran en Cierres con tipo AUTO. Lo corre el disparador cada 10 minutos o el menú.
 * soloContar: devuelve la cantidad sin escribir nada.
 */
function cerrarSinRespuesta_(soloContar) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cfg = leerConfig_();
    var minutos = cfg.minutosCierreAuto;
    if (!minutos) return { cerrados: 0, desactivado: true };
    var cat = catalogo_(), reg = cargarRegistros_(), exc = leerExcepciones_();
    var limite = Date.now() - minutos * 60000;
    var candidatos = Object.keys(reg.porClave).map(function (k) { return resultadoDe_(cat, reg, k, cfg, exc); }).filter(function (r) {
      if (!(r.estado === 'EN CONTEO' || r.estado === 'EN RECONTEO' || (r.estado === 'OK' && !r.completo))) return false;
      var ronda = rondaParaContar_(r);
      var enRonda = (reg.porClave[r.clave] || []).filter(function (c) { return c.ronda === ronda; });
      return enRonda.length && enRonda.every(function (c) { return c.fecha && c.fecha < limite; });
    });
    if (soloContar || !candidatos.length) return { cerrados: 0, candidatos: candidatos.length, lista: candidatos };
    var filas = candidatos.map(function (r) {
      var ronda = rondaParaContar_(r);
      (reg.cierres[r.clave] = reg.cierres[r.clave] || {})[ronda] = true;
      return [ahora_(), r.grupo.a, r.grupo.m, r.grupo.e, ronda, 'AUTO', 'Cierre automático (' + minutos + ' min sin respuesta)', 'AUTO'];
    });
    var h = hoja_(HOJAS.CIERRES);
    var ini = h.getLastRow() + 1;
    h.getRange(ini, 3, filas.length, 1).setNumberFormat('@');
    h.getRange(ini, 6, filas.length, 1).setNumberFormat('@');
    h.getRange(ini, 1, filas.length, 8).setValues(filas);
    actualizarResultados_(candidatos.map(function (r) { return resultadoDe_(cat, reg, r.clave, cfg, exc); }));
    return { cerrados: filas.length };
  } finally {
    lock.releaseLock();
  }
}

/** El líder da por terminado el conteo de un almacén: lo que falta se toma como no encontrado (0). No toca los reconteos. */
function apiCerrarAlmacen(token, almacen) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var x = contexto_(token, 'cerrar');
    var abiertos = resultadosVisibles_(x, almacen).filter(function (r) {
      return r.estado === 'PENDIENTE' || r.estado === 'EN CONTEO' || r.estado === 'EN RECONTEO' || (r.estado === 'OK' && !r.completo);
    });
    var h = hoja_(HOJAS.CIERRES);
    var filas = abiertos.map(function (r) {
      var ronda = rondaParaContar_(r);
      (x.reg.cierres[r.clave] = x.reg.cierres[r.clave] || {})[ronda] = true;
      return [ahora_(), r.grupo.a, r.grupo.m, r.grupo.e, ronda, x.u.legajo, x.u.nombre, 'ALMACEN'];
    });
    if (filas.length) {
      var ini = h.getLastRow() + 1;
      h.getRange(ini, 3, filas.length, 1).setNumberFormat('@');
      h.getRange(ini, 6, filas.length, 1).setNumberFormat('@');
      h.getRange(ini, 1, filas.length, 8).setValues(filas);
      actualizarResultados_(abiertos.map(function (r) { return resultadoDe_(x.cat, x.reg, r.clave, x.cfg, x.exc); }));
    }
    return { cerrados: filas.length };
  } finally {
    lock.releaseLock();
  }
}

function apiAnular(token, numero, motivo) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var x = contexto_(token, 'anular');
    var m = x.reg.marbetes[String(numero)];
    if (!m) throw new Error('No existe el marbete ' + numero);
    if (!motivo) throw new Error('Indicá el motivo de la anulación.');
    var clave = claveResultado_(m.almacen, m.material, m.estado);
    if (!puede_(x.u, grupoDe_(x.cat, clave))) throw new Error('No tenés asignado este artículo.');
    hoja_(HOJAS.REGISTRO).getRange(m.fila, C_REG.anulado + 1).setValue(motivo + ' (' + x.u.nombre + ', ' +
      Utilities.formatDate(new Date(), TZ, 'dd/MM HH:mm') + ')');
    x.reg.porClave[clave] = (x.reg.porClave[clave] || []).filter(function (c) { return c.numero !== m.numero; });
    actualizarResultados_([resultadoDe_(x.cat, x.reg, clave, x.cfg, x.exc)]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** El líder confirma que un posible doble conteo es otra posición. */
function apiRevisarAlerta(token, numero) {
  var x = contexto_(token, 'anular');
  var m = x.reg.marbetes[String(numero)];
  if (!m) throw new Error('No existe el marbete ' + numero);
  if (!puede_(x.u, grupoDe_(x.cat, claveResultado_(m.almacen, m.material, m.estado)))) throw new Error('No tenés asignado este artículo.');
  hoja_(HOJAS.REGISTRO).getRange(m.fila, C_REG.alerta + 1).setValue('Revisado: otra posición (' + x.u.nombre + ', ' +
    Utilities.formatDate(new Date(), TZ, 'dd/MM HH:mm') + ')');
  return { ok: true };
}

/* ---------- Líder: urgente y justificaciones ---------- */

function detalleMarbetes_(x, clave, ronda) {
  return (x.reg.porClave[clave] || []).filter(function (c) { return !ronda || c.ronda === ronda; }).map(function (c) {
    return { numero: c.numero, lote: c.lote, tipoLote: c.tipoLote, cantidad: c.cantidad, ronda: c.ronda, nombre: c.nombre || c.legajo };
  });
}

function apiUrgente(token) {
  var x = contexto_(token, 'urgente');
  var out = { rechazados: [], recontar: [], justificar: [], enConteo: [], pendientes: {}, duplicados: [] };
  var verRechazos = tienePermiso_(x.u, 'reabrir', x.cfg);
  Object.keys(x.reg.marbetes).forEach(function (n) {
    var m = x.reg.marbetes[n];
    if (!m.alerta || m.anulado || String(m.alerta).indexOf('Posible') !== 0) return;
    if (!puede_(x.u, grupoDe_(x.cat, claveResultado_(m.almacen, m.material, m.estado)))) return;
    out.duplicados.push({ numero: m.numero, almacen: m.almacen, material: m.material, descripcion: m.descripcion, lote: m.lote,
      cantidad: m.cantidad, nombre: m.nombre || m.legajo, alerta: m.alerta, ronda: m.ronda });
  });
  resultadosVisibles_(x).forEach(function (r) {
    var g = r.grupo;
    var b = { clave: r.clave, almacen: g.a, material: g.m, descripcion: g.d, umb: g.u, estado: g.e, clase: g.c, prioridad: g.o };
    if (r.estado === 'PENDIENTE') { out.pendientes[g.a] = (out.pendientes[g.a] || 0) + 1; return; }
    if (r.estado === 'RECONTAR') {
      b.marbetes = detalleMarbetes_(x, r.clave, r.ronda); b.reabierto = !!r.reabierto; b.ronda = rondaParaContar_(r);
      if (b.reabierto) b.conteos = conteosPorRonda_(x.reg, r.clave);
      out.recontar.push(b); return;
    }
    if (r.estado === 'EN CONTEO' || r.estado === 'EN RECONTEO') { b.ronda = r.ronda; b.marbetes = detalleMarbetes_(x, r.clave, r.ronda); out.enConteo.push(b); return; }
    if (r.estado === 'JUSTIFICAR' || r.estado === 'RECHAZADO') {
      b.situacion = r.estado;
      b.cantidadSap = sapDe_(r); b.cantidadFisica = r.cantidadFisica;
      b.diferencia = r.evaluacion.diferencia; b.diferenciaValor = r.evaluacion.diferenciaValor;
      b.marbetes = detalleMarbetes_(x, r.clave);
      if (r.estado === 'RECHAZADO') {
        var d = r.decisiones[r.decisiones.length - 1];
        b.rechazo = d.aprobador + ': ' + d.comentario;
        b.diferenciaValor = r.evaluacion.diferenciaValor;
        b.conteos = conteosPorRonda_(x.reg, r.clave);
        b.justificacion = r.justificacion ? r.justificacion.motivo + ': ' + r.justificacion.detalle : '';
        // El rechazo lo trabaja el analista: le aparece primero en Urgente. El líder no lo ve en su lista.
        if (verRechazos) out.rechazados.push(b);
        return;
      }
      out.justificar.push(b);
    }
  });
  var orden = function (a, b) { return a.almacen < b.almacen ? -1 : a.almacen > b.almacen ? 1 : a.prioridad - b.prioridad; };
  out.recontar.sort(function (a, b) { return (b.reabierto ? 1 : 0) - (a.reabierto ? 1 : 0) || orden(a, b); });
  out.justificar.sort(orden); out.enConteo.sort(orden);
  out.rechazados.sort(function (a, b) { return Math.abs(b.diferenciaValor) - Math.abs(a.diferenciaValor); });
  return out;
}

/** datos: {clave, motivo, detalle, foto: {base64, tipo}} */
function apiJustificar(token, datos) {
  if (!datos.motivo) throw new Error('Elegí un motivo.');
  if (!datos.detalle || String(datos.detalle).trim().length < 5) throw new Error('Escribí el detalle de la diferencia.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var x = contexto_(token, 'justificar');
    var r = resultadoDe_(x.cat, x.reg, datos.clave, x.cfg, x.exc);
    if (!puede_(x.u, r.grupo)) throw new Error('No tenés asignado este artículo.');
    if (['JUSTIFICAR', 'RECHAZADO', 'JUSTIFICADO'].indexOf(r.estado) < 0) throw new Error('Este artículo no está para justificar (' + r.estado + ').');
    var evidencia = datos.foto && datos.foto.base64 ? guardarFoto_(x.cfg, datos.foto, r.grupo.a, r.grupo.m) : '';
    if (!evidencia && datos.enlace) evidencia = String(datos.enlace).trim();
    var g = r.grupo;
    var detalle = String(datos.detalle).trim();
    // Mini informe del analista para un rechazado: se arma con los conteos por ronda y los movimientos posteriores.
    if (datos.informe) {
      detalle = 'INFORME DEL ANALISTA · SAP ' + g.q + ' ' + g.u + ' · ' + conteosPorRonda_(x.reg, datos.clave).map(function (c) {
        return c.ronda + 'º conteo ' + c.cantidad + ' (' + c.nombres.join(', ') + ')';
      }).join(' · ') + (datos.informe.movimientos !== '' && datos.informe.movimientos !== undefined ? ' · Movimientos SAP desde el conteo: ' + datos.informe.movimientos : '') +
        ' · Conclusión: ' + detalle;
    }
    hoja_(HOJAS.JUSTIFICACIONES).appendRow([nuevoId_('J'), ahora_(), g.a, "'" + g.m, r.evaluacion.diferencia, r.evaluacion.diferenciaValor,
      datos.motivo, detalle, evidencia, x.u.nombre + ' (' + x.u.legajo + ')', g.e]);
    (x.reg.justificaciones[datos.clave] = x.reg.justificaciones[datos.clave] || []).push({ fecha: Date.now() + 1, motivo: datos.motivo });
    actualizarResultados_([resultadoDe_(x.cat, x.reg, datos.clave, x.cfg, x.exc)]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function guardarFoto_(cfg, foto, almacen, material) {
  if (!cfg.carpetaEvidencias) return '';
  var nombre = almacen + '_' + material + '_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd_HHmmss') + '.jpg';
  var blob = Utilities.newBlob(Utilities.base64Decode(foto.base64), foto.tipo || 'image/jpeg', nombre);
  return DriveApp.getFolderById(cfg.carpetaEvidencias).createFile(blob).getUrl();
}

function apiSubirFoto(token, foto, almacen, material) {
  sesion_(token);
  return guardarFoto_(leerConfig_(), foto, almacen || 'SIN', material || 'FOTO');
}

/* ---------- Avance (dashboard) ---------- */

function apiAvance(token) {
  var x = contexto_(token, 'avance');
  var montos = x.u.permisos.indexOf('montos') >= 0;
  var almacenes = {}, totales = { articulos: 0, contados: 0, aTotal: 0, aContados: 0, valorSap: 0, valorContado: 0 };
  var estados = {}, diferencias = [], motivos = {};
  var ajuste = montos ? estadoAjustePorClave_(leerParaSap_()) : {};
  var GRUPOS = ['AJUSTADO', 'APROBADO', 'APROBACION', 'RECHAZADO', 'REVISAR', 'OK', 'PENDIENTE'];
  var vacio = function () { var o = {}; GRUPOS.forEach(function (k) { o[k] = { n: 0, vs: 0, dv: 0 }; }); return o; };
  var grupos = vacio(), items = [], porAlmGrupo = {};
  var motivoTexto = {};
  datos_(HOJAS.MOTIVOS).forEach(function (f) { motivoTexto[f[0]] = f[1]; });
  resultadosVisibles_(x).forEach(function (r) {
    var g = r.grupo;
    var a = almacenes[g.a] = almacenes[g.a] || { almacen: g.a, descripcion: x.cat.descAlmacen[g.a] || '', articulos: 0, contados: 0,
      estados: {}, valorSap: 0, valorContado: 0, difNeta: 0, difAbs: 0, aTotal: 0, aContados: 0 };
    a.articulos++; totales.articulos++;
    if (montos) {
      var ga = grupoAvance_(r, ajuste), dv = r.evaluacion && ga !== 'PENDIENTE' && ga !== 'OK' ? r.evaluacion.diferenciaValor : 0;
      var pa = porAlmGrupo[g.a] = porAlmGrupo[g.a] || vacio();
      [grupos[ga], pa[ga]].forEach(function (o) { o.n++; o.vs += g.v; o.dv += dv; });
      if (ga !== 'PENDIENTE' && ga !== 'OK') items.push({ k: r.clave, a: g.a, m: g.m, d: g.d, u: g.u, g: ga, df: r.evaluacion ? r.evaluacion.diferencia : 0, dv: Math.round(dv) });
    }
    a.estados[r.estado] = (a.estados[r.estado] || 0) + 1;
    estados[r.estado] = (estados[r.estado] || 0) + 1;
    a.valorSap += g.v; totales.valorSap += g.v;
    if (g.c === 'A') { a.aTotal++; totales.aTotal++; }
    if (r.estado !== 'PENDIENTE') {
      a.contados++; totales.contados++;
      if (g.c === 'A') { a.aContados++; totales.aContados++; }
      var vc = r.cantidadFisica * g.p;
      a.valorContado += vc; totales.valorContado += vc;
    }
    if (r.evaluacion && r.evaluacion.diferencia !== 0 && r.estado !== 'EN CONTEO' && r.estado !== 'EN RECONTEO') {
      a.difNeta += r.evaluacion.diferenciaValor; a.difAbs += Math.abs(r.evaluacion.diferenciaValor);
      diferencias.push({ clave: r.clave, almacen: g.a, material: g.m, descripcion: g.d, umb: g.u, estado: r.estado, diferencia: r.evaluacion.diferencia,
        valor: r.evaluacion.diferenciaValor });
    }
    if (r.justificacion && r.evaluacion) {
      var mk = r.justificacion.motivo;
      var mo = motivos[mk] = motivos[mk] || { motivo: mk, texto: motivoTexto[mk] || '', articulos: 0, valor: 0, neto: 0, lista: [] };
      mo.articulos++; mo.valor += Math.abs(r.evaluacion.diferenciaValor); mo.neto += r.evaluacion.diferenciaValor;
      mo.lista.push({ clave: r.clave, almacen: g.a, material: g.m, descripcion: g.d, umb: g.u, diferencia: r.evaluacion.diferencia,
        valor: r.evaluacion.diferenciaValor, estado: r.estado, detalle: r.justificacion.detalle });
    }
  });
  diferencias.sort(function (a, b) { return montos ? Math.abs(b.valor) - Math.abs(a.valor) : Math.abs(b.diferencia) - Math.abs(a.diferencia); });
  var totalAbs = diferencias.reduce(function (s, d) { return s + Math.abs(d.valor); }, 0);
  var acum = 0;
  var pareto = diferencias.slice(0, 15).map(function (d) {
    acum += Math.abs(d.valor);
    d.pctAcumulado = totalAbs ? acum / totalAbs : 0;
    if (!montos) { delete d.valor; delete d.pctAcumulado; }
    return d;
  });
  var lista = Object.keys(almacenes).sort().map(function (k) {
    var a = almacenes[k];
    if (!montos) { delete a.valorSap; delete a.valorContado; delete a.difNeta; delete a.difAbs; }
    return a;
  });
  if (!montos) { delete totales.valorSap; delete totales.valorContado; }
  if (montos) lista.forEach(function (a) { a.grupos = porAlmGrupo[a.almacen] || vacio(); });
  return {
    grupos: montos ? grupos : null, items: montos ? items.sort(function (p, q) { return Math.abs(q.dv) - Math.abs(p.dv); }) : null,
    actualizado: Utilities.formatDate(new Date(), TZ, 'dd/MM HH:mm'), montos: montos, totales: totales, estados: estados,
    almacenes: lista, pareto: pareto, diferenciaAbs: montos ? totalAbs : null,
    diferenciaNeta: montos ? diferencias.reduce(function (s, d) { return s + d.valor; }, 0) : null,
    motivos: (function () {
      var lista = Object.keys(motivos).map(function (k) { return motivos[k]; });
      lista.sort(function (a, b) { return montos ? b.valor - a.valor : b.articulos - a.articulos; });
      var total = lista.reduce(function (s, m) { return s + (montos ? m.valor : m.articulos); }, 0), ac = 0;
      lista.forEach(function (m) {
        ac += montos ? m.valor : m.articulos;
        m.pctAcumulado = total ? ac / total : 0;
        m.lista.sort(function (a, b) { return Math.abs(b.valor) - Math.abs(a.valor); });
        m.lista = m.lista.slice(0, 30);
        if (!montos) { delete m.valor; delete m.neto; m.lista.forEach(function (x) { delete x.valor; }); }
      });
      return lista;
    })()
  };
}

/** Detalle de un almacén: artículos contados con diferencias, justificaciones y marbetes. */
function apiDetalle(token, almacen) {
  var x = contexto_(token, 'detalle');
  return resultadosVisibles_(x, almacen).filter(function (r) { return r.estado !== 'PENDIENTE'; }).map(function (r) {
    var g = r.grupo, e = r.evaluacion, j = r.justificacion;
    return { clave: r.clave, material: g.m, descripcion: g.d, umb: g.u, estadoStock: g.e, clase: g.c, prioridad: g.o, estado: r.estado,
      ronda: r.ronda, cantidadSap: sapDe_(r), cantidadFisica: r.cantidadFisica, diferencia: e ? e.diferencia : 0, diferenciaValor: e ? e.diferenciaValor : 0,
      motivo: j ? j.motivo : '', detalle: j ? j.detalle : '', evidencia: j ? j.evidencia : '', marbetes: detalleMarbetes_(x, r.clave) };
  }).sort(function (a, b) { return Math.abs(b.diferenciaValor) - Math.abs(a.diferenciaValor); });
}

/**
 * Tabla de estado (analista, jefe y gerente): cada artículo contado con SAP, 1º, 2º y 3º conteo, quién contó,
 * estado y diferencia en cantidad y en pesos.
 */
function apiEstado(token) {
  var x = contexto_(token, 'estado');
  var ajuste = estadoAjustePorClave_(leerParaSap_());
  var filas = resultadosVisibles_(x).filter(function (r) { return r.estado !== 'PENDIENTE'; }).map(function (r) {
    var g = r.grupo, e = r.evaluacion, c = conteosPorRonda_(x.reg, r.clave);
    var ronda = function (n) { return c.filter(function (y) { return y.ronda === n; })[0]; };
    var r1 = ronda(1), r2 = ronda(2), r3 = c.filter(function (y) { return y.ronda >= 3; }).pop();
    return { k: r.clave, a: g.a, m: g.m, d: g.d, u: g.u, e: g.e, c: g.c, s: r.estado, q: sapDe_(r),
      c1: r1 ? r1.cantidad : null, c2: r2 ? r2.cantidad : null, c3: r3 ? r3.cantidad : null,
      n1: r1 ? r1.nombres.join(', ') : '', n2: r2 ? r2.nombres.join(', ') : '', n3: r3 ? r3.nombres.join(', ') : '',
      f: r.cantidadFisica, df: e ? e.diferencia : 0, dv: e ? Math.round(e.diferenciaValor) : 0, aj: ajuste[r.clave] ? ajuste[r.clave].estado : '' };
  });
  filas.sort(function (a, b) { return Math.abs(b.dv) - Math.abs(a.dv); });
  return { actualizado: Utilities.formatDate(new Date(), TZ, 'dd/MM HH:mm'), filas: filas };
}

/** Grupo de avance en pesos: dónde está cada artículo en el camino hasta el ajuste. */
function grupoAvance_(r, ajuste) {
  if (r.estado === 'PENDIENTE') return 'PENDIENTE';
  if (r.estado === 'OK') return 'OK';
  if (r.estado === 'APROBADO') return ajuste[r.clave] && ajuste[r.clave].estado === 'AJUSTADO' ? 'AJUSTADO' : 'APROBADO';
  if (r.estado === 'JUSTIFICADO' || r.estado === 'PREAPROBADO') return 'APROBACION';
  if (r.estado === 'RECHAZADO') return 'RECHAZADO';
  return 'REVISAR';
}

/** Todo lo que explica la diferencia de un artículo: conteos, justificación del líder y decisiones. */
function apiArticulo(token, clave) {
  var x = contexto_(token, 'detalle');
  var r = resultadoDe_(x.cat, x.reg, clave, x.cfg, x.exc);
  if (!puede_(x.u, r.grupo)) throw new Error('No tenés acceso a este artículo.');
  var g = r.grupo, e = r.evaluacion, j = r.justificacion;
  var motivoTexto = {};
  datos_(HOJAS.MOTIVOS).forEach(function (f) { motivoTexto[f[0]] = f[1]; });
  var stockLotes = {};
  leerStockSap_().forEach(function (f) {
    if (f.almacen !== g.a || f.material !== g.m) return;
    var cant = f[CAMPO_ESTADO[g.e] || 'libre'];
    if (cant) stockLotes[f.lote] = (stockLotes[f.lote] || 0) + cant;
  });
  var contadoLotes = {};
  (x.reg.porClave[clave] || []).filter(function (c) { return c.ronda === r.ronda; }).forEach(function (c) {
    contadoLotes[c.lote] = (contadoLotes[c.lote] || 0) + c.cantidad;
  });
  var lotes = Object.keys(stockLotes).concat(Object.keys(contadoLotes).filter(function (l) { return !(l in stockLotes); }))
    .map(function (l) { return { lote: l, sap: stockLotes[l] || 0, contado: contadoLotes[l] || 0 }; });
  return {
    clave: clave, almacen: g.a, material: g.m, descripcion: g.d, umb: g.u, estadoStock: g.e, clase: g.c, area: g.ar,
    estado: r.estado, ronda: r.ronda, cantidadSap: sapDe_(r), cantidadFisica: r.cantidadFisica, precio: g.p,
    diferencia: e ? e.diferencia : 0, diferenciaPct: e ? e.diferenciaPct : 0, diferenciaValor: e ? e.diferenciaValor : 0,
    regla: e ? e.regla : '', tolerancia: e ? e.tolerancia : 0, lotes: lotes,
    justificacion: j ? { motivo: j.motivo + ' · ' + (motivoTexto[j.motivo] || ''), detalle: j.detalle, evidencia: j.evidencia || '', lider: j.lider,
      fecha: j.fecha ? Utilities.formatDate(new Date(j.fecha), TZ, 'dd/MM HH:mm') : '' } : null,
    decisiones: (r.decisiones || []).map(function (d) {
      return { decision: d.decision, aprobador: d.aprobador, comentario: d.comentario, fecha: d.fecha ? Utilities.formatDate(new Date(d.fecha), TZ, 'dd/MM HH:mm') : '' };
    }),
    marbetes: detalleMarbetes_(x, clave)
  };
}

/* ---------- Aprobaciones: solo el gerente aprueba o rechaza ---------- */

function apiAprobaciones(token) {
  var x = contexto_(token, 'aprobar');
  var u = x.u;
  var motivoTexto = {};
  datos_(HOJAS.MOTIVOS).forEach(function (f) { motivoTexto[f[0]] = f[1]; });
  var ajuste = estadoAjustePorClave_(leerParaSap_());
  var resumen = {}, todos = resultadosVisibles_(x);
  // Resumen por almacén en pesos (valor absoluto de la diferencia): lo que hay para aprobar, lo aprobado (y ajustado),
  // lo rechazado y lo que todavía no llegó (recontar, justificar, en conteo).
  todos.forEach(function (r) {
    if (!r.evaluacion || r.estado === 'PENDIENTE' || r.estado === 'OK') return;
    var a = resumen[r.grupo.a] = resumen[r.grupo.a] || { almacen: r.grupo.a, aprobar: 0, aprobado: 0, ajustado: 0, rechazado: 0, noLlego: 0,
      nAprobar: 0, nAprobado: 0, nRechazado: 0, nNoLlego: 0 };
    var v = Math.abs(r.evaluacion.diferenciaValor);
    if (r.estado === 'JUSTIFICADO' || r.estado === 'PREAPROBADO') { a.aprobar += v; a.nAprobar++; }
    else if (r.estado === 'APROBADO') { a.aprobado += v; a.nAprobado++; if (ajuste[r.clave] && ajuste[r.clave].estado === 'AJUSTADO') a.ajustado += v; }
    else if (r.estado === 'RECHAZADO') { a.rechazado += v; a.nRechazado++; }
    else { a.noLlego += v; a.nNoLlego++; }
  });
  var lista = todos.filter(function (r) {
    return ['JUSTIFICADO', 'PREAPROBADO', 'APROBADO', 'RECHAZADO'].indexOf(r.estado) >= 0;
  }).map(function (r) {
    var g = r.grupo, j = r.justificacion || { motivo: '', detalle: '', lider: '' };
    return { clave: r.clave, almacen: g.a, material: g.m, descripcion: g.d, umb: g.u, estadoStock: g.e, cantidadSap: sapDe_(r),
      cantidadFisica: r.cantidadFisica, diferencia: r.evaluacion.diferencia, diferenciaValor: r.evaluacion.diferenciaValor,
      motivo: j.motivo + ' ' + (motivoTexto[j.motivo] || ''), detalle: j.detalle, evidencia: j.evidencia || '', lider: j.lider,
      informe: /^INFORME DEL ANALISTA/.test(String(j.detalle)), conteos: conteosPorRonda_(x.reg, r.clave),
      ajuste: ajuste[r.clave] ? ajuste[r.clave].estado : '',
      estado: r.estado, decisiones: (r.decisiones || []).map(function (d) { return d.decision + ' · ' + d.aprobador + (d.comentario ? ': ' + d.comentario : ''); }) };
  });
  lista.sort(function (a, b) { return (b.informe ? 1 : 0) - (a.informe ? 1 : 0) || Math.abs(b.diferenciaValor) - Math.abs(a.diferenciaValor); });
  return { habilitadas: x.cfg.aprobacionesHabilitadas, rol: u.rol, lista: lista,
    resumen: Object.keys(resumen).sort().map(function (k) { return resumen[k]; }) };
}

/** datos: {claves, decision: PREAPROBADO | APROBADO | RECHAZADO, comentario} */
function apiAprobar(token, datos) {
  var u = sesion_(token);
  // Solo el gerente aprueba o rechaza. Las pre-aprobaciones que ya existen quedan como antecedente.
  if (!tienePermiso_(u, 'aprobar')) throw new Error('Solo el gerente aprueba o rechaza.');
  if (['APROBADO', 'RECHAZADO'].indexOf(datos.decision) < 0) throw new Error('Decisión inválida.');
  if (datos.decision === 'RECHAZADO' && !datos.comentario) throw new Error('Para rechazar escribí un comentario.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var x = contexto_(token);
    if (!x.cfg.aprobacionesHabilitadas) throw new Error('Las aprobaciones todavía no están habilitadas (Config).');
    var filas = [], cambiados = [];
    (datos.claves || []).forEach(function (k) {
      var r = resultadoDe_(x.cat, x.reg, k, x.cfg, x.exc);
      if (!puede_(u, r.grupo)) return;
      var validos = ['JUSTIFICADO', 'PREAPROBADO', 'APROBADO', 'RECHAZADO'];
      if (validos.indexOf(r.estado) < 0) return;
      if (r.ajustado) return; // ya se ajustó en SAP: otra decisión duplicaría el ajuste
      var g = r.grupo;
      filas.push([nuevoId_('A'), ahora_(), g.a, g.m, r.evaluacion.diferenciaValor, u.nombre, u.areaTexto || u.area, datos.decision,
        datos.comentario || '', g.e, u.rol]);
      (x.reg.decisiones[k] = x.reg.decisiones[k] || []).push({ fecha: Date.now() + 1, decision: datos.decision, aprobador: u.nombre, comentario: datos.comentario || '' });
      cambiados.push(k);
    });
    var lineas = 0;
    if (filas.length) {
      var h = hoja_(HOJAS.APROBACIONES);
      var ini = h.getLastRow() + 1;
      h.getRange(ini, 4, filas.length, 1).setNumberFormat('@');
      h.getRange(ini, 1, filas.length, 11).setValues(filas);
      var nuevos = cambiados.map(function (k) { return resultadoDe_(x.cat, x.reg, k, x.cfg, x.exc); });
      actualizarResultados_(nuevos);
      // Lo aprobado pasa a Para SAP con el formato de zmm_inventario_proc.
      if (datos.decision === 'APROBADO') lineas = agregarParaSap_(x, nuevos.filter(function (r) { return r.estado === 'APROBADO'; }), u);
    }
    return { registradas: filas.length, lineasSap: lineas };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Impresión ---------- */

/** Formularios pre-cargados (código, descripción, UMB, lote, cantidad vacía). clases: ['A','B'] ... */
function apiFormularios(token, almacen, clases, copias) {
  var x = contexto_(token, 'imprimir');
  copias = Math.max(1, Math.min(5, Number(copias) || 1));
  var out = [];
  resultadosVisibles_(x, almacen).filter(function (r) { return !r.grupo.fueraSap && clases.indexOf(r.grupo.c) >= 0; })
    .sort(function (a, b) { return a.grupo.o - b.grupo.o; })
    .forEach(function (r) {
      var g = r.grupo;
      (g.l.length ? g.l : ['']).forEach(function (lote) {
        for (var i = 0; i < copias; i++) out.push({ almacen: g.a, almacenDesc: x.cat.descAlmacen[g.a] || '', material: g.m, descripcion: g.d,
          umb: g.u, lote: lote, estado: g.e, clase: g.c, prioridad: g.o });
      });
    });
  return out;
}

/** Marbetes generados por la app, para imprimir con la cantidad registrada. */
function apiMarbetes(token, almacen, soloNoImpresos) {
  var x = contexto_(token, 'imprimir');
  return Object.keys(x.reg.marbetes).map(function (n) { return x.reg.marbetes[n]; }).filter(function (m) {
    if (m.almacen !== almacen || m.anulado || (soloNoImpresos && m.impreso)) return false;
    return puede_(x.u, grupoDe_(x.cat, claveResultado_(m.almacen, m.material, m.estado)));
  }).map(function (m) {
    var info = x.cat.materiales[m.material] || {};
    return { numero: m.numero, almacen: m.almacen, material: m.material, descripcion: info.d || m.descripcion || '', lote: m.lote,
      tipoLote: m.tipoLote, estado: m.estado, cantidad: m.cantidad, umb: m.umb || info.u || '', ronda: m.ronda, nombre: m.nombre || m.legajo,
      fecha: m.fecha ? Utilities.formatDate(new Date(m.fecha), TZ, 'yyyyMMdd') : '' };
  }).sort(function (a, b) { return a.numero < b.numero ? -1 : 1; });
}

function apiMarcarImpresos(token, numeros) {
  var x = contexto_(token, 'imprimir');
  var h = hoja_(HOJAS.REGISTRO);
  var fecha = ahora_();
  (numeros || []).forEach(function (n) {
    var m = x.reg.marbetes[String(n)];
    if (m) h.getRange(m.fila, C_REG.impreso + 1).setValue(fecha);
  });
  return (numeros || []).length;
}

/* ---------- Para SAP: líneas para zmm_inventario_proc ---------- */

/** Stock SAP por lote de un artículo (en su estado de stock). */
function stockPorLote_(stock, g) {
  var m = {};
  stock.forEach(function (f) {
    if (f.almacen !== g.a || f.material !== g.m) return;
    var cant = f[CAMPO_ESTADO[g.e] || 'libre'];
    if (cant) m[f.lote] = (m[f.lote] || 0) + cant;
  });
  return m;
}

/**
 * Líneas de un artículo aprobado con el formato de zmm_inventario_proc: cantidad contada por lote (por pedido, posición
 * y lote en los almacenes con pedido). Lotes de SAP no encontrados van con Cero = X y la cantidad vacía.
 * Quedan para REVISAR: lote de otro almacén, sin lote, Trans./Trasl., Devolución o Tipo Stock sin código en Config.
 */
function lineasParaSap_(cfg, reg, r, stockLotes, aprobo, fechaAprob) {
  var g = r.grupo;
  var conPedido = cfg.almacenesConPedido.indexOf(g.a) >= 0;
  var ronda = (reg.porClave[r.clave] || []).filter(function (c) { return c.ronda === r.ronda; });
  var grupos = {}, orden = [];
  var agregar = function (pedido, posicion, lote, cant, tipoLote) {
    var k = pedido + '|' + posicion + '|' + lote;
    if (!grupos[k]) { grupos[k] = { pedido: pedido, posicion: posicion, lote: lote, cantidad: 0, tipoLote: tipoLote }; orden.push(k); }
    grupos[k].cantidad += num_(cant);
    if (tipoLote && tipoLote !== 'SAP') grupos[k].tipoLote = tipoLote;
  };
  ronda.forEach(function (c) { agregar(conPedido ? c.pedido || '' : '', conPedido ? c.posicion || '' : '', c.lote || '', c.cantidad, c.tipoLote); });
  var contados = {};
  orden.forEach(function (k) { contados[grupos[k].lote] = true; });
  Object.keys(stockLotes).forEach(function (l) { if (!contados[l]) agregar('', '', l, 0, 'SAP'); });
  var tipoStock = cfg.tipoStock[g.e];
  var sapUsado = {};
  return orden.map(function (k) {
    var x = grupos[k];
    var cant = Math.round(x.cantidad * 1e6) / 1e6;
    var sap = sapUsado[x.lote] ? 0 : (stockLotes[x.lote] || 0);
    sapUsado[x.lote] = true;
    var obs = x.tipoLote === 'OTRO_ALMACEN' ? 'Lote de otro almacén: hacer el traslado antes de ajustar'
      : x.tipoLote === 'SIN_LOTE' ? 'Contado sin lote: definir el lote y trasladar'
      : g.e === 'Traslado' ? 'Trans./Trasl.: regularizar con el movimiento de traslado'
      : g.e === 'Devolución' ? 'Devolución: pasar a libre o bloqueado antes de ajustar'
      : !tipoStock ? 'Falta el código de Tipo Stock ' + g.e + ' en Config'
      : conPedido && (!x.pedido || !x.posicion) ? 'Falta pedido o posición' : '';
    return [nuevoId_('S') + orden.indexOf(k), obs ? 'REVISAR' : 'PENDIENTE', conPedido ? 2 : 3, g.a, x.pedido, x.posicion, g.m, x.lote,
      tipoStock ? Number(tipoStock) || tipoStock : '', cant > 0 ? cant : '', String(g.u || '').toUpperCase(), cant > 0 ? '' : 'X',
      cfg.fechaAjusteSap, cfg.textoAjusteSap, Math.round((cant - sap) * 1e6) / 1e6, Math.round((cant - sap) * (g.p || 0) * 100) / 100,
      aprobo, fechaAprob, '', g.e, obs];
  });
}

function escribirParaSap_(filas) {
  if (!filas.length) return;
  var ss = ss_();
  var h = ss.getSheetByName(HOJAS.PARA_SAP);
  var enc = ENCABEZADOS[HOJAS.PARA_SAP];
  if (!h) {
    h = ss.insertSheet(HOJAS.PARA_SAP);
    h.getRange(1, 1, 1, enc.length).setValues([enc]).setFontWeight('bold').setBackground('#1F3864').setFontColor('#FFFFFF');
    h.setFrozenRows(1);
  }
  var ini = h.getLastRow() + 1;
  if (h.getMaxRows() < ini + filas.length) h.insertRowsAfter(h.getMaxRows(), ini + filas.length - h.getMaxRows());
  h.getRange(ini, C_PSAP.pedido + 1, filas.length, 4).setNumberFormat('@');
  h.getRange(ini, C_PSAP.fecha + 1, filas.length, 1).setNumberFormat('@');
  h.getRange(ini, C_PSAP.doc + 1, filas.length, 1).setNumberFormat('@');
  h.getRange(ini, 1, filas.length, enc.length).setValues(filas);
}

/** Lee Para SAP. Devuelve [] si la pestaña no existe. */
function leerParaSap_() {
  var h = ss_().getSheetByName(HOJAS.PARA_SAP);
  if (!h || h.getLastRow() < 2) return [];
  return h.getRange(2, 1, h.getLastRow() - 1, ENCABEZADOS[HOJAS.PARA_SAP].length).getValues().map(function (f, i) {
    return { fila: i + 2, id: String(f[C_PSAP.id]), estado: normalizarTexto_(f[C_PSAP.estado]), opcion: num_(f[C_PSAP.opcion]) || 3,
      almacen: texto_(f[C_PSAP.almacen]), pedido: String(f[C_PSAP.pedido]).trim(), posicion: String(f[C_PSAP.posicion]).trim(),
      material: material_(f[C_PSAP.material]), lote: texto_(f[C_PSAP.lote]), tipoStock: f[C_PSAP.tipoStock], cantidad: f[C_PSAP.cantidad],
      um: String(f[C_PSAP.um]), cero: String(f[C_PSAP.cero]).trim().toUpperCase(), fecha: f[C_PSAP.fecha] instanceof Date ? fechaSap_(f[C_PSAP.fecha]) : String(f[C_PSAP.fecha]),
      texto: String(f[C_PSAP.texto]).toUpperCase(), difCantidad: num_(f[C_PSAP.difCantidad]), difValor: num_(f[C_PSAP.difValor]),
      aprobo: String(f[C_PSAP.aprobo]), fechaAprob: f[C_PSAP.fechaAprob] instanceof Date ? Utilities.formatDate(f[C_PSAP.fechaAprob], TZ, 'dd/MM HH:mm') : String(f[C_PSAP.fechaAprob]),
      doc: String(f[C_PSAP.doc]), estadoStock: String(f[C_PSAP.estadoStock] || 'Libre'), obs: String(f[C_PSAP.obs]) };
  }).filter(function (l) { return l.id && l.material; });
}

/** Estado de ajuste por artículo según Para SAP: AJUSTADO si todas sus líneas vigentes están ajustadas. */
function estadoAjustePorClave_(lineas) {
  var m = {};
  lineas.forEach(function (l) {
    if (l.estado === 'ANULADO') return;
    var k = claveResultado_(l.almacen, l.material, l.estadoStock);
    var e = m[k] = m[k] || { ajustado: 0, pendiente: 0, docs: {} };
    if (l.estado === 'AJUSTADO') { e.ajustado++; if (l.doc) e.docs[l.doc] = true; } else e.pendiente++;
  });
  Object.keys(m).forEach(function (k) { m[k].estado = m[k].pendiente ? 'PENDIENTE' : 'AJUSTADO'; m[k].docs = Object.keys(m[k].docs); });
  return m;
}

/** Al aprobar: anula las líneas viejas sin ajustar del artículo y agrega las nuevas. */
function agregarParaSap_(x, resultados, u) {
  if (!resultados.length) return 0;
  var stock = leerStockSap_();
  var claves = {};
  resultados.forEach(function (r) { claves[r.clave] = true; });
  var h = ss_().getSheetByName(HOJAS.PARA_SAP);
  if (h) leerParaSap_().forEach(function (l) {
    if ((l.estado === 'PENDIENTE' || l.estado === 'REVISAR') && claves[claveResultado_(l.almacen, l.material, l.estadoStock)]) {
      h.getRange(l.fila, C_PSAP.estado + 1).setValue('ANULADO');
    }
  });
  var filas = [];
  resultados.forEach(function (r) {
    filas = filas.concat(lineasParaSap_(x.cfg, x.reg, r, stockPorLote_(stock, r.grupo), u.nombre, ahora_()));
  });
  escribirParaSap_(filas);
  return filas.length;
}

/** Analista: líneas de Para SAP que puede ver. */
function apiParaSap(token) {
  var x = contexto_(token, 'ajusteSap');
  var cfg = x.cfg;
  return { lineas: leerParaSap_().filter(function (l) {
    return puede_(x.u, { a: l.almacen, e: l.estadoStock });
  }), fecha: cfg.fechaAjusteSap, texto: cfg.textoAjusteSap, tipoStock: cfg.tipoStock };
}

/** Analista: marca líneas como ajustadas en SAP con el número de documento. */
function apiMarcarAjustado(token, ids, doc) {
  doc = String(doc || '').trim();
  if (!/^\d{6,12}$/.test(doc)) throw new Error('Escribí el número de documento de SAP (solo números).');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var x = contexto_(token, 'ajusteSap');
    var h = hoja_(HOJAS.PARA_SAP);
    var quiero = {};
    (ids || []).forEach(function (i) { quiero[String(i)] = true; });
    var n = 0;
    leerParaSap_().forEach(function (l) {
      if (!quiero[l.id] || l.estado !== 'PENDIENTE') return;
      h.getRange(l.fila, C_PSAP.estado + 1).setValue('AJUSTADO');
      h.getRange(l.fila, C_PSAP.doc + 1).setNumberFormat('@').setValue(doc);
      h.getRange(l.fila, C_PSAP.obs + 1).setValue('Ajustado por ' + x.u.nombre + ' ' + Utilities.formatDate(new Date(), TZ, 'dd/MM HH:mm'));
      n++;
    });
    return { marcadas: n };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Rechazos: el analista pide reconteo o arma un informe ---------- */

/** Vuelve a abrir un artículo rechazado para una ronda nueva de conteo. */
function apiReabrir(token, clave, comentario) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var x = contexto_(token, 'reabrir');
    var r = resultadoDe_(x.cat, x.reg, clave, x.cfg, x.exc);
    if (!puede_(x.u, r.grupo)) throw new Error('No tenés acceso a este artículo.');
    if (r.estado !== 'RECHAZADO') throw new Error('Solo se vuelven a contar los artículos rechazados (' + r.estado + ').');
    var g = r.grupo;
    var h = hoja_(HOJAS.APROBACIONES);
    var ini = h.getLastRow() + 1;
    h.getRange(ini, 4).setNumberFormat('@');
    h.getRange(ini, 1, 1, 11).setValues([[nuevoId_('A'), ahora_(), g.a, g.m, r.evaluacion ? r.evaluacion.diferenciaValor : 0, x.u.nombre,
      x.u.areaTexto || x.u.area, 'RECONTEO', 'Reconteo pedido por el analista (ronda ' + r.ronda + ' → ' + (r.ronda + 1) + ')' +
      (comentario ? ': ' + comentario : ''), g.e, x.u.rol]]);
    (x.reg.reaperturas[clave] = x.reg.reaperturas[clave] || []).push({ fecha: Date.now(), ronda: r.ronda });
    var nuevo = resultadoDe_(x.cat, x.reg, clave, x.cfg, x.exc);
    actualizarResultados_([nuevo]);
    return { estado: nuevo.estado, ronda: rondaParaContar_(nuevo) };
  } finally {
    lock.releaseLock();
  }
}

/** Conteos por ronda de un artículo: [{ronda, cantidad, nombres}]. */
function conteosPorRonda_(reg, clave) {
  var m = {};
  (reg.porClave[clave] || []).forEach(function (c) {
    var x = m[c.ronda] = m[c.ronda] || { ronda: c.ronda, cantidad: 0, nombres: [] };
    x.cantidad = Math.round((x.cantidad + num_(c.cantidad)) * 1e6) / 1e6;
    var nom = c.nombre || c.legajo;
    if (x.nombres.indexOf(nom) < 0) x.nombres.push(nom);
  });
  // Una ronda cerrada sin ningún marbete (no se encontró) también es un conteo: en 0.
  Object.keys((reg.cierres || {})[clave] || {}).forEach(function (k) {
    if (!m[k]) m[k] = { ronda: Number(k), cantidad: 0, nombres: ['cerrado sin encontrar'] };
  });
  return Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return m[k]; });
}
