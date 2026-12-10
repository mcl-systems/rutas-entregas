/**
 * Rutas y Entregas · API (Apps Script publicado como aplicación web)
 * La página (GitHub Pages) llama por POST con {accion, token, datos} y recibe {ok, datos} o {ok:false, error}.
 */

var VERSION = '1.0.0';
var SESION_SEG = 21600;          // 6 horas; se renueva con cada uso
var CODIGO_SEG = 600;            // el código por correo vale 10 minutos

function doGet() {
  return ContentService.createTextOutput('API Rutas y Entregas ' + VERSION + ' activa.');
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'Solicitud inválida.' }); }
  try {
    var a = req.accion, d = req.datos || {};
    if (a === 'info') return ok_(infoPublica_());
    if (a === 'enviarCodigo') return ok_(enviarCodigo_(d.correo));
    if (a === 'verificarCodigo') return ok_(verificarCodigo_(d.correo, d.codigo));
    if (a === 'loginGoogle') return ok_(loginGoogle_(d.credential));
    var u = usuarioDesdeToken_(req.token);
    if (!u) return json_({ ok: false, codigo: 'sesion', error: 'Su sesión venció. Vuelva a entrar.' });
    switch (a) {
      case 'cargar': return ok_(cargar_(u));
      case 'guardar': return ok_(guardar_(u, d));
      case 'subir': return ok_(subirArchivo_(u, d));
      case 'archivo': return ok_(leerArchivo_(u, d.id));
      case 'preguntar': return ok_(asistentePreguntar(req.token, d.historial, d.pregunta, d.contexto));
      case 'salir': CacheService.getScriptCache().remove('ses_' + req.token); return ok_({});
    }
    return json_({ ok: false, error: 'Acción desconocida.' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function ok_(datos) { return json_({ ok: true, datos: datos }); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- Acceso ---------- */
function infoPublica_() {
  var c = leerConfig_();
  return { empresa: c.empresa, google: !!(c.googleLogin && PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID')), autoDominio: !!c.autoDominio, dominio: c.dominio };
}

var ROL_PRIORIDAD = [['Administrador', 'admin'], ['Registrador', 'reg'], ['Auditor', 'aud'], ['Ventas', 'ventas']];
var ROL_NOMBRE = { admin: 'Administrador', reg: 'Registrador', aud: 'Auditor', ventas: 'Ventas' };

function rolesDe_(texto) {
  var t = String(texto || '');
  return ROL_PRIORIDAD.filter(function (p) { return t.indexOf(p[0]) >= 0; }).map(function (p) { return p[1]; });
}

/** Busca al usuario activo o, si la regla de dominio está activa, lo da de alta como Ventas. */
function admitir_(correo) {
  correo = String(correo || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) throw new Error('Escriba un correo válido.');
  var us = leerTabla_('Usuarios'), u = us.filter(function (x) { return String(x.correo).toLowerCase() === correo; })[0];
  if (u && !u.activo) throw new Error('Este usuario está desactivado. Consulte con Administración.');
  if (u) return u;
  var c = leerConfig_();
  if (c.autoDominio && c.dominio && correo.slice(-(c.dominio.length + 1)) === '@' + String(c.dominio).toLowerCase()) {
    var nombre = correo.split('@')[0].split(/[._-]/).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
    u = { id: 'u' + Utilities.getUuid().slice(0, 8), nombre: nombre, correo: correo, roles: 'Ventas', activo: true, origen: 'Alta automática por dominio' };
    guardarFilas_('Usuarios', [u]);
    registrarBitacora_(nombre, 'Alta automática', correo + ' como Ventas por dominio @' + c.dominio);
    return u;
  }
  throw new Error('Este correo no está dado de alta.');
}

function enviarCodigo_(correo) {
  var u = admitir_(correo), cache = CacheService.getScriptCache(), k = 'cod_' + u.correo.toLowerCase();
  var cuenta = Number(cache.get('env_' + k) || 0);
  if (cuenta >= 5) throw new Error('Pidió demasiados códigos. Espere unos minutos.');
  cache.put('env_' + k, String(cuenta + 1), 3600);
  var codigo = String(Math.floor(100000 + Math.random() * 900000));
  cache.put(k, JSON.stringify({ h: hash_(codigo), intentos: 0 }), CODIGO_SEG);
  var c = leerConfig_();
  MailApp.sendEmail(u.correo, 'Su código de acceso: ' + codigo, 'Hola ' + u.nombre + ',\n\nSu código para entrar a Rutas y Entregas (' + c.empresa + ') es: ' + codigo + '\n\nVence en 10 minutos. Si no lo pidió, ignore este correo.');
  return { enviado: true, correo: u.correo };
}

function verificarCodigo_(correo, codigo) {
  correo = String(correo || '').trim().toLowerCase();
  var cache = CacheService.getScriptCache(), k = 'cod_' + correo, raw = cache.get(k);
  if (!raw) throw new Error('El código venció. Pida uno nuevo.');
  var o = JSON.parse(raw);
  if (o.intentos >= 5) { cache.remove(k); throw new Error('Demasiados intentos. Pida un código nuevo.'); }
  if (hash_(String(codigo || '').trim()) !== o.h) { o.intentos++; cache.put(k, JSON.stringify(o), CODIGO_SEG); throw new Error('Código incorrecto.'); }
  cache.remove(k);
  return crearSesion_(admitir_(correo), 'Acceso con código al correo');
}

function loginGoogle_(credential) {
  var cid = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  if (!cid || !leerConfig_().googleLogin) throw new Error('El acceso con Google no está activado.');
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Google no validó la cuenta.');
  var t = JSON.parse(r.getContentText());
  if (t.aud !== cid || String(t.email_verified) !== 'true') throw new Error('La cuenta de Google no es válida para esta app.');
  return crearSesion_(admitir_(t.email), 'Acceso con Google');
}

function crearSesion_(u, via) {
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  CacheService.getScriptCache().put('ses_' + token, JSON.stringify({ correo: u.correo.toLowerCase() }), SESION_SEG);
  registrarBitacora_(u.nombre, 'Inicio de sesión', via);
  return { token: token };
}

/** Usuario vigente de la sesión, leído de la hoja para que una desactivación tenga efecto inmediato. */
function usuarioDesdeToken_(token) {
  if (!token) return null;
  var cache = CacheService.getScriptCache(), raw = cache.get('ses_' + token);
  if (!raw) return null;
  var s = JSON.parse(raw), u = leerTabla_('Usuarios').filter(function (x) { return String(x.correo).toLowerCase() === s.correo; })[0];
  if (!u || !u.activo) return null;
  cache.put('ses_' + token, raw, SESION_SEG);
  var roles = rolesDe_(u.roles);
  if (!roles.length) return null;
  return { id: u.id, nombre: u.nombre, correo: u.correo, roles: roles, principal: roles[0], rol: ROL_NOMBRE[roles[0]] };
}

function tiene_(u, r) { return u.roles.indexOf(r) >= 0 || (r === 'aud' && u.roles.indexOf('admin') >= 0); }

function hash_(t) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'rye|' + t).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
