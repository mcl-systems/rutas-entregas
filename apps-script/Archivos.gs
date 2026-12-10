/**
 * Adjuntos (fotos, hojas firmadas, quedan, facturas) en una carpeta privada de Drive.
 * Los archivos no se comparten por enlace: la página los pide a la API y la API
 * revisa que el rol del usuario pueda verlos (Ventas solo ve los adjuntos de programación).
 */

var MAX_ARCHIVO = 8 * 1024 * 1024;   // 8 MB por archivo
var TIPOS_OK = /^(image\/(jpeg|png|webp|gif|heic)|application\/pdf)$/;

function carpetaAdjuntos_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('CARPETA_ADJUNTOS_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* se recrea abajo */ } }
  var f = DriveApp.createFolder('Rutas y Entregas · Adjuntos');
  props.setProperty('CARPETA_ADJUNTOS_ID', f.getId());
  return f;
}

function subirArchivo_(u, d) {
  if (!tiene_(u, 'reg') && !tiene_(u, 'aud')) throw new Error('Su rol no adjunta documentos.');
  var mime = String(d.mime || ''), nombre = texto_(d.nombre, 150).replace(/[\\/:*?"<>|]/g, '_');
  if (!TIPOS_OK.test(mime)) throw new Error('Solo se aceptan fotos o PDF.');
  var bytes = Utilities.base64Decode(String(d.base64 || ''));
  if (!bytes.length) throw new Error('El archivo está vacío.');
  if (bytes.length > MAX_ARCHIVO) throw new Error('El archivo pasa de 8 MB.');
  var f = carpetaAdjuntos_().createFile(Utilities.newBlob(bytes, mime, nombre));
  f.setDescription('Subido por ' + u.nombre + ' · ' + ahora_());
  return { id: f.getId(), url: 'drive:' + f.getId(), size: bytes.length };
}

function leerArchivo_(u, id) {
  id = String(id || '').replace(/^drive:/, '');
  if (!id) throw new Error('Archivo no indicado.');
  var ref = 'drive:' + id, permitido = false;
  if (u.principal === 'ventas') {
    var c = leerConfig_(), rutas = {};
    leerTabla_('Rutas').forEach(function (r) { rutas[r.id] = r; });
    permitido = leerTabla_('Entregas').some(function (e) {
      return rutas[e.rutaId] && rutas[e.rutaId].estado !== 'borrador' && (e.adj || []).some(function (a) { return a.url === ref && (a.etapa === 'prog' || (c.ventasResultados && a.etapa === 'cierre')); });
    });
  } else {
    permitido = leerTabla_('Entregas').some(function (e) { return (e.adj || []).some(function (a) { return a.url === ref; }); }) ||
      leerTabla_('Resoluciones').some(function (x) { return (x.adj || []).some(function (a) { return a.url === ref; }); });
  }
  if (!permitido) throw new Error('No tiene acceso a este archivo.');
  var f = DriveApp.getFileById(id), b = f.getBlob();
  return { nombre: f.getName(), mime: b.getContentType(), base64: Utilities.base64Encode(b.getBytes()) };
}
