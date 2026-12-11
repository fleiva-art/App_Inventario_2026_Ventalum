/**
 * Menú del Sheets y tareas del analista.
 */

function onOpen() {
  try {
    var props = PropertiesService.getScriptProperties();
    if (!props.getProperty('SHEET_ID')) props.setProperty('SHEET_ID', SpreadsheetApp.getActiveSpreadsheet().getId());
  } catch (e) {}
  var ui = SpreadsheetApp.getUi();
  ui.createMenu('Inventario')
    .addItem('1. Preparar inventario (objetivos)', 'menuPrepararInventario')
    .addItem('2. Actualizar stock SAP (día del inventario)', 'menuActualizarObjetivos')
    .addSeparator()
    .addItem('Importar MB52 desde Drive', 'menuImportarMb52')
    .addItem('Probar lectura de stock SAP', 'menuProbarLectura')
    .addItem('Armar planilla de asignación de materiales', 'menuArmarAsignacion')
    .addSeparator()
    .addItem('Recalcular resultados', 'menuRecalcular')
    .addItem('Generar lista de ajuste SAP', 'menuGenerarAjuste')
    .addItem('Pasar lo aprobado a "Para SAP" (zmm_inventario_proc)', 'menuParaSapAprobados')
    .addSeparator()
    .addItem('Cerrar artículos sin respuesta', 'menuCerrarSinRespuesta')
    .addItem('Activar cierre automático (cada 10 minutos)', 'menuActivarCierreAuto')
    .addSeparator()
    .addSubMenu(ui.createMenu('Pruebas')
      .addItem('Medir velocidad del servidor', 'menuMedirVelocidad')
      .addItem('Simular conteos con datos 2025', 'menuSimular2025')
      .addItem('Borrar marbetes, cierres, justificaciones y aprobaciones', 'menuBorrarRegistros'))
    .addItem('Link de la app', 'menuLinkApp')
    .addToUi();
}

/** Calcula y escribe Objetivos (un artículo por almacén + material + estado de stock). */
function construirObjetivos_() {
  asegurarEstructura_();
  var cfg = leerConfig_();
  var excepciones = leerExcepciones_();
  var stock = leerStockSap_();
  var almacenes = leerAlmacenes_();
  var conocidos = {};
  almacenes.forEach(function (a) { conocidos[a.codigo] = a; });
  var nuevos = {};
  stock.forEach(function (f) { if (!conocidos[f.almacen]) nuevos[f.almacen] = true; });
  var listaNuevos = Object.keys(nuevos);
  if (listaNuevos.length) {
    var ha = hoja_(HOJAS.ALMACENES);
    var enc = ha.getRange(1, 1, 1, ha.getLastColumn()).getValues()[0].map(normalizarTexto_);
    listaNuevos.forEach(function (a) {
      var fila = enc.map(function (e) {
        if (e.indexOf('ALMAC') === 0) return a;
        if (e.indexOf('TIPO') === 0) return 'Interno';
        if (e.indexOf('INCLUIR') === 0) return 'SI';
        if (e.indexOf('ÁREA') === 0 || e.indexOf('AREA') === 0) return 'Producción';
        return '';
      });
      ha.appendRow(fila);
      conocidos[a] = { codigo: a, incluir: true, lider: '', area: 'Producción' };
    });
  }
  var area = {};
  Object.keys(conocidos).forEach(function (a) { area[a] = conocidos[a].area; });
  var incluidos = stock.filter(function (f) { return conocidos[f.almacen].incluir; });
  var objetivos = clasificarABC_(agruparStock_(incluidos), cfg.corteA, cfg.corteB);
  objetivos.sort(function (a, b) { return a.almacen < b.almacen ? -1 : a.almacen > b.almacen ? 1 : a.prioridad - b.prioridad; });
  var filas = objetivos.map(function (o) {
    var tol = toleranciaPara_(o.clase, o.umb, cfg, excepciones[o.almacen + '|' + o.material]);
    var lotes = o.lotes.map(function (l) { return l.lote; }).filter(function (l, i, arr) { return l && arr.indexOf(l) === i; });
    return [o.almacen, o.material, o.descripcion, o.umb, o.estado, o.cantidad, o.valor, o.precio, o.pctAcumulado, o.clase,
      o.prioridad, tol, conocidos[o.almacen].lider || '', areaDeGrupo_(o.almacen, o.estado, area), lotes.join(' ')];
  });
  var h = hoja_(HOJAS.OBJETIVOS);
  h.getRange(1, 1, 1, 15).setValues([ENCABEZADOS[HOJAS.OBJETIVOS]]);
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, 15).clearContent();
  if (filas.length) {
    if (h.getMaxRows() < filas.length + 1) h.insertRowsAfter(h.getMaxRows(), filas.length + 1 - h.getMaxRows());
    h.getRange(2, 2, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 15, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 1, filas.length, 15).setValues(filas);
    h.getRange(2, 6, filas.length, 1).setNumberFormat('#,##0.###');
    h.getRange(2, 7, filas.length, 2).setNumberFormat('$#,##0');
    h.getRange(2, 9, filas.length, 1).setNumberFormat('0.0%');
    h.getRange(2, 12, filas.length, 1).setNumberFormat('0.0%');
  }
  invalidarCatalogo_();
  var porArea = {};
  filas.forEach(function (f) { porArea[f[13]] = (porArea[f[13]] || 0) + 1; });
  return { objetivos: objetivos, porArea: porArea, enTraslado: stock.filter(function (f) { return f.traslado; }).length, almacenesNuevos: listaNuevos };
}

