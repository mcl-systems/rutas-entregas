// Simulador mínimo de los servicios de Google Apps Script para probar el backend en Node.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function crearHoja(nombre) {
  let filas = [];
  const hoja = {
    getName: () => nombre,
    getLastRow: () => { let n = filas.length; while (n > 0 && filas[n - 1].every(v => v === '' || v == null)) n--; return n; },
    getMaxRows: () => Math.max(1000, filas.length),
    setFrozenRows: () => {},
    deleteRow: (r) => { filas.splice(r - 1, 1); },
    getDataRange: () => hoja.getRange(1, 1, Math.max(1, hoja.getLastRow()), Math.max(1, ...filas.map(f => f.length))),
    getRange: (r, c, nr = 1, nc = 1) => {
      const rango = {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const f = filas[r - 1 + i] || []; const v = f[c - 1 + j]; return v === undefined ? '' : v; })),
        setValues: (vals) => { vals.forEach((f, i) => { const fila = filas[r - 1 + i] || (filas[r - 1 + i] = []); f.forEach((v, j) => { fila[c - 1 + j] = v; }); }); for (let i = 0; i < filas.length; i++) if (!filas[i]) filas[i] = []; return rango; },
        setNumberFormat: () => rango, setFontWeight: () => rango, setBackground: () => rango, setFontColor: () => rango
      };
      return rango;
    },
    _filas: () => filas
  };
  return hoja;
}

function crearEntorno(opts = {}) {
  const hojas = {};
  const cache = {}, props = Object.assign({}, opts.props || {});
  const correos = [], archivos = {}, fetches = [];
  let ahora = opts.ahora || new Date('2026-12-07T15:00:00-06:00');
  const libro = {
    getSheetByName: (n) => hojas[n] || null,
    insertSheet: (n) => (hojas[n] = crearHoja(n)),
    getSheets: () => Object.values(hojas),
    deleteSheet: (h) => { delete hojas[h.getName()]; }
  };
  const fmt = (d, tz, f) => {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/El_Salvador', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).reduce((o, x) => (o[x.type] = x.value, o), {});
    const h = p.hour === '24' ? '00' : p.hour;
    return f.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', h).replace('mm', p.minute);
  };
  class FechaSim extends Date { constructor(...a) { if (a.length) super(...a); else super(ahora.getTime()); } static now() { return ahora.getTime(); } }
  const g = {
    console, JSON, Math, String, Number, Object, Array, RegExp, Error, Boolean, isNaN, parseInt, encodeURIComponent,
    Date: FechaSim,
    SpreadsheetApp: { getActive: () => libro, getUi: () => ({ alert: () => {} }) },
    CacheService: { getScriptCache: () => ({ get: k => (cache[k] && cache[k].exp > ahora.getTime() ? cache[k].v : null), put: (k, v, s) => { cache[k] = { v: String(v), exp: ahora.getTime() + (s || 600) * 1000 }; }, remove: k => { delete cache[k]; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    MailApp: { sendEmail: (a, b, c) => { correos.push(typeof a === 'object' ? a : { to: a, subject: b, body: c }); } },
    UrlFetchApp: { fetch: (url, o) => { fetches.push({ url, o }); const r = (opts.fetch || (() => ({ code: 404, body: '{}' })))(url, o); return { getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) }; } },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { createTextOutput: (t) => ({ _t: t, setMimeType() { return this; }, getContent() { return this._t; } }), MimeType: { JSON: 'json' } },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger: () => {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => {} }) }) }) },
    DriveApp: {
      createFolder: (n) => ({ getId: () => 'carpeta1', createFile: g.DriveApp._crear }),
      getFolderById: (id) => ({ getId: () => id, createFile: g.DriveApp._crear }),
      _crear: (blob) => { const id = 'f' + Object.keys(archivos).length; archivos[id] = blob; return { getId: () => id, setDescription: () => {} }; },
      getFileById: (id) => { const b = archivos[id]; if (!b) throw new Error('no existe'); return { getName: () => b.name, getBlob: () => ({ getContentType: () => b.mime, getBytes: () => b.bytes }) }; }
    },
    Utilities: {
      formatDate: fmt, getUuid: () => crypto.randomUUID(), sleep: () => {},
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (alg, t) => Array.from(crypto.createHash('sha256').update(t).digest()).map(b => (b > 127 ? b - 256 : b)),
      base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
      base64Encode: (b) => Buffer.from(b.map(x => x & 255)).toString('base64'),
      base64EncodeWebSafe: (s) => Buffer.from(String(s)).toString('base64url'),
      newBlob: (bytes, mime, name) => ({ bytes, mime, name })
    }
  };
  vm.createContext(g);
  const dir = path.join(__dirname, '..', 'apps-script');
  fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort().forEach(f => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), g, { filename: f }));
  const api = (accion, datos, token) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify({ accion, datos, token }) } }).getContent());
  return {
    g, api, correos, fetches, props, hojas, archivos,
    setAhora: (d) => { ahora = d; },
    codigoDe: (correo) => { const m = correos.filter(c => c.to === correo).pop(); return m && (m.subject.match(/(\d{6})/) || [])[1]; },
    entrar: (correo) => { const r1 = api('enviarCodigo', { correo }); if (!r1.ok) throw new Error(r1.error); const code = correos.filter(c => c.to === correo.toLowerCase()).pop().subject.match(/(\d{6})/)[1]; const r2 = api('verificarCodigo', { correo, codigo: code }); if (!r2.ok) throw new Error(r2.error); return r2.datos.token; }
  };
}

module.exports = { crearEntorno };
