/**
 * Lectura filtrada por rol y guardado con permisos.
 * La página nunca recibe datos que su rol no puede ver, y el servidor rechaza
 * cualquier cambio que el rol no puede hacer, aunque alguien manipule la página.
 */

// Quién puede escribir en cada tabla (admin también cuenta como auditor)
var PERMISOS = {
  rutas: ['reg'], entregas: ['reg'], res: ['reg', 'aud'],
  clientes: ['reg', 'admin'], motoristas: ['reg', 'admin'], tramites: ['reg', 'admin'], motivos: ['reg', 'admin'],
  usuarios: ['admin'], hall: ['aud'], alRev: ['aud'], alAsig: ['aud'], muestras: ['aud'], config: ['admin']
};

function puede_(u, tabla) {
  return (PERMISOS[tabla] || []).some(function (r) { return tiene_(u, r); });
}

/* ---------- Lectura ---------- */
function cargar_(u) {
  var c = leerConfig_(), staff = u.principal !== 'ventas', aud = tiene_(u, 'aud'), admin = tiene_(u, 'admin');
  var rutas = leerTabla_('Rutas'), entregas = leerTabla_('Entregas');
  var d = {
    me: { id: u.id, nombre: u.nombre, correo: u.correo, rol: u.principal, roles: u.roles },
    config: c, hoy: hoy_(), version: VERSION,
    iaActiva: !!PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY'),
    clientes: leerTabla_('Clientes'), motoristas: leerTabla_('Motoristas'), tramites: leerTabla_('Tramites'),
    motivos: staff ? leerTabla_('Motivos') : [],
    res: [], hall: [], alRev: [], alAsig: [], muestras: [], log: [], mail: [],
    usuarios: [{ id: u.id, nombre: u.nombre, correo: u.correo, roles: u.roles.map(function (r) { return ROL_NOMBRE[r]; }).join(', '), activo: true }]
  };
  if (!staff) {
    rutas = rutas.filter(function (r) { return r.estado !== 'borrador'; });
    var vis = {}; rutas.forEach(function (r) { vis[r.id] = 1; });
    entregas = entregas.filter(function (e) { return vis[e.rutaId]; }).map(function (e) {
      return {
        id: e.id, rutaId: e.rutaId, orden: e.orden, clienteId: e.clienteId, dirId: e.dirId, tramiteId: e.tramiteId,
        tipoDoc: e.tipoDoc, doc: e.doc, obs: e.obs, origenId: e.origenId,
        monto: c.montos && c.ventasMontos ? e.monto : '',
        estatus: c.ventasResultados ? e.estatus : 'pend', hora: '', otros: '', motivo: '', comentario: '', responsable: '', montoEnt: '', visitas: [],
        adj: (e.adj || []).filter(function (a) { return a.etapa === 'prog' || (c.ventasResultados && a.etapa === 'cierre'); })
      };
    });
  } else {
    d.res = leerTabla_('Resoluciones');
    d.log = leerTabla_('Bitacora').slice(-1500).reverse().map(function (l) { return { en: l.fecha, u: l.usuario, a: l.accion, d: l.detalle }; });
    d.mail = leerTabla_('Correos').slice(-200).reverse().map(function (m) { return { en: m.fecha, para: m.para, asunto: m.asunto, cuerpo: m.cuerpo }; });
    if (admin || aud) d.usuarios = leerTabla_('Usuarios');
    if (aud) {
      d.hall = leerTabla_('Hallazgos'); d.alRev = leerTabla_('Revisiones');
      d.alAsig = leerTabla_('Asignaciones'); d.muestras = leerTabla_('Muestras');
    }
  }
  d.rutas = rutas; d.entregas = entregas;
  return d;
}