function resumenPreparacion_(res) {
  var ab = res.objetivos.filter(function (o) { return o.clase !== 'C'; });
  var formularios = ab.reduce(function (s, o) { return s + Math.max(1, o.lotes.length); }, 0);
  return 'Artículos objetivo: ' + res.objetivos.length +
    '\nPor área: ' + Object.keys(res.porArea).map(function (a) { return a + ' ' + res.porArea[a]; }).join(' · ') +
    '\nArtículos A y B: ' + ab.length + ' (unos ' + formularios + ' formularios, ' + Math.ceil(formularios / 8) + ' hojas A4)' +
    (res.enTraslado ? '\n\n' + res.enTraslado + ' filas de la MB52 tienen stock en Trans./Trasl.: se cuentan aparte, eligiendo ese estado al entrar al almacén.' : '') +
    (res.almacenesNuevos.length ? '\n\nAlmacenes nuevos agregados (revisá su área): ' + res.almacenesNuevos.join(', ') : '');
}

function menuPrepararInventario() {
  var ui = SpreadsheetApp.getUi();
  var res = construirObjetivos_();
  recalcularTodo_();
  ui.alert('Inventario preparado', resumenPreparacion_(res), ui.ButtonSet.OK);
}

function menuActualizarObjetivos() {
  var ui = SpreadsheetApp.getUi();
  var res = construirObjetivos_();
  recalcularTodo_();
  ui.alert('Stock actualizado', 'Los marbetes ya cargados se mantienen.\n\n' + resumenPreparacion_(res), ui.ButtonSet.OK);
}

function menuRecalcular() {
  invalidarCatalogo_();
  var n = recalcularTodo_();
  SpreadsheetApp.getActive().toast(n + ' artículos recalculados', 'Inventario');
}

/**
 * Prueba de lectura de la MB52: si hay cantidades de 1.000, 20.000 y 140.000 o más, los puntos de miles se leyeron bien.
 * Si la mayor cantidad no llega a 1.000, lo más probable es que los puntos se hayan tomado como coma (24.000 → 24).
 * También cuenta lotes de 7 dígitos (perdieron el 0 inicial). No modifica nada.
 */
function pruebaLectura_(stock) {
  var campos = ['libre', 'traslado', 'calidad', 'bloqueado', 'devolucion'];
  var cant = stock.map(function (f) { return Math.max.apply(null, campos.map(function (c) { return Math.abs(f[c] || 0); })); });
  var cuenta = function (min) { return cant.filter(function (q) { return q >= min; }).length; };
  var r = { filas: stock.length, mil: cuenta(1000), veinteMil: cuenta(20000), cientoCuarentaMil: cuenta(140000),
    maxima: cant.reduce(function (m, q) { return Math.max(m, q); }, 0),
    lotes7: stock.filter(function (f) { return /^\d{7}$/.test(f.lote); }).length,
    conDecimales: cant.filter(function (q) { return Math.round(q) !== q; }).length };
  r.ok = r.filas > 0 && r.mil > 0 && r.veinteMil > 0 && r.cientoCuarentaMil > 0 && !r.lotes7;
  return r;
}

