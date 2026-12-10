/**
 * Correos y tareas programadas.
 * Avisos a Ventas (publicación y cambios de ruta), recordatorio de cierre al Registrador
 * y resumen diario a los Auditores. Los horarios se toman de la hoja Config.
 */

function enviarAVentas_(correos, c) {
  var para = String(c.ventasCorreos || '').split(/[,;\s]+/).filter(function (x) { return /@/.test(x); });
  if (!para.length) return { aviso: 'No se enviaron avisos a Ventas: configure la lista de correos en Config.' };
  correos.forEach(function (m) {
    var asunto = texto_(m.asunto, 200), cuerpo = texto_(m.cuerpo, 8000) + '\n\n—\nRutas y Entregas · ' + c.empresa;
    MailApp.sendEmail({ to: para.join(','), subject: asunto, body: cuerpo });
    agregarFilas_('Correos', [{ fecha: ahora_(), para: para.join(', '), asunto: asunto, cuerpo: cuerpo }]);
  });
  return {};
}

function correosDeRol_(rol) {
  return leerTabla_('Usuarios').filter(function (u) { return u.activo && rolesDe_(u.roles).indexOf(rol) >= 0; }).map(function (u) { return u.correo; });
}

/** Se ejecuta cada 30 minutos (ver instalarDisparadores). */
function tareasProgramadas() {
  var c = leerConfig_(), hoy = hoy_(), hora = horaActual_(), props = PropertiesService.getScriptProperties();
  var dia = new Date().getDay();
  if (dia === 0) return;   // domingo
  if (hora >= c.recordatorio && props.getProperty('recordatorio') !== hoy) {
    props.setProperty('recordatorio', hoy);
    var abiertas = leerTabla_('Rutas').filter(function (r) { return r.fecha === hoy && r.estado !== 'cerrada'; });
    var regs = correosDeRol_('reg');
    if (abiertas.length && regs.length) {
      MailApp.sendEmail({ to: regs.join(','), subject: 'Recordatorio: ' + abiertas.length + ' ruta(s) sin cerrar hoy',
        body: 'Quedan rutas sin cerrar. Hora límite: ' + c.cierre + '.\n\n' + abiertas.map(function (r) { return '• Ruta ' + r.num + ' (' + r.estado + ')'; }).join('\n') + '\n\nRutas y Entregas · ' + c.empresa });
    }
  }
  if (hora >= c.resumen && props.getProperty('resumen') !== hoy) {
    props.setProperty('resumen', hoy);
    enviarResumenAuditores_(c);
  }
}

function enviarResumenAuditores_(c) {
  var auds = correosDeRol_('aud').concat(correosDeRol_('admin')).filter(function (x, i, a) { return a.indexOf(x) === i; });
  if (!auds.length) return;
  var rutas = leerTabla_('Rutas'), ents = leerTabla_('Entregas'), res = leerTabla_('Resoluciones');
  var fechas = rutas.map(function (r) { return r.fecha; }).filter(function (f) { return f < hoy_(); }).sort(), ayer = fechas[fechas.length - 1];
  if (!ayer) return;
  var ids = {}; rutas.filter(function (r) { return r.fecha === ayer; }).forEach(function (r) { ids[r.id] = r; });
  var es = ents.filter(function (e) { return ids[e.rutaId]; }), reg = es.filter(function (e) { return e.estatus !== 'pend'; });
  var falt = es.filter(function (e) { return e.estatus === 'parc' || e.estatus === 'nore'; });
  var ultima = {}; res.forEach(function (x) { ultima[x.entregaId] = x; });
  var porValidar = res.filter(function (x) { return x.estado === 'por_validar'; }).length;
  var abiertos = ents.filter(function (e) { return (e.estatus === 'parc' || e.estatus === 'nore') && !(ultima[e.id] && ultima[e.id].estado === 'validada'); }).length;
  var clientes = {}; leerTabla_('Clientes').forEach(function (x) { clientes[x.id] = x.nombre; });
  var cuerpo = 'Resumen del ' + ayer + '\n\n' +
    '• Rutas: ' + Object.keys(ids).length + ' (sin cerrar: ' + Object.keys(ids).filter(function (k) { return ids[k].estado !== 'cerrada'; }).length + ')\n' +
    '• Entregas: ' + es.length + ' · completadas: ' + (reg.length ? Math.round(reg.filter(function (e) { return e.estatus === 'comp'; }).length / reg.length * 100) : 0) + '%\n' +
    '• Faltantes nuevos: ' + falt.length + '\n' + falt.map(function (e) { return '   - ' + [e.tipoDoc, e.doc].join(' ') + ' ' + (clientes[e.clienteId] || '') + ': ' + e.motivo + ' (' + e.responsable + ')'; }).join('\n') + '\n' +
    '• Resoluciones por validar: ' + porValidar + '\n• Faltantes abiertos en total: ' + abiertos + '\n\nRevise el detalle en la pestaña Auditoría.\n\nRutas y Entregas · ' + c.empresa;
  MailApp.sendEmail({ to: auds.join(','), subject: 'Resumen diario de rutas · ' + ayer, body: cuerpo });
}

function instalarDisparadores() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'tareasProgramadas') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tareasProgramadas').timeBased().everyMinutes(30).create();
  return 'Listo: recordatorio de cierre y resumen diario activados (revisión cada 30 minutos).';
}
