/**
 * Menú del Sheets y tareas del analista: preparar inventario, simular, generar ajuste SAP.
 */

function onOpen() {
  try {
    var props = PropertiesService.getScriptProperties();
    if (!props.getProperty('SHEET_ID')) props.setProperty('SHEET_ID', SpreadsheetApp.getActiveSpreadsheet().getId());
  } catch (e) {}
  SpreadsheetApp.getUi().createMenu('Inventario')
    .addItem('1. Preparar inventario (objetivos y marbetes)', 'menuPrepararInventario')
    .addItem('2. Actualizar stock SAP sin cambiar marbetes', 'menuActualizarObjetivos')
    .addSeparator()
    .addItem('Recalcular resultados', 'menuRecalcular')
    .addItem('Generar lista de ajuste SAP', 'menuGenerarAjuste')
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu('Pruebas')
      .addItem('Simular conteos con datos 2025', 'menuSimular2025')
      .addItem('Borrar conteos, justificaciones y aprobaciones', 'menuBorrarRegistros'))
    .addItem('Link de la app', 'menuLinkApp')
    .addToUi();
}

function leerStockSap_() {
  return datos_(HOJAS.STOCK).filter(function (f) { return f[C_STOCK.material] && f[C_STOCK.almacen]; }).map(function (f) {
    return {
      material: texto_(f[C_STOCK.material]), descripcion: f[C_STOCK.descripcion], almacen: texto_(f[C_STOCK.almacen]),
      umb: f[C_STOCK.umb], lote: texto_(f[C_STOCK.lote]), libre: f[C_STOCK.libre], valorLibre: f[C_STOCK.valorLibre],
      calidad: f[C_STOCK.calidad], valorCalidad: f[C_STOCK.valorCalidad], bloqueado: f[C_STOCK.bloqueado],
      valorBloqueado: f[C_STOCK.valorBloqueado], traslado: num_(f[C_STOCK.traslado])
    };
  });
}

/** Calcula y escribe Objetivos. Devuelve la lista de objetivos con sus lotes. */
function construirObjetivos_() {
  var cfg = leerConfig_();
  var excepciones = leerExcepciones_();
  var stock = leerStockSap_();
  var almacenes = leerAlmacenes_();
  var conocidos = {};
  almacenes.forEach(function (a) { conocidos[a.codigo] = a; });

  // Almacenes nuevos que aparecen en la MB52 se agregan a la pestaña Almacenes.
  var nuevos = {};
  stock.forEach(function (f) { if (!conocidos[f.almacen]) nuevos[f.almacen] = true; });
  var listaNuevos = Object.keys(nuevos);
  if (listaNuevos.length) {
    var ha = hoja_(HOJAS.ALMACENES);
    ha.getRange(ha.getLastRow() + 1, 1, listaNuevos.length, 6)
      .setValues(listaNuevos.map(function (a) { return [a, '', '', 'Interno', '', 'SI']; }));
    listaNuevos.forEach(function (a) { conocidos[a] = { codigo: a, incluir: true, lider: '' }; });
  }

  var incluidos = stock.filter(function (f) { return conocidos[f.almacen].incluir; });
  var objetivos = clasificarABC_(agruparStock_(incluidos), cfg.corteA, cfg.corteB);
  objetivos.sort(function (a, b) {
    return a.almacen < b.almacen ? -1 : a.almacen > b.almacen ? 1 : a.prioridad - b.prioridad;
  });

  var filas = objetivos.map(function (o) {
    var tol = toleranciaPara_(o.clase, o.umb, cfg, excepcionPara_(excepciones, o.almacen, o.material));
    return [o.almacen, o.material, o.descripcion, o.umb, o.estado, o.cantidad, o.valor, o.precio, o.pctAcumulado,
      o.clase, o.prioridad, tol, conocidos[o.almacen].lider || ''];
  });
  var h = hoja_(HOJAS.OBJETIVOS);
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, 13).clearContent();
  if (filas.length) {
    if (h.getMaxRows() < filas.length + 1) h.insertRowsAfter(h.getMaxRows(), filas.length + 1 - h.getMaxRows());
    h.getRange(2, 2, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 1, filas.length, 13).setValues(filas);
    h.getRange(2, 6, filas.length, 1).setNumberFormat('#,##0.###');
    h.getRange(2, 7, filas.length, 2).setNumberFormat('$#,##0');
    h.getRange(2, 9, filas.length, 1).setNumberFormat('0.0%');
    h.getRange(2, 12, filas.length, 1).setNumberFormat('0.0%');
  }
  var enTraslado = stock.filter(function (f) { return f.traslado; }).length;
  return { objetivos: objetivos, enTraslado: enTraslado, almacenesNuevos: listaNuevos };
}