function menuProbarLectura() {
  var r = pruebaLectura_(leerStockSap_());
  var f = function (x) { return Number(x).toLocaleString('es-AR'); };
  var texto = 'Filas leídas: ' + f(r.filas) +
    '\nArtículos con 1.000 o más: ' + f(r.mil) + (r.mil ? '  ✓' : '  ✗') +
    '\nArtículos con 20.000 o más: ' + f(r.veinteMil) + (r.veinteMil ? '  ✓' : '  ✗') +
    '\nArtículos con 140.000 o más: ' + f(r.cientoCuarentaMil) + (r.cientoCuarentaMil ? '  ✓' : '  ✗') +
    '\nMayor cantidad: ' + f(r.maxima) +
    '\nCantidades con decimales: ' + f(r.conDecimales) +
    '\nLotes de 7 dígitos (sin el 0 inicial): ' + f(r.lotes7) + (r.lotes7 ? '  ✗' : '  ✓');
  var titulo;
  if (r.ok) titulo = '✓ Los números se leyeron bien';
  else if (!r.mil) {
    titulo = '✗ Ningún artículo llega a 1.000';
    texto += '\n\nEs probable que los puntos de miles se hayan tomado como coma (24.000 → 24). No actualices el stock: ' +
      'volvé a importar con Inventario > Importar MB52 desde Drive.';
  } else {
    titulo = '⚠ Revisá la lectura';
    if (!r.veinteMil || !r.cientoCuarentaMil) texto += '\n\nHay pocas cantidades grandes. Si en SAP hay artículos de 20.000 o 140.000, la importación está mal.';
    if (r.lotes7) texto += '\n\nHay lotes que perdieron el 0 inicial. Importá con Inventario > Importar MB52 desde Drive, no copiando y pegando.';
  }
  SpreadsheetApp.getUi().alert(titulo, texto, SpreadsheetApp.getUi().ButtonSet.OK);
  return r;
}

/** Menú: muestra cuántos artículos quedaron sin responder "No hay más posiciones" y los cierra si se confirma. */
function menuCerrarSinRespuesta() {
  var ui = SpreadsheetApp.getUi();
  var cfg = leerConfig_();
  if (!cfg.minutosCierreAuto) { ui.alert('Cierre automático desactivado', 'En Config, "Minutos para cierre automático" está en 0.', ui.ButtonSet.OK); return; }
  var prev = cerrarSinRespuesta_(true);
  if (!prev.candidatos) { ui.alert('No hay artículos sin responder con más de ' + cfg.minutosCierreAuto + ' minutos.'); return; }
  var porAlm = {};
  prev.lista.forEach(function (r) { porAlm[r.grupo.a] = (porAlm[r.grupo.a] || 0) + 1; });
  var resp = ui.alert('Cerrar ' + prev.candidatos + ' artículos', 'Quedaron en conteo sin responder "No hay más posiciones" ' +
    'y su último marbete tiene más de ' + cfg.minutosCierreAuto + ' minutos:\n' +
    Object.keys(porAlm).sort().map(function (a) { return a + ': ' + porAlm[a]; }).join(' · ') +
    '\n\nSe cierran con lo contado (quedan en Cierres con tipo AUTO). ¿Cerrarlos?', ui.ButtonSet.YES_NO);
  if (resp !== ui.Button.YES) return;
  var r = cerrarSinRespuesta_();
  ui.alert(r.cerrados + ' artículos cerrados.');
}

/**
 * Carga en Para SAP los artículos ya aprobados que todavía no tienen líneas (aprobados antes de esta versión).
 * Quedan PENDIENTE los que en el comentario de la aprobación dicen "PENDIENTE DE AJUSTE"; el resto, AJUSTADO
 * (se ajustaron en SAP antes de la app). El Estado se puede cambiar a mano en la pestaña.
 */
function paraSapAprobados_(soloContar) {
  var cat = catalogo_(), reg = cargarRegistros_(), cfg = leerConfig_(), exc = leerExcepciones_();
  var ya = estadoAjustePorClave_(leerParaSap_());
  var aprobados = todasLasClaves_(cat, reg).map(function (k) { return resultadoDe_(cat, reg, k, cfg, exc); })
    .filter(function (r) { return r.estado === 'APROBADO' && !ya[r.clave]; });
  var pendientes = aprobados.filter(function (r) {
    var d = r.decisiones[r.decisiones.length - 1];
    return /PENDIENTE DE AJUSTE/i.test(String(d && d.comentario || ''));
  });
  if (soloContar) return { aprobados: aprobados.length, pendientes: pendientes.length };
  var stock = leerStockSap_();
  var esPend = {};
  pendientes.forEach(function (r) { esPend[r.clave] = true; });
  var filas = [];
  aprobados.forEach(function (r) {
    var d = r.decisiones[r.decisiones.length - 1];
    lineasParaSap_(cfg, reg, r, stockPorLote_(stock, r.grupo), d.aprobador, d.fecha ? new Date(d.fecha) : '').forEach(function (f) {
      if (!esPend[r.clave]) { f[C_PSAP.estado] = 'AJUSTADO'; f[C_PSAP.obs] = 'Ajustado en SAP antes de esta versión de la app' + (f[C_PSAP.obs] ? ' · ' + f[C_PSAP.obs] : ''); }
      filas.push(f);
    });
  });
  escribirParaSap_(filas);
  return { aprobados: aprobados.length, pendientes: pendientes.length, lineas: filas.length };
}

