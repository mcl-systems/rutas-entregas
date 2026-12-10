/**
 * Datos · Rutas y Entregas
 * Cada tabla es una hoja del libro. La primera fila son los encabezados.
 * Todo se guarda como texto plano (formato @) para que Sheets no convierta fechas ni números.
 * Los campos marcados con * se guardan como JSON.
 */

var ZONA = 'America/El_Salvador';

var TABLAS = {
  Rutas:        ['id', 'fecha', 'num', 'motoristaId', 'estado', 'salida', 'kmIni', 'kmFin', 'pubEn', 'cerrEn'],
  Entregas:     ['id', 'rutaId', 'orden', 'clienteId', 'dirId', 'tramiteId', 'tipoDoc', 'doc', 'monto', 'estatus', 'motivo', 'comentario', 'responsable', 'montoEnt', 'obs', 'hora', 'otros', 'origenId', 'adj*', 'visitas*'],
  Resoluciones: ['id', 'entregaId', 'tipo', 'detalle', 'por', 'en', 'estado', 'valPor', 'valEn', 'obs', 'regD', 'valD', 'val1*', 'adj*'],
  Clientes:     ['id', 'nombre', 'activo', 'dirs*', 'quedan*', 'pago*', 'calNota'],
  Motoristas:   ['id', 'nombre', 'ruta', 'activo'],
  Tramites:     ['id', 'nombre', 'color', 'activo'],
  Motivos:      ['id', 'nombre', 'activo'],
  Usuarios:     ['id', 'nombre', 'correo', 'roles', 'activo', 'origen'],
  Hallazgos:    ['id', 'titulo', 'detalle', 'sev', 'responsable', 'auditor', 'compromiso', 'estado', 'cierre', 'origen', 'por', 'en'],
  Revisiones:   ['id', 'estado', 'nota', 'por', 'en'],
  Asignaciones: ['id', 'auditor'],
  Muestras:     ['id', 'auditor', 'en', 'desc', 'items*'],
  Config:       ['clave', 'valor'],
  Bitacora:     ['fecha', 'usuario', 'accion', 'detalle'],
  Correos:      ['fecha', 'para', 'asunto', 'cuerpo']
};

// Nombre de la tabla en la página → hoja
var MAPA_TABLAS = {
  rutas: 'Rutas', entregas: 'Entregas', res: 'Resoluciones', clientes: 'Clientes', motoristas: 'Motoristas',
  tramites: 'Tramites', motivos: 'Motivos', usuarios: 'Usuarios', hall: 'Hallazgos', alRev: 'Revisiones',
  alAsig: 'Asignaciones', muestras: 'Muestras'
};

var NUMEROS = { num: 1, orden: 1, ruta: 1 };
var NUMEROS_OPC = { monto: 1, montoEnt: 1 };            // vacíos se conservan como ''
var BOOLEANOS = { activo: 1 };

var CONFIG_INICIAL = {
  empresa: 'MC LOGISTICA EL SALVADOR, S.A. DE C.V.', cierre: '18:00', recordatorio: '17:30', resumen: '07:00',
  ventasCorreos: '', ventasMontos: false, ventasResultados: false, resuelve: 'reg', valida: true,
  montos: true, montoEnt: true, diasAlerta: 5, dobleVal: true, dobleMonto: 1000,
  googleLogin: false, autoDominio: false, dominio: '', IA_LIMITE_POR_HORA: 20,
  autoReprog: false, visitasComentario: 2
};

function libro_() { return SpreadsheetApp.getActive(); }

function hoja_(nombre) {
  var sh = libro_().getSheetByName(nombre);
  if (!sh) throw new Error('Falta la hoja "' + nombre + '". Ejecute "Instalar o reparar hojas" desde el menú.');
  return sh;
}

function campos_(nombre) { return TABLAS[nombre].map(function (c) { return c.replace('*', ''); }); }
function esJson_(nombre, campo) { return TABLAS[nombre].indexOf(campo + '*') >= 0; }