function menuPrepararInventario() {
  var ui = SpreadsheetApp.getUi();
  if (hoja_(HOJAS.CONTEOS).getLastRow() > 1) {
    var r = ui.alert('Ya hay conteos cargados',
      'Preparar el inventario vuelve a numerar los marbetes y deja los conteos sin relación. ' +
      'Si es una prueba, primero usá Pruebas > Borrar conteos. ¿Seguir igual?', ui.ButtonSet.YES_NO);
    if (r !== ui.Button.YES) return;
  }
  var cfg = leerConfig_();
  var res = construirObjetivos_();
  var filas = [];
  var numero = 100001;
  var creado = ahora_();
  var porAlmacen = {};
  res.objetivos.forEach(function (o) {
    (porAlmacen[o.almacen] = porAlmacen[o.almacen] || []).push(o);
  });
  Object.keys(porAlmacen).sort().forEach(function (alm) {
    porAlmacen[alm].forEach(function (o) {
      if (o.clase === 'C') return;
      var lotes = o.lotes.filter(function (l) { return l.cantidad !== 0; });
      if (!lotes.length) lotes = [{ lote: '' }];
      lotes.forEach(function (l) {
        filas.push([String(numero++), 'LISTADO', alm, o.material, o.descripcion, l.lote, o.umb, o.estado, o.clase,
          o.prioridad, 'PENDIENTE', '', creado]);
      });
    });
    for (var i = 0; i < cfg.blancosPorAlmacen; i++) {
      filas.push([String(numero++), 'BLANCO', alm, '', '', '', '', 'Libre', '', 99999, 'LIBRE', '', creado]);
    }
  });
  var h = hoja_(HOJAS.MARBETES);
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, 13).clearContent();
  if (filas.length) {
    if (h.getMaxRows() < filas.length + 1) h.insertRowsAfter(h.getMaxRows(), filas.length + 1 - h.getMaxRows());
    h.getRange(2, 1, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 4, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 6, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 1, filas.length, 13).setValues(filas);
  }
  recalcularTodo_();
  var listados = filas.filter(function (f) { return f[1] === 'LISTADO'; }).length;
  ui.alert('Inventario preparado',
    'Objetivos: ' + res.objetivos.length + '\nMarbetes del listado (A y B): ' + listados +
    '\nMarbetes en blanco: ' + (filas.length - listados) +
    '\nHojas A4 aproximadas: ' + Math.ceil(filas.length / cfg.marbetesPorHoja) +
    (res.enTraslado ? '\n\nAtención: ' + res.enTraslado + ' filas de la MB52 tienen stock en traslado. Deberían quedar en 0 antes del congelamiento.' : '') +
    (res.almacenesNuevos.length ? '\n\nAlmacenes nuevos agregados: ' + res.almacenesNuevos.join(', ') : ''),
    ui.ButtonSet.OK);
}

function menuActualizarObjetivos() {
  var res = construirObjetivos_();
  recalcularTodo_();
  SpreadsheetApp.getUi().alert('Stock actualizado',
    'Objetivos: ' + res.objetivos.length + '. Los marbetes no se modificaron. Los lotes nuevos se cuentan con marbetes en blanco.' +
    (res.enTraslado ? '\n\nAtención: ' + res.enTraslado + ' filas con stock en traslado.' : ''),
    SpreadsheetApp.getUi().ButtonSet.OK);
}

function menuRecalcular() {
  var n = recalcularTodo_();
  SpreadsheetApp.getActive().toast(n + ' resultados recalculados', 'Inventario');
}

function menuLinkApp() {
  var url = ScriptApp.getService().getUrl();
  var html = HtmlService.createHtmlOutput(url
    ? '<p style="font-family:Arial">Link de la app:</p><p style="font-family:Arial"><a href="' + url + '" target="_blank">' + url + '</a></p>'
    : '<p style="font-family:Arial">Todavía no está implementada. En el editor de Apps Script: Implementar > Nueva implementación > App web.</p>')
    .setWidth(520).setHeight(140);
  SpreadsheetApp.getUi().showModalDialog(html, 'App de inventario');
}