function menuParaSapAprobados() {
  var ui = SpreadsheetApp.getUi();
  var c = paraSapAprobados_(true);
  if (!c.aprobados) { ui.alert('Todos los artículos aprobados ya están en "Para SAP".'); return; }
  var resp = ui.alert('Pasar lo aprobado a "Para SAP"', c.aprobados + ' artículos aprobados todavía no están en la pestaña.\n\n' +
    c.pendientes + ' dicen "PENDIENTE DE AJUSTE" en el comentario: quedan PENDIENTE para descargar el Excel.\n' +
    (c.aprobados - c.pendientes) + ' quedan como AJUSTADO (se ajustaron en SAP antes de la app).\n\n' +
    'Después se puede cambiar el Estado a mano. ¿Continuar?', ui.ButtonSet.YES_NO);
  if (resp !== ui.Button.YES) return;
  var r = paraSapAprobados_();
  ui.alert(r.lineas + ' líneas agregadas en "Para SAP".');
}

/** Disparador cada 10 minutos (lo instala el menú). */
function cierreAutomaticoProgramado() { cerrarSinRespuesta_(); }

function menuActivarCierreAuto() {
  var ui = SpreadsheetApp.getUi();
  var ya = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'cierreAutomaticoProgramado'; });
  if (ya) { ui.alert('El cierre automático ya está activo.'); return; }
  ScriptApp.newTrigger('cierreAutomaticoProgramado').timeBased().everyMinutes(10).create();
  ui.alert('Cierre automático activado', 'Cada 10 minutos se cierran los artículos que quedaron sin responder "No hay más posiciones". ' +
    'Para desactivarlo, en Config poné "Minutos para cierre automático" en 0.', ui.ButtonSet.OK);
}

function menuLinkApp() {
  var url = ScriptApp.getService().getUrl();
  var web = PropertiesService.getScriptProperties().getProperty('URL_WEB') || '';
  var html = HtmlService.createHtmlOutput('<div style="font-family:Arial;font-size:14px">' +
    (web ? '<p>App para celulares:<br><a href="' + web + '" target="_blank">' + web + '</a></p>' : '') +
    (url ? '<p>Servicio de Apps Script (URL para la app):<br><a href="' + url + '" target="_blank">' + url + '</a></p>'
      : '<p>Todavía no está implementada. En el editor de Apps Script: Implementar &gt; Nueva implementación &gt; App web.</p>') + '</div>')
    .setWidth(560).setHeight(200);
  SpreadsheetApp.getUi().showModalDialog(html, 'App de inventario');
}

/** Carga como marbetes de ronda 1 los conteos 2025 de la pestaña Simulación 2025. */
function menuSimular2025() {
  var ui = SpreadsheetApp.getUi();
  asegurarEstructura_();
  var sim = datos_(HOJAS.SIMULACION);
  if (!sim.length) { ui.alert('La pestaña Simulación 2025 está vacía.'); return; }
  var cat = catalogo_();
  if (!Object.keys(cat.grupos).length) { ui.alert('Primero usá "1. Preparar inventario".'); return; }
  var reg = cargarRegistros_();
  var filas = [], rechazados = 0;
  var fecha = ahora_();
  sim.forEach(function (f) {
    var alm = texto_(f[1]), mat = material_(f[2]), lote = texto_(f[3]);
    var est = String(f[4] || 'Libre');
    est = est.charAt(0).toUpperCase() + est.slice(1).toLowerCase();
    var info = cat.materiales[mat];
    if (!info) { rechazados++; return; }
    var g = grupoDe_(cat, claveResultado_(alm, mat, est));
    var tipo = tipoDeLote_(lote, g.l, lotesDeMaterial_(cat, mat));
    if (tipo === 'INVALIDO') { lote = ''; tipo = tipoDeLote_('', g.l, lotesDeMaterial_(cat, mat)); }
    var leg = String(f[6] || 'SIM');
    var n = (reg.maxPorLegajo[leg] = (reg.maxPorLegajo[leg] || 0) + 1);
    filas.push([leg + '-' + n, fecha, alm, mat, info.d, lote, tipo, est, 1, num_(f[5]), info.u, leg, 'Simulación 2025', 'SIMULACION',
      'Marbete 2025 N° ' + f[0], '', '', '']);
  });
  escribirRegistros_(filas);
  recalcularTodo_();
  ui.alert('Simulación cargada', filas.length + ' marbetes 2025 cargados como primer conteo.' +
    (rechazados ? '\n' + rechazados + ' no se cargaron porque el material no está en el listado de stock.' : '') +
    '\n\nEn la app, los artículos con faltante quedan "en conteo" hasta que el líder cierre el almacén.', ui.ButtonSet.OK);
}

