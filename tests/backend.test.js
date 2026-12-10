const test = require('node:test');
const assert = require('node:assert/strict');
const { crearEntorno } = require('./gas-mock');

function base() {
  const e = crearEntorno();
  e.g.instalar();
  e.g.crearAdministrador('admin@mcl.com.sv', 'Administración');
  const tA = e.entrar('admin@mcl.com.sv');
  const r = e.api('guardar', { cambios: {
    usuarios: { upsert: [
      { id: 'u2', nombre: 'Carlos Ramírez', correo: 'carlos@mcl.com.sv', roles: 'Registrador', activo: true },
      { id: 'u3', nombre: 'Armando', correo: 'armando@mcl.com.sv', roles: 'Auditor', activo: true },
      { id: 'u4', nombre: 'Sofía López', correo: 'sofia@mcl.com.sv', roles: 'Auditor', activo: true },
      { id: 'u5', nombre: 'Lista Ventas', correo: 'ventas@mcl.com.sv', roles: 'Ventas', activo: true }] },
    config: { ventasCorreos: 'ventas@mcl.com.sv, gerente@mcl.com.sv' } } }, tA);
  assert.ok(r.ok, r.error);
  return { e, tA };
}

test('instalación crea hojas, catálogos y configuración', () => {
  const e = crearEntorno();
  e.g.instalar();
  for (const n of ['Rutas', 'Entregas', 'Resoluciones', 'Clientes', 'Usuarios', 'Config', 'Bitacora', 'Hallazgos']) assert.ok(e.hojas[n], n);
  assert.equal(e.g.leerTabla_('Tramites').length, 5);
  assert.equal(e.g.leerConfig_().dobleMonto, 1000);
});

test('acceso con código: correo no registrado, código incorrecto, código correcto', () => {
  const { e } = base();
  assert.equal(e.api('enviarCodigo', { correo: 'nadie@x.com' }).ok, false);
  assert.ok(e.api('enviarCodigo', { correo: 'Carlos@MCL.com.sv' }).ok);
  assert.equal(e.api('verificarCodigo', { correo: 'carlos@mcl.com.sv', codigo: '000000' }).error, 'Código incorrecto.');
  const code = e.codigoDe('carlos@mcl.com.sv');
  const r = e.api('verificarCodigo', { correo: 'carlos@mcl.com.sv', codigo: code });
  assert.ok(r.ok && r.datos.token);
  assert.equal(e.api('cargar', {}, 'token-falso').codigo, 'sesion');
  const d = e.api('cargar', {}, r.datos.token).datos;
  assert.equal(d.me.rol, 'reg');
});

test('alta automática por dominio como Ventas', () => {
  const { e, tA } = base();
  assert.equal(e.api('enviarCodigo', { correo: 'maria.lopez@mcl.com.sv' }).ok, false);
  e.api('guardar', { cambios: { config: { autoDominio: true, dominio: 'mcl.com.sv' } } }, tA);
  const t = e.entrar('maria.lopez@mcl.com.sv');
  const d = e.api('cargar', {}, t).datos;
  assert.equal(d.me.rol, 'ventas');
  assert.equal(d.me.nombre, 'Maria Lopez');
  assert.equal(e.api('enviarCodigo', { correo: 'otro@gmail.com' }).ok, false);
});

function armarRuta(e, tR) {
  const r = e.api('guardar', { cambios: {
    clientes: { upsert: [{ id: 'c1', nombre: 'FREUND', activo: true, dirs: [{ id: 'd1', destino: 'SAN SALVADOR', dir: 'MONPEGON' }], quedan: { dias: [2, 4], hora: '8:00 a 11:00' }, pago: null, calNota: '' }] },
    motoristas: { upsert: [{ id: 'm1', nombre: 'José Luis', ruta: 4, activo: true }] },
    rutas: { upsert: [{ id: 'r1', fecha: '2026-12-07', num: 4, motoristaId: 'm1', estado: 'borrador', salida: '', kmIni: '', kmFin: '', pubEn: '', cerrEn: '' }] },
    entregas: { upsert: [
      { id: 'e1', rutaId: 'r1', orden: 1, clienteId: 'c1', dirId: 'd1', tramiteId: 't1', tipoDoc: 'CCF', doc: '8262', monto: 1200, estatus: 'pend', adj: [] },
      { id: 'e2', rutaId: 'r1', orden: 2, clienteId: 'c1', dirId: 'd1', tramiteId: 't2', tipoDoc: 'CCF', doc: '8218', monto: 300, estatus: 'pend', adj: [] }] } },
    logs: [{ a: 'Ruta creada', d: 'Ruta 4' }] }, tR);
  assert.ok(r.ok, r.error);
}