function aTexto_(nombre, campo, v) {
  if (v === null || v === undefined) return '';
  if (esJson_(nombre, campo)) return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

function deTexto_(nombre, campo, v) {
  if (v instanceof Date) v = Utilities.formatDate(v, ZONA, 'yyyy-MM-dd');
  v = v === null || v === undefined ? '' : String(v);
  if (esJson_(nombre, campo)) { if (!v) return campo === 'adj' || campo === 'dirs' || campo === 'items' || campo === 'visitas' ? [] : null; try { return JSON.parse(v); } catch (e) { return null; } }
  if (BOOLEANOS[campo]) return v === 'TRUE' || v === 'true' || v === '1';
  if (NUMEROS[campo]) return v === '' ? 0 : Number(v);
  if (NUMEROS_OPC[campo]) return v === '' ? '' : Number(v);
  return v;
}

/** Lee una tabla completa como objetos. */
function leerTabla_(nombre) {
  var sh = hoja_(nombre), n = sh.getLastRow();
  if (n < 2) return [];
  var cs = campos_(nombre);
  var vals = sh.getRange(2, 1, n - 1, cs.length).getValues();
  return vals.filter(function (f) { return String(f[0]) !== ''; }).map(function (f) {
    var o = {}; cs.forEach(function (c, i) { o[c] = deTexto_(nombre, c, f[i]); }); return o;
  });
}

/** Inserta o actualiza filas por id. */
function guardarFilas_(nombre, filas) {
  if (!filas.length) return 0;
  var sh = hoja_(nombre), cs = campos_(nombre), n = sh.getLastRow();
  var ids = n > 1 ? sh.getRange(2, 1, n - 1, 1).getValues().map(function (f) { return String(f[0]); }) : [];
  var nuevas = [];
  filas.forEach(function (o) {
    var fila = cs.map(function (c) { return aTexto_(nombre, c, o[c]); });
    var i = ids.indexOf(String(o[cs[0]]));
    if (i >= 0) sh.getRange(i + 2, 1, 1, cs.length).setValues([fila]);
    else { nuevas.push(fila); ids.push(String(o[cs[0]])); }
  });
  if (nuevas.length) sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, cs.length).setValues(nuevas);
  return filas.length;
}

/** Borra filas por id (solo donde el negocio lo permite; los catálogos se desactivan). */
function eliminarFilas_(nombre, idsBorrar) {
  if (!idsBorrar.length) return 0;
  var sh = hoja_(nombre), n = sh.getLastRow(); if (n < 2) return 0;
  var ids = sh.getRange(2, 1, n - 1, 1).getValues().map(function (f) { return String(f[0]); }), borradas = 0;
  for (var i = ids.length - 1; i >= 0; i--) if (idsBorrar.indexOf(ids[i]) >= 0) { sh.deleteRow(i + 2); borradas++; }
  return borradas;
}

function agregarFilas_(nombre, filas) {
  if (!filas.length) return;
  var sh = hoja_(nombre), cs = campos_(nombre);
  sh.getRange(sh.getLastRow() + 1, 1, filas.length, cs.length).setValues(filas.map(function (o) { return cs.map(function (c) { return aTexto_(nombre, c, o[c]); }); }));
}

/** Config como objeto, con tipos. */
function leerConfig_() {
  var c = JSON.parse(JSON.stringify(CONFIG_INICIAL));
  leerTabla_('Config').forEach(function (f) {
    var base = CONFIG_INICIAL[f.clave], v = f.valor;
    if (typeof base === 'boolean') v = v === 'TRUE' || v === 'true';
    else if (typeof base === 'number') v = v === '' ? base : Number(v);
    c[f.clave] = v;
  });
  return c;
}

function guardarConfig_(obj) {
  var filas = Object.keys(obj).filter(function (k) { return CONFIG_INICIAL.hasOwnProperty(k); }).map(function (k) { return { clave: k, valor: obj[k] }; });
  return guardarFilas_('Config', filas);
}

function ahora_() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd HH:mm'); }
function hoy_() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd'); }
function horaActual_() { return Utilities.formatDate(new Date(), ZONA, 'HH:mm'); }

function registrarBitacora_(usuario, accion, detalle) {
  agregarFilas_('Bitacora', [{ fecha: ahora_(), usuario: usuario, accion: String(accion).slice(0, 120), detalle: String(detalle || '').slice(0, 1000) }]);
}