function escribirRegistros_(filas) {
  if (!filas.length) return;
  var h = hoja_(HOJAS.REGISTRO);
  var inicio = h.getLastRow() + 1;
  if (h.getMaxRows() < inicio + filas.length) h.insertRowsAfter(h.getMaxRows(), inicio + filas.length - h.getMaxRows());
  h.getRange(inicio, 1, filas.length, 1).setNumberFormat('@');
  h.getRange(inicio, 4, filas.length, 1).setNumberFormat('@');
  h.getRange(inicio, 6, filas.length, 1).setNumberFormat('@');
  h.getRange(inicio, 12, filas.length, 1).setNumberFormat('@');
  // Columnas nuevas (Cargó, Pedido, Posición): se agrega el encabezado si la pestaña es anterior.
  var enc = ENCABEZADOS[HOJAS.REGISTRO];
  if (filas[0].length > C_REG.alerta + 1 && String(h.getRange(1, C_REG.cargoLegajo + 1).getValue()) !== enc[C_REG.cargoLegajo]) {
    h.getRange(1, C_REG.cargoLegajo + 1, 1, enc.length - C_REG.cargoLegajo).setValues([enc.slice(C_REG.cargoLegajo)])
      .setFontWeight('bold').setBackground('#1F3864').setFontColor('#FFFFFF');
  }
  if (filas[0].length > C_REG.cargoLegajo) {
    h.getRange(inicio, C_REG.cargoLegajo + 1, filas.length, 1).setNumberFormat('@');
    h.getRange(inicio, C_REG.pedido + 1, filas.length, 2).setNumberFormat('@');
  }
  h.getRange(inicio, 1, filas.length, filas[0].length).setValues(filas);
}

function menuBorrarRegistros() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.alert('Borrar registros', 'Se borran Registro de marbetes, Cierres, Justificaciones, Aprobaciones y Ajuste SAP. ¿Seguir?', ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;
  asegurarEstructura_();
  [HOJAS.REGISTRO, HOJAS.CIERRES, HOJAS.JUSTIFICACIONES, HOJAS.APROBACIONES, HOJAS.AJUSTE].forEach(function (n) {
    var h = hoja_(n);
    if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, h.getLastColumn()).clearContent();
  });
  recalcularTodo_();
  ui.alert('Registros borrados.');
}

/**
 * Lista para cargar en SAP con la MI10: cantidad física por lote (última ronda) de cada artículo aprobado.
 * Se arma en grupos de hasta N líneas (un documento MI10 por grupo), separados por almacén, estado de stock
 * y tipo: CANTIDAD (cantidad mayor a 0) o CERO (recuento cero, que usa otro script).
 * Las líneas con lote de otro almacén o sin lote quedan en el grupo REVISAR: primero hay que hacer el traslado.
 */
