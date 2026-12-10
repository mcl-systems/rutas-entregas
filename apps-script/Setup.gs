/**
 * Instalación: menú en la hoja, creación de hojas, catálogos iniciales y administrador.
 */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🚚 Rutas y Entregas')
    .addItem('1. Instalar o reparar hojas', 'menuInstalar')
    .addItem('2. Crear administrador', 'menuAdministrador')
    .addItem('3. Activar recordatorios y resumen diario', 'menuDisparadores')
    .addSeparator()
    .addItem('Probar correo de resumen a Auditores', 'menuProbarResumen')
    .addToUi();
}

function menuInstalar() { SpreadsheetApp.getUi().alert(instalar()); }
function menuDisparadores() { SpreadsheetApp.getUi().alert(instalarDisparadores()); }
function menuProbarResumen() { enviarResumenAuditores_(leerConfig_()); SpreadsheetApp.getUi().alert('Si hay datos de un día anterior y auditores activos, el resumen ya salió.'); }

function menuAdministrador() {
  var ui = SpreadsheetApp.getUi();
  var r1 = ui.prompt('Administrador', 'Correo del administrador:', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  var r2 = ui.prompt('Administrador', 'Nombre para mostrar:', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  ui.alert(crearAdministrador(r1.getResponseText(), r2.getResponseText()));
}

function instalar() {
  var ss = libro_();
  Object.keys(TABLAS).forEach(function (n) {
    var sh = ss.getSheetByName(n) || ss.insertSheet(n), cs = campos_(n);
    sh.getRange(1, 1, Math.max(sh.getMaxRows(), 2), cs.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, cs.length).setValues([cs]).setFontWeight('bold').setBackground('#1b5596').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  });
  var hoja1 = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (hoja1 && hoja1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(hoja1);
  if (!leerTabla_('Config').length) guardarConfig_(CONFIG_INICIAL);
  if (!leerTabla_('Tramites').length) guardarFilas_('Tramites', [
    { id: 't1', nombre: 'Entregar pedido', color: 'teal', activo: true }, { id: 't2', nombre: 'Trámite de quedan', color: '', activo: true },
    { id: 't3', nombre: 'Retiro de pago', color: 'yellow', activo: true }, { id: 't4', nombre: 'Cambio de tinta', color: '', activo: true },
    { id: 't5', nombre: 'Retiro de documentos', color: 'lila', activo: true }]);
  if (!leerTabla_('Motivos').length) guardarFilas_('Motivos', ['Falta de etiquetado en empaques', 'Sin factura para quedan/refacturar', 'Cliente cerrado o ausente', 'Mercadería dañada', 'Diferencia en pedido', 'Ruta no alcanzó a cubrir']
    .map(function (n, i) { return { id: 'mo' + (i + 1), nombre: n, activo: true }; }));
  carpetaAdjuntos_();
  return 'Hojas listas. Siguiente paso: menú "2. Crear administrador".';
}

function crearAdministrador(correo, nombre) {
  correo = String(correo || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) return 'Correo no válido.';
  var us = leerTabla_('Usuarios'), ex = us.filter(function (u) { return u.correo === correo; })[0];
  var u = ex || { id: 'u' + Utilities.getUuid().slice(0, 8), correo: correo, origen: 'Instalación' };
  u.nombre = String(nombre || '').trim() || correo.split('@')[0]; u.roles = 'Administrador, Auditor'; u.activo = true;
  guardarFilas_('Usuarios', [u]);
  registrarBitacora_('Instalación', 'Administrador creado', u.nombre + ' (' + correo + ')');
  return 'Administrador listo: ' + u.nombre + ' (' + correo + '). Ya puede entrar a la página con su correo y dar de alta a los demás en Catálogos → Usuarios.';
}