test('el Registrador arma, publica y avisa a Ventas; los textos se guardan sin convertirse', () => {
  const { e } = base();
  const tR = e.entrar('carlos@mcl.com.sv');
  armarRuta(e, tR);
  const r = e.api('guardar', { cambios: { rutas: { upsert: [{ id: 'r1', fecha: '2026-12-07', num: 4, motoristaId: 'm1', estado: 'publicada', pubEn: '7 dic 07:30' }] } },
    correos: [{ asunto: 'Ruta programada: Ruta 4', cuerpo: 'Programación…', para: 'cualquiera@hack.com' }] }, tR);
  assert.ok(r.ok, r.error);
  const m = e.correos.filter(c => /Ruta programada/.test(c.subject)).pop();
  assert.equal(m.to, 'ventas@mcl.com.sv,gerente@mcl.com.sv');   // la lista viene de Config, no de la página
  const d = e.api('cargar', {}, tR).datos;
  assert.equal(d.rutas[0].fecha, '2026-12-07');
  assert.equal(d.entregas[0].monto, 1200);
  assert.deepEqual(d.clientes[0].quedan.dias, [2, 4]);
  assert.ok(d.log.some(l => l.a === 'Ruta creada' && l.u === 'Carlos Ramírez'));
});

test('Ventas solo ve rutas publicadas, sin resultados ni montos, y no puede escribir', () => {
  const { e } = base();
  const tR = e.entrar('carlos@mcl.com.sv');
  armarRuta(e, tR);
  const tV = e.entrar('ventas@mcl.com.sv');
  assert.equal(e.api('cargar', {}, tV).datos.rutas.length, 0);
  e.api('guardar', { cambios: { rutas: { upsert: [{ id: 'r1', fecha: '2026-12-07', num: 4, motoristaId: 'm1', estado: 'publicada' }] },
    entregas: { upsert: [{ id: 'e1', rutaId: 'r1', orden: 1, clienteId: 'c1', dirId: 'd1', tramiteId: 't1', tipoDoc: 'CCF', doc: '8262', monto: 1200, estatus: 'parc', motivo: 'Mercadería dañada', comentario: 'x', responsable: 'Karla', adj: [{ name: 'f.jpg', etapa: 'cierre', url: 'drive:f9' }, { name: 'CCF.pdf', etapa: 'prog', url: 'drive:f8' }] }] } } }, tR);
  const d = e.api('cargar', {}, tV).datos;
  assert.equal(d.rutas.length, 1);
  const x = d.entregas.find(z => z.id === 'e1');
  assert.equal(x.estatus, 'pend'); assert.equal(x.monto, ''); assert.equal(x.responsable, ''); assert.equal(x.adj.length, 1);
  assert.equal(d.res.length, 0); assert.equal(d.log.length, 0); assert.equal(d.usuarios.length, 1);
  assert.match(e.api('guardar', { cambios: { rutas: { upsert: [{ id: 'r9', fecha: '2026-12-08' }] } } }, tV).error, /no puede modificar/);
});

test('resoluciones: segregación de funciones y doble validación por monto', () => {
  const { e } = base();
  const tR = e.entrar('carlos@mcl.com.sv'), tAr = e.entrar('armando@mcl.com.sv'), tS = e.entrar('sofia@mcl.com.sv');
  armarRuta(e, tR);
  e.api('guardar', { cambios: { entregas: { upsert: [{ id: 'e1', rutaId: 'r1', orden: 1, clienteId: 'c1', dirId: 'd1', tramiteId: 't1', tipoDoc: 'CCF', doc: '8262', monto: 1200, estatus: 'parc', motivo: 'M', comentario: 'c', responsable: 'Karla', adj: [] }] } } }, tR);
  // el auditor no registra resoluciones cuando las registra el Registrador
  assert.match(e.api('guardar', { cambios: { res: { upsert: [{ id: 's1', entregaId: 'e1', tipo: 'nc', detalle: 'x' }] } } }, tAr).error, /no registra/);
  assert.ok(e.api('guardar', { cambios: { res: { upsert: [{ id: 's1', entregaId: 'e1', tipo: 'nc', detalle: 'Nota de crédito', por: 'Otro', estado: 'validada' }] } } }, tR).ok);
  let s1 = e.g.leerTabla_('Resoluciones')[0];
  assert.equal(s1.por, 'Carlos Ramírez'); assert.equal(s1.estado, 'por_validar');   // el servidor ignora lo que diga la página
  // el Registrador no puede validar
  assert.match(e.api('guardar', { cambios: { res: { upsert: [Object.assign({}, s1, { estado: 'validada' })] } } }, tR).error, /Solo un auditor/);
  // primera validación (monto 1200 ≥ 1000)
  assert.ok(e.api('guardar', { cambios: { res: { upsert: [Object.assign({}, s1, { estado: 'validada' })] } } }, tAr).ok);
  s1 = e.g.leerTabla_('Resoluciones')[0];
  assert.equal(s1.estado, 'por_validar'); assert.equal(s1.val1.por, 'Armando');
  // el mismo auditor no puede dar la segunda
  assert.match(e.api('guardar', { cambios: { res: { upsert: [Object.assign({}, s1, { estado: 'validada' })] } } }, tAr).error, /otro auditor/);
  assert.ok(e.api('guardar', { cambios: { res: { upsert: [Object.assign({}, s1, { estado: 'validada' })] } } }, tS).ok);
  s1 = e.g.leerTabla_('Resoluciones')[0];
  assert.equal(s1.estado, 'validada'); assert.equal(s1.valPor, 'Sofía López');
});

