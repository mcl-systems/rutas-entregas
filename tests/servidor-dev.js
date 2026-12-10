// Servidor local de desarrollo: sirve la página y ejecuta el backend de Apps Script con el simulador.
// Uso: node tests/servidor-dev.js [puerto]   →  http://localhost:8787
// Crea usuarios de prueba: admin@mcl.com.sv, carlos@mcl.com.sv (Registrador), armando@ y sofia@ (Auditores), ventas@ (Ventas).
// Los códigos de acceso se ven en http://localhost:8787/__correos
const http = require('http');
const fs = require('fs');
const path = require('path');
const { crearEntorno } = require('./gas-mock');

const puerto = Number(process.argv[2] || process.env.PORT || 8787);
const env = crearEntorno({ ahora: new Date() });
const reloj = setInterval(() => env.setAhora(new Date()), 1000);
env.g.instalar();
env.g.crearAdministrador('admin@mcl.com.sv', 'Administración');
const tA = env.entrar('admin@mcl.com.sv');
env.api('guardar', { cambios: {
  usuarios: { upsert: [
    { id: 'u2', nombre: 'Carlos Ramírez', correo: 'carlos@mcl.com.sv', roles: 'Registrador', activo: true },
    { id: 'u3', nombre: 'Armando', correo: 'armando@mcl.com.sv', roles: 'Auditor', activo: true },
    { id: 'u4', nombre: 'Sofía López', correo: 'sofia@mcl.com.sv', roles: 'Auditor', activo: true },
    { id: 'u5', nombre: 'Lista de Ventas', correo: 'ventas@mcl.com.sv', roles: 'Ventas', activo: true }] },
  clientes: { upsert: [
    { id: 'c1', nombre: 'FREUND', activo: true, dirs: [{ id: 'c1d1', destino: 'SAN SALVADOR', dir: 'MONPEGON MEJICANOS SAN SALVADOR' }, { id: 'c1d2', destino: 'SANTA TECLA', dir: 'Sucursal de prueba' }], quedan: { dias: [2, 4], hora: '8:00 a 11:00' }, pago: { dias: [5], hora: '14:00 a 16:00' }, calNota: '' },
    { id: 'c2', nombre: 'H&M SOLUTIONS', activo: true, dirs: [{ id: 'c2d1', destino: 'SAN SALVADOR', dir: 'FINAL 49 AV NORTE COL. ATONAL' }], quedan: null, pago: { dias: [1, 3], hora: '9:00 a 12:00' }, calNota: '' }] },
  motoristas: { upsert: [{ id: 'm1', nombre: 'José Luis', ruta: 4, activo: true }, { id: 'm2', nombre: 'Héctor', ruta: 1, activo: true }] },
  config: { ventasCorreos: 'ventas@mcl.com.sv', autoDominio: true, dominio: 'mcl.com.sv' } } }, tA);
env.correos.length = 0;

const web = path.join(__dirname, '..', 'web');
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'POST' && req.url === '/api') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const out = env.g.doPost({ postData: { contents: body } }).getContent();
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(out);
    });
    return;
  }
  if (req.url === '/__correos') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(env.correos)); return; }
  if (req.url === '/__hojas') { const o = {}; Object.keys(env.hojas).forEach(n => { o[n] = env.g.leerTabla_(n); }); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); return; }
  if (req.url.startsWith('/js/config.js')) { res.writeHead(200, { 'Content-Type': tipos['.js'] }); res.end("window.APP_CONFIG={API_URL:'/api',GOOGLE_CLIENT_ID:''};"); return; }
  const f = path.join(web, decodeURIComponent(req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]));
  if (!f.startsWith(web) || !fs.existsSync(f)) { res.writeHead(404); res.end('No encontrado'); return; }
  res.writeHead(200, { 'Content-Type': tipos[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
}).listen(puerto, () => console.log('Rutas y Entregas (desarrollo) en http://localhost:' + puerto));
process.on('SIGTERM', () => { clearInterval(reloj); process.exit(0); });
