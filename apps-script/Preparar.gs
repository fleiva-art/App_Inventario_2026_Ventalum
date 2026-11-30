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
    .addItem('Recalcular resultados', 'menuRecalcular')
    .addItem('Generar lista de ajuste SAP', 'menuGenerarAjuste')
    .addSeparator()
    .addSubMenu(ui.createMenu('Pruebas')
      .addItem('Simular conteos con datos 2025', 'menuSimular2025')
      .addItem('Borrar marbetes, cierres, justificaciones y aprobaciones', 'menuBorrarRegistros'))
    .addItem('Link de la app', 'menuLinkApp')
    .addToUi();
}

function leerStockSap_() {
  return datos_(HOJAS.STOCK, 17).filter(function (f) { return f[C_STOCK.material] && f[C_STOCK.almacen]; }).map(function (f) {
    return {
      material: material_(f[C_STOCK.material]), descripcion: f[C_STOCK.descripcion], almacen: texto_(f[C_STOCK.almacen]),
      umb: f[C_STOCK.umb], lote: texto_(f[C_STOCK.lote]), libre: f[C_STOCK.libre], valorLibre: f[C_STOCK.valorLibre],
      calidad: f[C_STOCK.calidad], valorCalidad: f[C_STOCK.valorCalidad], bloqueado: f[C_STOCK.bloqueado],
      valorBloqueado: f[C_STOCK.valorBloqueado], traslado: num_(f[C_STOCK.traslado])
    };
  });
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
    (res.enTraslado ? '\n\nAtención: ' + res.enTraslado + ' filas de la MB52 tienen stock en traslado. Deberían quedar en 0 antes del congelamiento.' : '') +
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
      'Marbete 2025 N° ' + f[0], '', '']);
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
        : l.tipoLote === 'SIN_LOTE' ? 'Contado sin lote: definir lote, trasladar y volver a generar' : '';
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