test('borrados: solo entregas sin resultado y rutas en borrador; catálogos no se borran', () => {
  const { e, tA } = base();
  const tR = e.entrar('carlos@mcl.com.sv');
  armarRuta(e, tR);
  assert.ok(e.api('guardar', { cambios: { entregas: { del: ['e2'] } } }, tR).ok);
  e.api('guardar', { cambios: { entregas: { upsert: [{ id: 'e1', rutaId: 'r1', orden: 1, clienteId: 'c1', estatus: 'comp', adj: [] }] } } }, tR);
  assert.match(e.api('guardar', { cambios: { entregas: { del: ['e1'] } } }, tR).error, /no tienen resultado/);
  e.api('guardar', { cambios: { rutas: { upsert: [{ id: 'r1', fecha: '2026-12-07', num: 4, motoristaId: 'm1', estado: 'publicada' }] } } }, tR);
  assert.match(e.api('guardar', { cambios: { rutas: { del: ['r1'] } } }, tR).error, /borrador/);
  assert.match(e.api('guardar', { cambios: { clientes: { del: ['c1'] } } }, tA).error, /se desactivan/);
  assert.match(e.api('guardar', { cambios: { entregas: { upsert: [{ id: 'e9', rutaId: 'no-existe' }] } } }, tR).error, /no existe/);
});

test('auditoría: hallazgos, revisiones y muestras con autor del servidor', () => {
  const { e } = base();
  const tAr = e.entrar('armando@mcl.com.sv'), tR = e.entrar('carlos@mcl.com.sv');
  assert.ok(e.api('guardar', { cambios: { hall: { upsert: [{ id: 'h1', titulo: 'X', detalle: '', sev: 'alta', responsable: 'Carlos', auditor: 'Armando', estado: 'abierto', por: 'Falso' }] },
    alRev: { upsert: [{ id: 'k1', estado: 'revisada', nota: '', por: 'Falso' }] }, alAsig: { upsert: [{ id: 'k2', auditor: 'Armando' }] },
    muestras: { upsert: [{ id: 'Armando', en: 'x', desc: 'y', items: [{ eid: 'e1', estado: 'pend' }] }] } } }, tAr).ok);
  assert.equal(e.g.leerTabla_('Hallazgos')[0].por, 'Armando');
  assert.equal(e.g.leerTabla_('Revisiones')[0].por, 'Armando');
  assert.match(e.api('guardar', { cambios: { muestras: { upsert: [{ id: 'Sofía López', items: [] }] } } }, tAr).error, /propia muestra/);
  assert.match(e.api('guardar', { cambios: { hall: { upsert: [{ id: 'h1', titulo: 'X', estado: 'cerrado', cierre: '' }] } } }, tAr).error, /cómo se resolvió/);
  assert.match(e.api('guardar', { cambios: { hall: { upsert: [{ id: 'h2' }] } } }, tR).error, /no puede modificar/);
  const d = e.api('cargar', {}, tR).datos;
  assert.equal(d.hall.length, 0);           // el Registrador no ve la auditoría
  assert.equal(e.api('cargar', {}, tAr).datos.hall.length, 1);
});