function menuGenerarAjuste() {
  asegurarEstructura_();
  var cat = catalogo_(), reg = cargarRegistros_(), cfg = leerConfig_(), exc = leerExcepciones_();
  var proveedores = {};
  leerAlmacenes_().forEach(function (a) { if (normalizarTexto_(a.tipo) === 'PROVEEDOR') proveedores[a.codigo] = true; });
  var lineas = [], noAprobados = 0;
  todasLasClaves_(cat, reg).forEach(function (k) {
    var r = resultadoDe_(cat, reg, k, cfg, exc);
    if (['JUSTIFICAR', 'JUSTIFICADO', 'PREAPROBADO', 'RECHAZADO'].indexOf(r.estado) >= 0) noAprobados++;
    var ajustar = r.estado === 'APROBADO' || (cfg.ajustarDentroTolerancia && r.estado === 'OK' && r.evaluacion && r.evaluacion.diferencia !== 0);
    if (!ajustar) return;
    var g = r.grupo, prov = proveedores[g.a];
    var ronda = (reg.porClave[k] || []).filter(function (c) { return c.ronda === r.ronda; });
    repartirPorLote_(g.l, ronda).forEach(function (l) {
      var msg = l.tipoLote === 'OTRO_ALMACEN' ? 'Lote de otro almacén: hacer el traslado y volver a generar'
        : l.tipoLote === 'SIN_LOTE' ? 'Contado sin lote: definir lote, trasladar y volver a generar'
        // La MI10 ajusta libre, calidad y bloqueado. El stock en tránsito y el de devolución se regularizan con su movimiento.
        : g.e === 'Traslado' ? 'Trans./Trasl.: regularizar con el movimiento de traslado (no va por MI10)'
        : g.e === 'Devolución' ? 'Devolución: pasar a libre o bloqueado y volver a generar (no va por MI10)' : '';
      lineas.push({ almacen: g.a, estado: g.e, material: g.m, lote: l.lote, cantidad: l.cantidad, umb: g.u, prov: prov, msg: msg,
        tipo: msg ? 'REVISAR' : (l.cantidad > 0 ? 'CANTIDAD' : 'CERO') });
    });
  });
  lineas.sort(function (a, b) {
    var ka = [a.tipo === 'REVISAR' ? 'Z' : 'A', a.almacen, a.estado, a.tipo, a.material, a.lote].join('|');
    var kb = [b.tipo === 'REVISAR' ? 'Z' : 'A', b.almacen, b.estado, b.tipo, b.material, b.lote].join('|');
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  var contador = {}, enGrupo = {}, filas = [];
  lineas.forEach(function (l) {
    var grupo = 'REVISAR';
    if (l.tipo !== 'REVISAR') {
      var base = l.almacen + '-' + l.estado.charAt(0) + '-' + (l.tipo === 'CERO' ? '0' : 'C');
      var n = enGrupo[base] || 0;
      if (n % cfg.lineasPorDocumento === 0) contador[base] = (contador[base] || 0) + 1;
      enGrupo[base] = n + 1;
      grupo = base + '-' + String(contador[base]).padStart(2, '0');
    }
    filas.push([grupo, l.tipo, cfg.centro, l.prov ? '' : l.almacen, l.estado, l.material, l.lote, l.cantidad, l.umb,
      l.prov ? 'O' : '', l.prov ? l.almacen : '', '', l.tipo === 'REVISAR' ? 'REVISAR' : 'PENDIENTE', l.msg]);
  });
  var h = hoja_(HOJAS.AJUSTE);
  var ancho = ENCABEZADOS[HOJAS.AJUSTE].length;
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, Math.max(ancho, h.getLastColumn())).clearContent();
  if (filas.length) {
    h.getRange(2, 6, filas.length, 2).setNumberFormat('@');
    h.getRange(2, 1, filas.length, ancho).setValues(filas);
  }
  var grupos = {};
  filas.forEach(function (f) { if (f[0] !== 'REVISAR') grupos[f[0]] = true; });
  var revisar = filas.filter(function (f) { return f[0] === 'REVISAR'; }).length;
  SpreadsheetApp.getUi().alert('Ajuste SAP',
    filas.length + ' líneas en ' + Object.keys(grupos).length + ' documentos MI10 (hasta ' + cfg.lineasPorDocumento + ' líneas cada uno).' +
    '\nCon cantidad: ' + filas.filter(function (f) { return f[1] === 'CANTIDAD'; }).length +
    ' · Recuento cero: ' + filas.filter(function (f) { return f[1] === 'CERO'; }).length +
    (revisar ? '\nPara revisar antes (traslados): ' + revisar : '') +
    (noAprobados ? '\n\nAtención: ' + noAprobados + ' artículos con diferencia todavía no están aprobados y no se incluyeron.' : ''),
    SpreadsheetApp.getUi().ButtonSet.OK);
}

/** Importa una MB52 de Drive (el .xls que exporta SAP, un .txt o una planilla de Google) en la pestaña Stock SAP. */
function menuImportarMb52() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Importar MB52', 'Pegá el link de Drive del archivo de la MB52 (el .xls que exporta SAP):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var m = String(r.getResponseText()).match(/[-\w]{25,}/);
  if (!m) { ui.alert('No reconozco el link. Copialo desde Drive con "Compartir > Copiar vínculo".'); return; }
  var archivo = DriveApp.getFileById(m[0]);
  var filas;
  if (archivo.getMimeType() === MimeType.GOOGLE_SHEETS) {
    filas = mb52DesdeMatriz_(SpreadsheetApp.openById(m[0]).getSheets()[0].getDataRange().getDisplayValues());
  } else {
    var bytes = archivo.getBlob().getBytes();
    if (bytes.length > 1 && (bytes[0] & 255) === 80 && (bytes[1] & 255) === 75) {
      ui.alert('Ese archivo es un Excel (.xlsx). Usá el .xls que exporta SAP directamente, o abrilo en Google Sheets y pegá el link de esa planilla.');
      return;
    }
    var utf16 = bytes.length > 1 && (bytes[0] & 255) === 255 && (bytes[1] & 255) === 254;
    filas = parsearMb52_(archivo.getBlob().getDataAsString(utf16 ? 'UTF-16LE' : 'UTF-8'));
  }
  if (!filas.length) { ui.alert('No encontré filas de stock en el archivo.'); return; }
  var h = hoja_(HOJAS.STOCK);
  h.clearContents();
  if (h.getMaxRows() < filas.length + 1) h.insertRowsAfter(h.getMaxRows(), filas.length + 1 - h.getMaxRows());
  h.getRange(1, 1, 1, ENCABEZADO_STOCK.length).setValues([ENCABEZADO_STOCK]).setFontWeight('bold');
  h.getRange(2, 1, filas.length, 6).setNumberFormat('@');
  h.getRange(2, 1, filas.length, ENCABEZADO_STOCK.length).setValues(filas);
  invalidarCatalogo_();
  var almacenes = {};
  filas.forEach(function (f) { almacenes[f[3]] = true; });
  ui.alert('MB52 importada', filas.length + ' filas de ' + Object.keys(almacenes).length + ' almacenes (' + archivo.getName() + ').' +
    '\n\nSiguiente paso: Inventario > 1. Preparar inventario (o 2. Actualizar stock SAP si ya hay conteos).', ui.ButtonSet.OK);
}