/** Carga como conteos de ronda 1 los marbetes 2025 que están en la pestaña Simulación 2025. */
function menuSimular2025() {
  var ui = SpreadsheetApp.getUi();
  var sim = datos_(HOJAS.SIMULACION);
  if (!sim.length) { ui.alert('La pestaña Simulación 2025 está vacía.'); return; }
  if (hoja_(HOJAS.MARBETES).getLastRow() < 2) { ui.alert('Primero usá "Preparar inventario".'); return; }
  var modelo = cargarModelo_();
  var porClaveLote = {};
  var blancos = {};
  modelo.marbetes.forEach(function (m) {
    if (m.material) porClaveLote[m.almacen + '|' + m.material + '|' + m.lote + '|' + m.estado] = m;
    else (blancos[m.almacen] = blancos[m.almacen] || []).push(m);
  });
  var conteos = [];
  var asignaciones = [];
  var usados = {};
  var sinMarbete = 0;
  sim.forEach(function (f, i) {
    var alm = texto_(f[1]), mat = texto_(f[2]), lote = texto_(f[3]);
    var est = String(f[4] || 'Libre');
    est = est.charAt(0).toUpperCase() + est.slice(1).toLowerCase();
    var m = porClaveLote[alm + '|' + mat + '|' + lote + '|' + est];
    if (!m || usados[m.numero]) {
      m = (blancos[alm] || []).shift();
      if (!m) m = crearBlancos_(alm, 1)[0];
      if (!m) { sinMarbete++; return; }
      var d = modelo.descMaterial[mat] || {};
      m.material = mat; m.lote = lote; m.estado = est;
      m.descripcion = d.descripcion || ''; m.umb = d.umb || '';
      asignaciones.push(m);
    }
    usados[m.numero] = true;
    conteos.push([nuevoId_('S') + i, ahora_(), m.numero, alm, mat, lote, est, 1, num_(f[5]), m.umb || '',
      String(f[6] || ''), '', 'SIMULACION', '', 'Marbete 2025 N° ' + f[0]]);
  });
  var hm = hoja_(HOJAS.MARBETES);
  asignaciones.forEach(function (m) {
    hm.getRange(m.fila, C_MARB.material + 1, 1, 5).setValues([[m.material, m.descripcion, m.lote, m.umb, m.estado]]);
  });
  var hc = hoja_(HOJAS.CONTEOS);
  if (conteos.length) {
    var inicio = hc.getLastRow() + 1;
    if (hc.getMaxRows() < inicio + conteos.length) hc.insertRowsAfter(hc.getMaxRows(), inicio + conteos.length - hc.getMaxRows());
    hc.getRange(inicio, 1, conteos.length, 1).setNumberFormat('@');
    hc.getRange(inicio, 3, conteos.length, 4).setNumberFormat('@');
    hc.getRange(inicio, 1, conteos.length, 15).setValues(conteos);
  }
  recalcularTodo_();
  ui.alert('Simulación cargada', conteos.length + ' conteos de 2025 cargados como ronda 1.' +
    (sinMarbete ? '\n' + sinMarbete + ' no se cargaron por falta de marbetes en blanco en su almacén.' : '') +
    '\nAbrí la app para ver el dashboard y los reconteos pendientes.', ui.ButtonSet.OK);
}

function menuBorrarRegistros() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.alert('Borrar registros', 'Se borran Conteos, Justificaciones, Aprobaciones y Ajuste SAP, y los marbetes en blanco vuelven a quedar libres. ¿Seguir?', ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;
  [HOJAS.CONTEOS, HOJAS.JUSTIFICACIONES, HOJAS.APROBACIONES, HOJAS.AJUSTE].forEach(function (n) {
    var h = hoja_(n);
    if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, h.getLastColumn()).clearContent();
  });
  var hm = hoja_(HOJAS.MARBETES);
  var filas = datos_(HOJAS.MARBETES);
  filas.forEach(function (f, i) {
    if (f[C_MARB.tipo] === 'BLANCO' && f[C_MARB.material]) {
      hm.getRange(i + 2, C_MARB.material + 1, 1, 5).setValues([['', '', '', '', 'Libre']]);
    }
  });
  recalcularTodo_();
  ui.alert('Registros borrados.');
}

/** Arma la lista para cargar en SAP con la cantidad física por lote de cada diferencia aprobada. */
function menuGenerarAjuste() {
  var modelo = cargarModelo_();
  var cfg = modelo.cfg;
  var filas = [];
  var claves = {};
  Object.keys(modelo.objetivos).forEach(function (k) { claves[k] = true; });
  Object.keys(modelo.conteosPorClave).forEach(function (k) { claves[k] = true; });
  Object.keys(claves).forEach(function (k) {
    var r = resultadoDe_(modelo, k);
    var ajustar = r.estado === 'APROBADO' ||
      (cfg.ajustarDentroTolerancia && r.estado === 'OK' && r.evaluacion && r.evaluacion.diferencia !== 0);
    if (!ajustar) return;
    var ultimos = {};
    (modelo.conteosPorClave[k] || []).forEach(function (c) {
      var u = ultimos[c.marbete];
      if (!u || c.ronda > u.ronda || (c.ronda === u.ronda && c.orden > u.orden)) ultimos[c.marbete] = c;
    });
    var g = r.grupo;
    var proveedor = (leerAlmacenes_().filter(function (a) { return a.codigo === g.almacen && a.tipo === 'Proveedor'; })[0]);
    repartirPorLote_(g, Object.keys(ultimos).map(function (m) { return ultimos[m]; })).forEach(function (l) {
      filas.push([g.material, cfg.centro, proveedor ? '' : g.almacen, l.lote, proveedor ? 'O' : (g.estado === 'Libre' ? '' : g.estado),
        proveedor ? g.almacen : '', l.cantidad, g.umb, '', 'PENDIENTE', '']);
    });
  });
  var h = hoja_(HOJAS.AJUSTE);
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, 11).clearContent();
  if (filas.length) {
    h.getRange(2, 1, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 4, filas.length, 1).setNumberFormat('@');
    h.getRange(2, 1, filas.length, 11).setValues(filas);
  }
  SpreadsheetApp.getUi().alert('Ajuste SAP', filas.length + ' líneas generadas en la pestaña Ajuste SAP.', SpreadsheetApp.getUi().ButtonSet.OK);
}