test('usuarios: solo Administrador y no puede quitarse su propio rol', () => {
  const { e, tA } = base();
  const tR = e.entrar('carlos@mcl.com.sv');
  assert.match(e.api('guardar', { cambios: { usuarios: { upsert: [{ id: 'u2', nombre: 'Carlos', correo: 'carlos@mcl.com.sv', roles: 'Administrador', activo: true }] } } }, tR).error, /no puede modificar/);
  const admin = e.g.leerTabla_('Usuarios').find(u => u.correo === 'admin@mcl.com.sv');
  assert.match(e.api('guardar', { cambios: { usuarios: { upsert: [Object.assign({}, admin, { roles: 'Auditor' })] } } }, tA).error, /propio rol/);
  // desactivar a un usuario corta su sesión de inmediato
  e.api('guardar', { cambios: { usuarios: { upsert: [{ id: 'u2', nombre: 'Carlos Ramírez', correo: 'carlos@mcl.com.sv', roles: 'Registrador', activo: false }] } } }, tA);
  assert.equal(e.api('cargar', {}, tR).codigo, 'sesion');
});

test('adjuntos en Drive con control de acceso', () => {
  const { e } = base();
  const tR = e.entrar('carlos@mcl.com.sv');
  armarRuta(e, tR);
  const up = e.api('subir', { nombre: 'hoja.jpg', mime: 'image/jpeg', base64: Buffer.from('hola').toString('base64') }, tR);
  assert.ok(up.ok, up.error);
  assert.equal(e.api('subir', { nombre: 'x.exe', mime: 'application/x-msdownload', base64: 'aGk=' }, tR).ok, false);
  e.api('guardar', { cambios: { rutas: { upsert: [{ id: 'r1', fecha: '2026-12-07', num: 4, motoristaId: 'm1', estado: 'publicada' }] }, entregas: { upsert: [{ id: 'e1', rutaId: 'r1', orden: 1, clienteId: 'c1', estatus: 'pend', adj: [{ name: 'hoja.jpg', url: up.datos.url, etapa: 'cierre' }] }] } } }, tR);
  assert.equal(Buffer.from(e.api('archivo', { id: up.datos.url }, tR).datos.base64, 'base64').toString(), 'hola');
  const tV = e.entrar('ventas@mcl.com.sv');
  assert.match(e.api('archivo', { id: up.datos.url }, tV).error, /No tiene acceso/);
});

test('recordatorio de cierre y resumen diario', () => {
  const { e } = base();
  const tR = e.entrar('carlos@mcl.com.sv');
  armarRuta(e, tR);
  e.setAhora(new Date('2026-12-07T17:35:00-06:00'));
  e.g.tareasProgramadas();
  assert.ok(e.correos.some(c => /Recordatorio/.test(c.subject) && c.to === 'carlos@mcl.com.sv'));
  const n = e.correos.length; e.g.tareasProgramadas(); assert.equal(e.correos.length, n);   // una vez al día
  e.setAhora(new Date('2026-12-08T07:05:00-06:00'));
  e.g.tareasProgramadas();
  const r = e.correos.find(c => /Resumen diario/.test(c.subject));
  assert.ok(r); assert.match(r.to, /armando@mcl.com.sv/); assert.match(r.to, /admin@mcl.com.sv/);
});

test('asistente: sin clave se apaga; con clave filtra por rol y no envía nombres reales', () => {
  const { e } = base();
  const tR = e.entrar('carlos@mcl.com.sv');
  armarRuta(e, tR);
  assert.equal(e.api('preguntar', { pregunta: 'hola', historial: [] }, tR).datos.sinIA, true);
  e.props.GEMINI_API_KEY = 'K';
  let paso = 0;
  const e2 = e; // reutiliza el entorno con un fetch simulado
  e2.g.UrlFetchApp.fetch = (url, o) => {
    const body = JSON.parse(o.payload);
    paso++;
    const txt = JSON.stringify(body);
    assert.ok(!/FREUND/.test(txt), 'no debe salir el nombre del cliente');
    const resp = paso === 1 ? { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'buscar_entregas', args: { documento: '8262' } } }] } }] }
      : { candidates: [{ content: { role: 'model', parts: [{ text: 'El CCF 8262 es de CLIENTE_01.\nSUGERENCIAS: a | b | c' }] } }] };
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify(resp) };
  };
  const r = e.api('preguntar', { pregunta: '¿De quién es el CCF 8262 de Freund?', historial: [], contexto: { vista: 'dia' } }, tR);
  assert.ok(r.ok, r.error);
  assert.equal(r.datos.texto, 'El CCF 8262 es de FREUND.');
  assert.deepEqual(r.datos.sugerencias, ['a', 'b', 'c']);
});