/**
 * Arma la pestaña Asignación de materiales con todos los artículos objetivo, para completar el legajo del líder.
 * Conserva las asignaciones que ya estaban cargadas. Un artículo sin líder lo ven todos los líderes del almacén.
 */
function menuArmarAsignacion() {
  var ss = ss_();
  var h = ss.getSheetByName(HOJAS.ASIGNACION) || ss.insertSheet(HOJAS.ASIGNACION);
  var enc = ['Almacén', 'Material', 'Descripción', 'Clase', 'Valor SAP ($)', 'Líder (legajo)', 'Nombre del líder'];
  var previas = {};
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, 6).getValues().forEach(function (f) {
    if (f[0] && f[1] && String(f[5]).trim()) previas[texto_(f[0]) + '|' + material_(f[1])] = String(f[5]).trim();
  });
  var porArticulo = {};
  datos_(HOJAS.OBJETIVOS, 15).forEach(function (f) {
    if (!f[C_OBJ.almacen]) return;
    var k = texto_(f[C_OBJ.almacen]) + '|' + material_(f[C_OBJ.material]);
    var a = porArticulo[k] = porArticulo[k] || { alm: texto_(f[C_OBJ.almacen]), mat: material_(f[C_OBJ.material]), d: f[C_OBJ.descripcion],
      c: f[C_OBJ.clase], v: 0, o: num_(f[C_OBJ.prioridad]) || 99999 };
    a.v += num_(f[C_OBJ.valor]);
    if (f[C_OBJ.clase] < a.c) a.c = f[C_OBJ.clase];
    a.o = Math.min(a.o, num_(f[C_OBJ.prioridad]) || 99999);
  });
  var lista = Object.keys(porArticulo).map(function (k) { return porArticulo[k]; });
  if (!lista.length) { SpreadsheetApp.getUi().alert('Primero usá "1. Preparar inventario".'); return; }
  lista.sort(function (a, b) { return a.alm < b.alm ? -1 : a.alm > b.alm ? 1 : a.o - b.o; });
  var filas = lista.map(function (a, i) {
    return [a.alm, a.mat, a.d, a.c, a.v, previas[a.alm + '|' + a.mat] || '', '=IFERROR(VLOOKUP(F' + (i + 2) + ',Usuarios!A:B,2,FALSE),"")'];
  });
  h.clearContents();
  if (h.getMaxRows() < filas.length + 1) h.insertRowsAfter(h.getMaxRows(), filas.length + 1 - h.getMaxRows());
  h.getRange(1, 1, 1, enc.length).setValues([enc]).setFontWeight('bold').setBackground('#1F3864').setFontColor('#FFFFFF');
  h.setFrozenRows(1);
  h.getRange(2, 1, filas.length, 2).setNumberFormat('@');
  h.getRange(2, 6, filas.length, 1).setNumberFormat('@').setBackground('#FFF9C4');
  h.getRange(2, 5, filas.length, 1).setNumberFormat('$#,##0');
  h.getRange(2, 1, filas.length, enc.length).setValues(filas);
  if (!h.getFilter()) h.getRange(1, 1, filas.length + 1, enc.length).createFilter();
  invalidarCatalogo_();
  SpreadsheetApp.getUi().alert('Asignación de materiales', filas.length + ' artículos listados. ' + Object.keys(previas).length +
    ' asignaciones anteriores conservadas.\n\nCompletá la columna "Líder (legajo)" (amarilla). Podés poner varios legajos separados por coma. ' +
    'Los artículos sin líder los ven todos los líderes del almacén.\n\nDespués de completar: Inventario > Recalcular resultados.',
    SpreadsheetApp.getUi().ButtonSet.OK);
}