/* ---------- Guardado ---------- */
function guardar_(u, d) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var c = leerConfig_(), cambios = d.cambios || {}, n = 0, avisos = [];
    var ctx = { u: u, c: c, cache: {} };
    if (cambios.config) {
      if (!puede_(u, 'config')) throw new Error('Solo el Administrador cambia la configuración.');
      n += guardarConfig_(cambios.config);
      c = leerConfig_(); ctx.c = c;
    }
    Object.keys(cambios).forEach(function (t) {
      if (t === 'config') return;
      var hojaN = MAPA_TABLAS[t];
      if (!hojaN) throw new Error('Tabla desconocida: ' + t);
      if (!puede_(u, t)) throw new Error('Su rol no puede modificar ' + hojaN.toLowerCase() + '.');
      var up = (cambios[t].upsert || []).slice(0, 2000).map(function (row) { return validarFila_(ctx, t, row); }).filter(Boolean);
      n += guardarFilas_(hojaN, up);
      delete ctx.cache[hojaN];   // lo recién guardado vale para las tablas siguientes del mismo guardado
      var del = (cambios[t].del || []).map(String);
      if (del.length) { validarBorrado_(ctx, t, del); n += eliminarFilas_(hojaN, del); }
    });
    (d.logs || []).slice(0, 200).forEach(function (l) { registrarBitacora_(u.nombre, l.a, l.d); });
    if ((d.correos || []).length) {
      if (!tiene_(u, 'reg') && !tiene_(u, 'admin')) throw new Error('Su rol no envía avisos a Ventas.');
      var r = enviarAVentas_(d.correos.slice(0, 30), c);
      if (r.aviso) avisos.push(r.aviso);
    }
    return { guardados: n, hora: ahora_(), avisos: avisos };
  } finally {
    lock.releaseLock();
  }
}

function existentes_(ctx, hojaN) {
  if (!ctx.cache[hojaN]) { var m = {}; leerTabla_(hojaN).forEach(function (r) { m[r.id] = r; }); ctx.cache[hojaN] = m; }
  return ctx.cache[hojaN];
}

function texto_(v, max) { return String(v === null || v === undefined ? '' : v).slice(0, max || 500); }

function validarFila_(ctx, t, row) {
  var u = ctx.u, c = ctx.c;
  if (!row || !row.id) throw new Error('Fila sin id en ' + t + '.');
  row.id = texto_(row.id, 120);
  switch (t) {
    case 'res': return validarResolucion_(ctx, row);
    case 'usuarios':
      row.correo = texto_(row.correo, 200).toLowerCase();
      row.roles = rolesDe_(row.roles).map(function (r) { return ROL_NOMBRE[r]; }).join(', ');
      if (!row.roles) throw new Error('El usuario ' + row.nombre + ' necesita al menos un rol.');
      if (row.correo === String(u.correo).toLowerCase() && (row.roles.indexOf('Administrador') < 0 || !row.activo)) throw new Error('No puede quitarse su propio rol de Administrador.');
      return row;
    case 'hall':
      var ex = existentes_(ctx, 'Hallazgos')[row.id];
      if (!ex) { row.por = u.nombre; row.en = ahora_(); }
      else { row.por = ex.por; row.en = ex.en; }
      if (row.estado === 'cerrado' && !texto_(row.cierre)) throw new Error('Para cerrar un hallazgo explique cómo se resolvió.');
      return row;
    case 'alRev': row.por = u.nombre; row.en = row.en || ahora_(); return row;
    case 'muestras':
      if (row.id !== u.nombre && !tiene_(u, 'admin')) throw new Error('Cada auditor modifica solo su propia muestra.');
      row.auditor = row.id; return row;
    case 'entregas':
      // la ruta debe existir o venir en el mismo guardado (la página envía rutas antes que entregas)
      var rEx = existentes_(ctx, 'Rutas')[row.rutaId], fR = rEx ? String(rEx.fecha) : (ctx.nuevasRutas || {})[row.rutaId];
      if (!fR) throw new Error('La entrega pertenece a una ruta que no existe.');
      // a un día que ya pasó no se agregan entregas: solo se registran resultados y se cierra
      if (!existentes_(ctx, 'Entregas')[row.id] && fR < hoy_()) throw new Error('No se pueden agregar entregas a un día que ya pasó (' + fR + ').');
      return row;
    case 'rutas':
      var rx = existentes_(ctx, 'Rutas')[row.id];
      row.fecha = texto_(row.fecha, 10);
      if (!rx && row.fecha < hoy_()) throw new Error('No se pueden crear rutas en un día que ya pasó (' + row.fecha + ').');
      if (rx && String(rx.fecha) !== row.fecha && (row.fecha < hoy_() || String(rx.fecha) < hoy_())) throw new Error('No se puede mover una ruta desde o hacia un día que ya pasó.');
      (ctx.nuevasRutas = ctx.nuevasRutas || {})[row.id] = row.fecha;
      return row;
  }
  return row;
}