test('visitas: regresos del mismo día y cadena de reprogramación; Ventas no las ve', () => {
  const { e } = base();
  const tR = e.entrar('carlos@mcl.com.sv');
  armarRuta(e, tR);
  assert.equal(e.g.leerConfig_().autoReprog, false);
  assert.equal(e.g.leerConfig_().visitasComentario, 2);
  const vis = [{ fecha: '2026-12-08', hora: '09:40', motivo: 'Cliente cerrado o ausente', comentario: 'Volvió por la tarde', responsable: 'Bryan' }];
  const r = e.api('guardar', { cambios: {
    rutas: { upsert: [{ id: 'r1', fecha: '2026-12-07', num: 4, motoristaId: 'm1', estado: 'cerrada' }, { id: 'r2', fecha: '2026-12-08', num: 4, motoristaId: 'm1', estado: 'publicada' }] },
    entregas: { upsert: [
      { id: 'e1', rutaId: 'r1', orden: 1, clienteId: 'c1', dirId: 'd1', tramiteId: 't1', tipoDoc: 'CCF', doc: '8262', monto: 1200, estatus: 'nore', motivo: 'Mercadería dañada', comentario: 'x', responsable: 'Karla' },
      { id: 'e2', rutaId: 'r2', orden: 1, clienteId: 'c1', dirId: 'd1', tramiteId: 't1', tipoDoc: 'CCF', doc: '8262', monto: 1200, estatus: 'comp', hora: '15:10', origenId: 'e1', visitas: vis }] },
    res: { upsert: [{ id: 's1', entregaId: 'e1', tipo: 'reprog', detalle: 'Reprogramada y completada el 8 dic en la 3.ª visita.' }] } } }, tR);
  assert.ok(r.ok, r.error);
  const d = e.api('cargar', {}, tR).datos;
  const x = d.entregas.find(z => z.id === 'e2');
  assert.deepEqual(x.visitas, vis);
  assert.equal(x.origenId, 'e1');
  assert.deepEqual(d.entregas.find(z => z.id === 'e1').visitas, []);   // vacío se lee como lista
  assert.equal(d.res[0].estado, 'por_validar');                         // la resolución automática igual pasa por el Auditor
  const tV = e.entrar('ventas@mcl.com.sv');
  const v = e.api('cargar', {}, tV).datos.entregas.find(z => z.id === 'e2');
  assert.deepEqual(v.visitas, []);
});

test('días pasados: no se crean rutas ni se agregan entregas, pero sí se registran y cierran', () => {
  const { e } = base();
  e.setAhora(new Date('2026-12-07T21:00:00-06:00'));
  const tR = e.entrar('carlos@mcl.com.sv');
  armarRuta(e, tR);
  e.setAhora(new Date('2026-12-08T00:30:00-06:00'));   // ya es otro día, la sesión sigue vigente
  assert.match(e.api('guardar', { cambios: { rutas: { upsert: [{ id: 'rX', fecha: '2026-12-07', num: 2, motoristaId: 'm1', estado: 'borrador' }] } } }, tR).error, /ya pasó/);
  assert.match(e.api('guardar', { cambios: { entregas: { upsert: [{ id: 'eX', rutaId: 'r1', orden: 3, clienteId: 'c1', dirId: 'd1', tramiteId: 't1', estatus: 'pend' }] } } }, tR).error, /ya pasó/);
  assert.match(e.api('guardar', { cambios: { rutas: { upsert: [{ id: 'r1', fecha: '2026-12-09', num: 4, motoristaId: 'm1', estado: 'borrador' }] } } }, tR).error, /ya pasó/);
  const ok = e.api('guardar', { cambios: {
    rutas: { upsert: [{ id: 'r1', fecha: '2026-12-07', num: 4, motoristaId: 'm1', estado: 'cerrada', cerrEn: '8 dic 09:00' }] },
    entregas: { upsert: [{ id: 'e1', rutaId: 'r1', orden: 1, clienteId: 'c1', dirId: 'd1', tramiteId: 't1', tipoDoc: 'CCF', doc: '8262', monto: 1200, estatus: 'comp', hora: '10:00' }] } } }, tR);
  assert.ok(ok.ok, ok.error);
  assert.ok(e.api('guardar', { cambios: { rutas: { upsert: [{ id: 'r9', fecha: '2026-12-08', num: 1, motoristaId: 'm1', estado: 'borrador' }] } } }, tR).ok);
});