/**
 * Mide cuánto tarda el servidor: lectura de datos y una carga de prueba de 30 marbetes que después se borra.
 * Con el tiempo que el servidor queda bloqueado por marbete se estima cuántos marbetes por minuto soporta.
 */
function menuMedirVelocidad() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.alert('Medir velocidad', 'Se cargan 30 marbetes de prueba (origen PRUEBA) y después se borran solos. Tarda 1 a 2 minutos. ¿Seguir?', ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;
  var medir = function (f) { var t = Date.now(); f(); return Date.now() - t; };
  var tCat = medir(function () { invalidarCatalogo_(); catalogo_(); });
  var tCatCache = medir(function () { catalogo_(); });
  var tReg = medir(function () { cargarRegistros_(); });
  var cat = catalogo_();
  var token = 'prueba-' + Date.now();
  CacheService.getScriptCache().put('s_' + token, JSON.stringify({ legajo: 'PRUEBA', nombre: 'Prueba de velocidad', rol: 'ANALISTA', area: '',
    almacenes: [], permisos: ROLES.ANALISTA }), 600);
  var claves = Object.keys(cat.grupos).filter(function (k) { return cat.grupos[k].c === 'A'; }).slice(0, 30);
  var tiempos = [], prefijo = 'PRUEBA' + Date.now() + '-';
  claves.forEach(function (k, i) {
    var g = cat.grupos[k];
    var t = Date.now();
    apiRegistrar(token, [{ numero: prefijo + i, almacen: g.a, material: g.m, lote: g.l[0] || '', estado: g.e, cantidad: 1, origen: 'PRUEBA' }]);
    tiempos.push(Date.now() - t);
  });
  var recientes = JSON.parse(CacheService.getScriptCache().get('tiempos') || '[]').slice(-claves.length);
  var bloqueo = recientes.reduce(function (s, x) { return s + x[3]; }, 0) / Math.max(1, recientes.length);
  // Borrar los marbetes de prueba
  var h = hoja_(HOJAS.REGISTRO);
  var nums = h.getRange(2, 1, Math.max(h.getLastRow() - 1, 1), 1).getValues();
  for (var i = nums.length - 1; i >= 0; i--) if (String(nums[i][0]).indexOf(prefijo) === 0) h.deleteRow(i + 2);
  recalcularTodo_();
  var prom = tiempos.reduce(function (s, x) { return s + x; }, 0) / Math.max(1, tiempos.length);
  var porMinuto = Math.floor(60000 / Math.max(bloqueo, 1));
  var reales = JSON.parse(CacheService.getScriptCache().get('tiempos') || '[]').filter(function (x) { return x[4] > 0 && x[0] < Date.now() - 1000; });
  ui.alert('Velocidad del servidor',
    'Catálogo (MB52 y objetivos): ' + tCat + ' ms la primera vez, ' + tCatCache + ' ms desde la memoria.' +
    '\nLectura de registros: ' + tReg + ' ms.' +
    '\n\nGuardar un marbete: ' + Math.round(prom) + ' ms en promedio (30 pruebas).' +
    '\nTiempo en que el servidor queda bloqueado por envío: ' + Math.round(bloqueo) + ' ms.' +
    '\nCapacidad estimada: unos ' + porMinuto + ' envíos por minuto entre todos los celulares (cada envío lleva hasta 15 marbetes).' +
    '\n\nRegla práctica: con 40 celulares que guardan un marbete cada 30 segundos hacen falta unos 80 envíos por minuto.' +
    (reales.length ? '\n\nÚltimos ' + reales.length + ' envíos reales: ' + Math.round(reales.reduce(function (s, x) { return s + x[1]; }, 0) / reales.length) + ' ms en promedio.' : ''),
    ui.ButtonSet.OK);
}