function validarResolucion_(ctx, row) {
  var u = ctx.u, c = ctx.c, exs = existentes_(ctx, 'Resoluciones'), ents = existentes_(ctx, 'Entregas'), ex = exs[row.id];
  if (!ex) {
    var puedeR = c.resuelve === 'reg' ? tiene_(u, 'reg') : tiene_(u, 'aud');
    if (!puedeR) throw new Error('Su rol no registra resoluciones.');
    var e = ents[row.entregaId];
    if (!e || (e.estatus !== 'parc' && e.estatus !== 'nore')) throw new Error('La resolución debe corresponder a un faltante registrado.');
    return {
      id: row.id, entregaId: row.entregaId, tipo: texto_(row.tipo, 20), detalle: texto_(row.detalle, 2000), por: u.nombre, en: ahora_(),
      estado: c.valida ? 'por_validar' : 'validada', valPor: '', valEn: '', obs: '', regD: hoy_(), valD: c.valida ? '' : hoy_(), val1: null, adj: row.adj || []
    };
  }
  var cambioEstado = row.estado !== ex.estado, nuevaPrimera = row.val1 && !ex.val1;
  if (!cambioEstado && !nuevaPrimera) return null;
  if (!tiene_(u, 'aud')) throw new Error('Solo un auditor valida o devuelve resoluciones.');
  if (ex.estado !== 'por_validar') throw new Error('Esa resolución ya no está pendiente de validación.');
  if (ex.por === u.nombre) throw new Error('No puede validar una resolución que usted registró.');
  var e2 = ents[ex.entregaId], doble = c.dobleVal && (Number((e2 || {}).monto) || 0) >= (Number(c.dobleMonto) || 0);
  var o = JSON.parse(JSON.stringify(ex));
  if (row.estado === 'devuelta') {
    if (!texto_(row.obs)) throw new Error('Escriba por qué se devuelve.');
    o.estado = 'devuelta'; o.valPor = u.nombre; o.valEn = ahora_(); o.obs = texto_(row.obs, 1000); o.val1 = null; o.valD = '';
  } else if (row.estado === 'validada' || nuevaPrimera) {
    if (ex.val1 && ex.val1.por === u.nombre) throw new Error('Usted ya hizo la primera validación: debe validar otro auditor.');
    if (doble && !ex.val1) { o.val1 = { por: u.nombre, en: ahora_() }; o.estado = 'por_validar'; }
    else { o.estado = 'validada'; o.valPor = u.nombre; o.valEn = ahora_(); o.valD = hoy_(); o.obs = texto_(row.obs, 1000); }
  } else throw new Error('Cambio de resolución no permitido.');
  return o;
}

function validarBorrado_(ctx, t, ids) {
  if (t === 'entregas') {
    var ents = existentes_(ctx, 'Entregas');
    ids.forEach(function (id) { var e = ents[id]; if (e && e.estatus !== 'pend') throw new Error('Solo se quitan entregas que aún no tienen resultado.'); });
    return;
  }
  if (t === 'rutas') {
    var rs = existentes_(ctx, 'Rutas');
    ids.forEach(function (id) { var r = rs[id]; if (r && r.estado !== 'borrador') throw new Error('Solo se eliminan rutas en borrador.'); });
    return;
  }
  if (t === 'alAsig' || t === 'alRev') return;    // soltar una alerta o reabrir una revisión
  throw new Error('En ' + MAPA_TABLAS[t].toLowerCase() + ' los registros se desactivan, no se borran.');
}
