// Local mock of the Fast Chili API. Runs the REAL Code.gs against an in-memory
// SpreadsheetApp/LockService/Utilities/ContentService stub, so behaviour is identical.
// Usage: node mock_server.js   (port 8787; static files from repo root)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const TZ = 'America/Cancun';
const WEB = path.join(__dirname, '..');

function parts(d) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const o = {}; f.forEach(p => { o[p.type] = p.value; }); return o;
}
const fmt = (d, _tz, pat) => { const p = parts(d);
  return pat.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute); };

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const out = [];
    for (let i = 0; i < this.nr; i++) { const row = [];
      for (let j = 0; j < this.nc; j++) { const v = (this.sh.d[this.r - 1 + i] || [])[this.c - 1 + j]; row.push(v === undefined ? '' : v); }
      out.push(row); }
    return out; }
  setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => this.sh.set(this.r + i, this.c + j, v))); }
  setValue(v) { this.sh.set(this.r, this.c, v); }
}
class Sheet {
  constructor(name) { this.name = name; this.d = []; }
  set(r, c, v) { while (this.d.length < r) this.d.push([]); const row = this.d[r - 1]; while (row.length < c) row.push(''); row[c - 1] = v; }
  getLastRow() { return this.d.length; }
  getLastColumn() { return this.d.reduce((m, r) => Math.max(m, r.length), 0); }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  appendRow(arr) { this.d.push(arr.slice()); }
  deleteRow(i) { this.d.splice(i - 1, 1); }
  deleteRows(i, n) { this.d.splice(i - 1, n); }
}
function makeSS() {
  const sheets = {};
  return { getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = new Sheet(n)), _sheets: sheets };
}

function createApi() {
  const ss = makeSS();
  let locked = false;
  // CacheService stub: 100KB per value, TTL honoured, call counters for tests
  const store = new Map();
  const cache = { stats: { get: 0, put: 0 },
    get(k) { this.stats.get++; const e = store.get(k); if (!e || e.exp < Date.now()) return null; return e.v; },
    getAll(ks) { const o = {}; ks.forEach(k => { const v = this.get(k); if (v !== null) o[k] = v; }); return o; },
    put(k, v, ttl) { if (String(v).length > 100000) throw new Error('Argument too large'); this.stats.put++; store.set(k, { v: String(v), exp: Date.now() + (ttl || 600) * 1000 }); },
    putAll(o, ttl) { Object.keys(o).forEach(k => this.put(k, o[k], ttl)); },
    remove(k) { store.delete(k); }, _store: store };
  const sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: { getScriptLock: () => ({
      waitLock() { if (locked) throw new Error('timeout'); locked = true; }, releaseLock() { locked = false; } }) },
    Utilities: { formatDate: fmt },
    CacheService: { getScriptCache: () => cache },
    ContentService: { MimeType: { JSON: 'json' },
      createTextOutput: s => ({ s, setMimeType() { return this; }, getContent() { return this.s; } }) },
    Math, JSON, Date, Number, String, Object, Array, Error, RegExp,
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), sandbox, { filename: 'Code.gs' });
  const call = req => JSON.parse(sandbox.doPost({ postData: { contents: typeof req === 'string' ? req : JSON.stringify(req) } }).getContent());
  return { sandbox, ss, call, cache };
}

function tomorrow() { const t = new Date(Date.now() + 86400000); const p = parts(t); return `${p.year}-${p.month}-${p.day}`; }

function seeded() {
  const api = createApi();
  const { sandbox, ss, call } = api;
  sandbox.setup();
  const set = (tab, obj) => sandbox.append_(tab, obj);
  const csv = fs.readFileSync(path.join(__dirname, 'seed', 'Productos.csv'), 'utf8').trim().split(/\r?\n/);
  const head = csv[0].split(',');
  csv.slice(1).forEach(l => { const v = l.split(','); const o = {}; head.forEach((h, i) => { o[h] = v[i] === undefined ? '' : v[i]; });
    o.unidades = o.unidades; set('Productos', o); });
  set('Clientes', { id: 'C001', nombre: 'Aminah', token: 'demo-aminah', secciones: 'Cocina,Bar', whatsapp: '529831112233', factura: 'NO', ubicacion: 'https://maps.google.com/?q=18.676,-88.395', activo: 'SI' });
  set('Clientes', { id: 'C002', nombre: 'Hotel Cristalino', token: 'demo-cristalino', secciones: '', whatsapp: '529834445566', factura: 'SI', ubicacion: 'https://maps.google.com/?q=18.68,-88.39', activo: 'SI' });
  sandbox.cfgSet_('STAFF_KEY', 'demo-staff');
  sandbox.cfgSet_('DRIVER_KEY', 'demo-driver');
  const e = tomorrow();
  const it = (pid, n, u, c) => ({ producto_id: pid, nombre: n, unidad: u, cantidad: c });
  call({ action: 'client.submit', token: 'demo-aminah', order: { seccion: 'Cocina', entrega: e, nota: '', items: [it('P001', 'Aceite Patrona 20 Lts', 'pza', 2), it('P002', 'Aceite Vegetal 1 Lt', 'pza', 6)] } });
  call({ action: 'client.submit', token: 'demo-aminah', order: { seccion: 'Bar', entrega: e, nota: 'Entregar temprano', items: [it('P004', 'Aceitunas Negras', 'pza', 3), it('', 'Limon persa especial', 'kg', 5)] } });
  call({ action: 'client.submit', token: 'demo-cristalino', order: { seccion: '', entrega: e, nota: '', items: [it('P001', 'Aceite Patrona 20 Lts', 'pza', 4), it('P004', 'Aceitunas Negras', 'pza', 2.5)] } });
  call({ action: 'client.submit', token: 'demo-cristalino', order: { seccion: '', entrega: e, nota: 'Solo nota de prueba', items: [] } });
  return api;
}

function startServer(port) {
  const api = seeded();
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
  const srv = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    if (req.method === 'POST') {
      let b = ''; req.on('data', c => { b += c; });
      req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(api.call(b))); });
      return;
    }
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = path.normalize(path.join(WEB, p));
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(ok => srv.listen(port, () => ok({ srv, api })));
}

module.exports = { startServer, tomorrow };
if (require.main === module) startServer(8787).then(() => console.log('Mock Fast Chili API on http://localhost:8787 (demo-aminah, demo-cristalino, demo-staff, demo-driver)'));
