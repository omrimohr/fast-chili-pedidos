/** Fast Chili Pedidos - Google Apps Script backend. Contract: app/API.md */
var TZ = 'America/Cancun';
var TABS = {
  Productos: ['id', 'nombre', 'categoria', 'unidades', 'marca', 'presentacion', 'visible', 'precio_lista', 'revisar', 'unidades_chicas'],
  Clientes: ['id', 'nombre', 'token', 'secciones', 'whatsapp', 'factura', 'ubicacion', 'activo'],
  Pedidos: ['numero', 'cliente_id', 'cliente', 'seccion', 'creado', 'editado', 'entrega', 'estado', 'nota', 'entregado_en'],
  Lineas: ['numero', 'idx', 'producto_id', 'nombre', 'unidad', 'cantidad', 'nuevo', 'empacado'],
  Compras: ['entrega', 'clave', 'comprado'],
  Config: ['clave', 'valor']
};
var ESTADOS = ['nuevo', 'preparado', 'entregado'];

// ---------- entry points ----------
function doGet() { MEMO_ = {}; SHEETS_ = {}; return json_({ ok: true, msg: 'Fast Chili API' }); }

function doPost(e) {
  MEMO_ = {}; SHEETS_ = {};
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '');
    var h = ACTIONS[req.action];
    if (!h) throw new Error('Acción desconocida');
    return json_(h(req));
  } catch (err) {
    var m = String(err && err.message || err);
    if (/JSON/.test(m)) m = 'Solicitud inválida';
    return json_({ ok: false, error: m });
  }
}

var ACTIONS = {
  'client.init': function (r) { return clientInit_(r); },
  'client.submit': function (r) { return locked_(function () { return clientSubmit_(r); }); },
  'client.addSection': function (r) { return locked_(function () { return addSection_(r); }); },
  'staff.day': function (r) { return staffDay_(r); },
  'staff.pack': function (r) { return locked_(function () { return staffPack_(r); }); },
  'staff.status': function (r) { return locked_(function () { return staffStatus_(r); }); },
  'staff.bought': function (r) { return locked_(function () { return staffBought_(r); }); },
  'staff.clients': function (r) { return staffClients_(r); },
  'staff.clientSave': function (r) { return locked_(function () { return staffClientSave_(r); }); }
};

// ---------- setup (run once from the editor; idempotent) ----------
function setup() {
  MEMO_ = {}; SHEETS_ = {};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABS).forEach(function (name) {
    var s = ss.getSheetByName(name) || ss.insertSheet(name);
    var want = TABS[name];
    var have = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) : [];
    want.forEach(function (h) {
      if (have.indexOf(h) < 0) { s.getRange(1, have.length + 1).setValue(h); have.push(h); }
    });
  });
  MEMO_ = {}; SHEETS_ = {};
  var defaults = { STAFF_KEY: rnd_(10), DRIVER_KEY: rnd_(10), NEXT_NUM: 1, PREFIJO: 'FC-' };
  var cfg = read_('Config');
  var seen = {};
  cfg.rows.forEach(function (r) { seen[r.clave] = true; });
  Object.keys(defaults).forEach(function (k) { if (!seen[k]) append_('Config', { clave: k, valor: defaults[k] }); });
  read_('Clientes').rows.forEach(function (c) {
    if (!String(c.token).trim()) update_('Clientes', c._row, { token: rnd_(12) });
  });
  return 'OK';
}

// ---------- client actions ----------
function clientInit_(r) {
  var c = clientAuth_(r.token);
  ensureChicas_();
  var cat = catalog_();
  var visible = {};
  var products = cat.p.map(function (a) {
    visible[a[0]] = true;
    return { id: a[0], nombre: a[1], categoria: a[2], unidades: list_(a[3]), marca: a[4], presentacion: a[5] };
  });
  var mine = ordersOf_(c.id);
  var mineNums = {}, freq = {}, order = [];
  mine.forEach(function (o) { mineNums[o.numero] = true; });
  read_('Lineas').rows.forEach(function (l) {
    var pid = String(l.producto_id);
    if (!mineNums[l.numero] || !pid || !visible[pid]) return;
    if (!freq[pid]) { freq[pid] = 0; order.push(pid); }
    freq[pid]++;
  });
  order.sort(function (a, b) { return freq[b] - freq[a]; }); // stable: ties keep first-seen order
  mine.sort(function (a, b) { return a.numero < b.numero ? 1 : -1; });
  return { ok: true,
    client: { id: c.id, nombre: c.nombre, secciones: list_(c.secciones) },
    products: products, top: order.slice(0, 5),
    orders: withItems_(mine.slice(0, 30)) };
}

// ---------- product catalog (cached) ----------
// Visible products as compact arrays [id, nombre, categoria, unidades(csv), marca, presentacion], plus the
// categoria of every product (for staff.day). Smaller units (g, ml) are appended here unless unidades_chicas = NO.
var CACHE_TTL = 600, CACHE_CHUNK = 80000;

function smallUnits_(units, chicas) {
  if (String(chicas).trim().toUpperCase() === 'NO') return units;
  var out = units.slice();
  if (units.indexOf('kg') >= 0 && out.indexOf('g') < 0) out.push('g');
  if ((units.indexOf('lt') >= 0 || units.indexOf('l') >= 0) && out.indexOf('ml') < 0) out.push('ml');
  return out;
}

// Make sure the Productos tab has the unidades_chicas header (no need to run setup). The "already checked" flag is
// cached for 6 h, so normal requests only pay one cache read; the header is appended (under the lock) only when missing.
function ensureChicas_() {
  var cache = CacheService.getScriptCache();
  try { if (cache.get('hdr:chicas')) return; } catch (e) { /* ignore */ }
  if (sheet_('Productos').headers.indexOf('unidades_chicas') < 0) {
    locked_(function () {
      var s = sheet_('Productos').sheet;
      var have = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) : [];
      if (have.indexOf('unidades_chicas') < 0) s.getRange(1, have.length + 1).setValue('unidades_chicas');
      delete SHEETS_.Productos; delete MEMO_.Productos;
    });
  }
  try { cache.put('hdr:chicas', '1', 21600); } catch (e) { /* ignore */ }
}

function catalogKey_() { // changes when the owner bumps Config CATALOG_VER or adds/removes product rows
  return 'cat:' + (cfgGet_('CATALOG_VER') || '0') + ':' + sheet_('Productos').sheet.getLastRow();
}

function catalog_() {
  var cache = CacheService.getScriptCache(), key = catalogKey_();
  try {
    var n = Number(cache.get(key + ':n'));
    if (n > 0) {
      var ks = [], i;
      for (i = 0; i < n; i++) ks.push(key + ':' + i);
      var got = cache.getAll(ks), txt = '';
      for (i = 0; i < n; i++) { if (got[ks[i]] === undefined || got[ks[i]] === null) { txt = ''; break; } txt += got[ks[i]]; }
      if (txt) return JSON.parse(txt);
    }
  } catch (e) { /* cache problems must never break the app */ }
  var cat = { p: [], c: {} };
  read_('Productos').rows.forEach(function (p) {
    var id = String(p.id);
    cat.c[id] = String(p.categoria);
    if (!isSi_(p.visible)) return;
    cat.p.push([id, p.nombre, p.categoria, smallUnits_(list_(p.unidades), p.unidades_chicas).join(','), p.marca, p.presentacion]);
  });
  try {
    var txt2 = JSON.stringify(cat), parts = {}, m = 0;
    for (var o = 0; o < txt2.length; o += CACHE_CHUNK) parts[key + ':' + (m++)] = txt2.substr(o, CACHE_CHUNK);
    parts[key + ':n'] = String(m);
    cache.putAll(parts, CACHE_TTL);
  } catch (e) { /* ignore */ }
  return cat;
}

function clientSubmit_(r) {
  var c = clientAuth_(r.token);
  var o = r.order || {};
  var seccion = String(o.seccion || '').trim();
  var entrega = String(o.entrega || '');
  var nota = String(o.nota || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entrega)) throw new Error('Fecha de entrega inválida');
  if (seccion) seccion = ensureSection_(c, seccion);
  var items = (o.items || []).map(function (it, i) {
    var cant = Number(it.cantidad), nombre = String(it.nombre || '').trim();
    var pid = String(it.producto_id || '');
    if (!nombre) throw new Error('Falta el nombre del producto');
    if (!(cant > 0)) throw new Error('Cantidad inválida en ' + nombre);
    return { numero: '', idx: i, producto_id: pid, nombre: nombre, unidad: String(it.unidad || ''),
      cantidad: cant, nuevo: yn_(!!it.nuevo || !pid), empacado: 'NO' };
  });
  if (!items.length && !nota) throw new Error('El pedido está vacío');

  var numero, ts = now_();
  if (o.numero) {
    var p = findOrder_(o.numero);
    if (!p || String(p.cliente_id) !== String(c.id)) throw new Error('Pedido no encontrado');
    if (p.estado === 'entregado') throw new Error('El pedido ya fue entregado');
    numero = p.numero;
    update_('Pedidos', p._row, { seccion: seccion, entrega: entrega, nota: nota, editado: ts, estado: 'nuevo' });
    deleteLines_(numero);
  } else {
    var n = Number(cfgGet_('NEXT_NUM')) || 1;
    numero = String(cfgGet_('PREFIJO') || 'FC-') + ('0000' + n).slice(-Math.max(4, String(n).length));
    cfgSet_('NEXT_NUM', n + 1);
    append_('Pedidos', { numero: numero, cliente_id: c.id, cliente: c.nombre, seccion: seccion, creado: ts,
      editado: '', entrega: entrega, estado: 'nuevo', nota: nota, entregado_en: '' });
  }
  items.forEach(function (it) { it.numero = numero; });
  appendRows_('Lineas', items);
  return { ok: true, order: withItems_([findOrder_(numero)])[0], secciones: list_(c.secciones) };
}

// Returns the canonical name of a section, adding it to the client's list if missing.
function ensureSection_(c, s) {
  s = String(s || '').trim();
  if (!s || s.length > 30 || s.indexOf(',') >= 0) throw new Error('Nombre de sección inválido');
  var secs = list_(c.secciones);
  var low = s.toLowerCase();
  for (var i = 0; i < secs.length; i++) if (secs[i].toLowerCase() === low) return secs[i];
  secs.push(s);
  c.secciones = secs.join(',');
  update_('Clientes', c._row, { secciones: c.secciones });
  return s;
}

function addSection_(r) {
  var c = clientAuth_(r.token);
  ensureSection_(c, r.seccion);
  return { ok: true, secciones: list_(c.secciones) };
}

// ---------- staff actions ----------
function clientOut_(c) {
  return { id: String(c.id), nombre: String(c.nombre), token: String(c.token), secciones: list_(c.secciones),
    whatsapp: String(c.whatsapp || '').replace(/^'/, ''), ubicacion: String(c.ubicacion || ''), factura: isSi_(c.factura), activo: isSi_(c.activo) };
}

function staffClients_(r) {
  if (staffAuth_(r.key) !== 'emiliano') throw new Error('Sin permiso');
  var list = read_('Clientes').rows.filter(function (c) { return String(c.nombre).trim(); }).map(clientOut_);
  list.sort(function (a, b) { return (b.activo - a.activo) || a.nombre.localeCompare(b.nombre); });
  return { ok: true, clients: list };
}

function staffClientSave_(r) {
  if (staffAuth_(r.key) !== 'emiliano') throw new Error('Sin permiso');
  var c = r.client || {};
  var t = read_('Clientes');
  var cur = c.id ? t.rows.filter(function (x) { return String(x.id) === String(c.id); })[0] : null;
  if (c.id && !cur) throw new Error('Cliente no encontrado');
  var obj = {};
  if (c.nombre !== undefined) {
    var n = String(c.nombre).trim();
    if (!n) throw new Error('Escribe el nombre del negocio');
    var dup = t.rows.some(function (x) { return String(x.nombre).trim().toLowerCase() === n.toLowerCase() && (!cur || x._row !== cur._row); });
    if (dup) throw new Error('Ya existe un cliente con ese nombre');
    obj.nombre = n;
  }
  if (c.secciones !== undefined) obj.secciones = (Array.isArray(c.secciones) ? c.secciones : list_(c.secciones)).map(function (x) { return String(x).trim(); }).filter(Boolean).join(',');
  if (c.whatsapp !== undefined) { var w = String(c.whatsapp).replace(/[^0-9+]/g, ''); obj.whatsapp = w ? "'" + w : ''; }
  if (c.ubicacion !== undefined) obj.ubicacion = String(c.ubicacion).trim();
  if (c.factura !== undefined) obj.factura = yn_(!!c.factura);
  if (c.activo !== undefined) obj.activo = yn_(!!c.activo);
  if (cur) {
    update_('Clientes', cur._row, obj);
  } else {
    if (!obj.nombre) throw new Error('Escribe el nombre del negocio');
    var max = 0;
    t.rows.forEach(function (x) { var m = /^C(\d+)$/.exec(String(x.id)); if (m) max = Math.max(max, +m[1]); });
    obj.id = 'C' + ('00' + (max + 1)).slice(-3);
    obj.token = rnd_(12);
    if (obj.activo === undefined) obj.activo = 'SI';
    if (obj.factura === undefined) obj.factura = 'NO';
    append_('Clientes', obj);
  }
  var saved = read_('Clientes').rows.filter(function (x) { return String(x.id) === String(cur ? cur.id : obj.id); })[0];
  return { ok: true, client: clientOut_(saved) };
}
function staffDay_(r) {
  var role = staffAuth_(r.key);
  var entrega = String(r.entrega || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entrega)) throw new Error('Fecha inválida');
  ensureChicas_();
  var counts = {}, t0 = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd').split('-'), i;
  for (i = 0; i < 8; i++) counts[new Date(Date.UTC(+t0[0], +t0[1] - 1, +t0[2] + i)).toISOString().slice(0, 10)] = 0;
  read_('Pedidos').rows.forEach(function (p) { if (counts[p.entrega] !== undefined) counts[p.entrega]++; });
  var orders = withItems_(read_('Pedidos').rows.filter(function (p) { return p.entrega === entrega; })
    .sort(function (a, b) { return a.numero < b.numero ? -1 : 1; }));
  var bought = {};
  read_('Compras').rows.forEach(function (x) { if (x.entrega === entrega && isSi_(x.comprado)) bought[x.clave] = true; });
  var ids = {}, clients = {};
  orders.forEach(function (o) { ids[o.cliente_id] = true; });
  read_('Clientes').rows.forEach(function (c) {
    if (ids[c.id]) clients[c.id] = { whatsapp: String(c.whatsapp), ubicacion: String(c.ubicacion) };
  });
  var cats = {}, all = catalog_().c;
  orders.forEach(function (o) { o.items.forEach(function (it) { if (it.producto_id && all[it.producto_id] !== undefined) cats[it.producto_id] = all[it.producto_id]; }); });
  return { ok: true, role: role, orders: orders, bought: bought, clients: clients, categories: cats, counts: counts };
}

function staffPack_(r) {
  if (staffAuth_(r.key) !== 'emiliano') throw new Error('Sin permiso');
  var l = read_('Lineas').rows.filter(function (x) { return x.numero === r.numero && Number(x.idx) === Number(r.idx); })[0];
  if (!l) throw new Error('Línea no encontrada');
  update_('Lineas', l._row, { empacado: yn_(!!r.empacado) });
  return { ok: true, order: withItems_([findOrder_(r.numero)])[0] };
}

function staffStatus_(r) {
  var role = staffAuth_(r.key);
  if (ESTADOS.indexOf(r.estado) < 0) throw new Error('Estado inválido');
  if (role === 'reparto' && r.estado === 'nuevo') throw new Error('Sin permiso');
  var p = findOrder_(r.numero);
  if (!p) throw new Error('Pedido no encontrado');
  update_('Pedidos', p._row, { estado: r.estado, entregado_en: r.estado === 'entregado' ? now_() : '' });
  return { ok: true, order: withItems_([findOrder_(r.numero)])[0] };
}

function staffBought_(r) {
  if (staffAuth_(r.key) !== 'emiliano') throw new Error('Sin permiso');
  var entrega = String(r.entrega || ''), clave = String(r.clave || '');
  if (!entrega || !clave) throw new Error('Datos incompletos');
  var row = read_('Compras').rows.filter(function (x) { return x.entrega === entrega && x.clave === clave; })[0];
  if (row) update_('Compras', row._row, { comprado: yn_(!!r.comprado) });
  else append_('Compras', { entrega: entrega, clave: clave, comprado: yn_(!!r.comprado) });
  return { ok: true };
}

// ---------- auth ----------
function clientAuth_(token) {
  token = String(token || '').trim();
  var c = token && read_('Clientes').rows.filter(function (x) { return String(x.token) === token; })[0];
  if (!c || !isSi_(c.activo)) throw new Error('Enlace no válido');
  return c;
}

function staffAuth_(key) {
  key = String(key || '');
  if (key && key === String(cfgGet_('STAFF_KEY'))) return 'emiliano';
  if (key && key === String(cfgGet_('DRIVER_KEY'))) return 'reparto';
  throw new Error('Clave inválida');
}

// ---------- order helpers ----------
function ordersOf_(clienteId) {
  return read_('Pedidos').rows.filter(function (p) { return String(p.cliente_id) === String(clienteId); });
}

function findOrder_(numero) {
  return read_('Pedidos').rows.filter(function (p) { return p.numero === numero; })[0];
}

function withItems_(pedidos) {
  var by = {};
  read_('Lineas').rows.forEach(function (l) { (by[l.numero] = by[l.numero] || []).push(l); });
  return pedidos.map(function (p) {
    var items = (by[p.numero] || []).sort(function (a, b) { return Number(a.idx) - Number(b.idx); }).map(function (l) {
      return { producto_id: String(l.producto_id), nombre: l.nombre, unidad: String(l.unidad), cantidad: Number(l.cantidad),
        nuevo: isSi_(l.nuevo), empacado: isSi_(l.empacado) };
    });
    return { numero: p.numero, cliente_id: String(p.cliente_id), cliente: p.cliente, seccion: String(p.seccion),
      creado: p.creado, editado: p.editado, entrega: p.entrega, estado: p.estado, nota: String(p.nota),
      entregado_en: p.entregado_en, items: items };
  });
}

function deleteLines_(numero) { // delete in contiguous runs (an order's lines are normally one block)
  var t = read_('Lineas'), runs = [];
  t.rows.forEach(function (l) {
    if (l.numero !== numero) return;
    var last = runs[runs.length - 1];
    if (last && last[0] + last[1] === l._row) last[1]++; else runs.push([l._row, 1]);
  });
  for (var i = runs.length - 1; i >= 0; i--) t.sheet.deleteRows(runs[i][0], runs[i][1]);
  if (runs.length) delete MEMO_['Lineas'];
}

// ---------- sheet helpers (columns found by header name) ----------
var MEMO_ = {};   // per-request cache of tab reads (globals reset on every Apps Script execution)
var SHEETS_ = {}; // per-request sheet handles + headers

function sheet_(name) {
  var o = SHEETS_[name];
  if (!o) {
    var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    if (!s) throw new Error('Falta la hoja ' + name + ' (ejecuta setup)');
    o = SHEETS_[name] = { sheet: s, headers: s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) };
  }
  return o;
}

function read_(name) {
  if (MEMO_[name]) return MEMO_[name];
  var o = sheet_(name), s = o.sheet, h = o.headers;
  var n = s.getLastRow(), rows = [];
  if (n > 1) {
    s.getRange(2, 1, n - 1, h.length).getValues().forEach(function (v, i) {
      var r = { _row: i + 2 };
      h.forEach(function (k, j) { r[k] = cell_(v[j]); });
      rows.push(r);
    });
  }
  return (MEMO_[name] = { sheet: s, headers: h, rows: rows });
}

function cell_(v) { // Sheets may turn "2026-12-14" text into a Date; bring it back to text
  if (v instanceof Date) {
    var f = Utilities.formatDate(v, TZ, 'yyyy-MM-dd HH:mm');
    return f.slice(11) === '00:00' ? f.slice(0, 10) : f;
  }
  return v === null || v === undefined ? '' : v;
}

function append_(name, obj) { appendRows_(name, [obj]); }

// Writes all rows with ONE setValues call; keeps the memoized read (if any) in sync.
function appendRows_(name, objs) {
  if (!objs.length) return;
  var o = sheet_(name), h = o.headers, memo = MEMO_[name];
  var first = o.sheet.getLastRow() + 1;
  o.sheet.getRange(first, 1, objs.length, h.length).setValues(objs.map(function (obj) {
    return h.map(function (k) { return obj[k] === undefined ? '' : obj[k]; });
  }));
  if (memo) objs.forEach(function (obj, i) {
    var r = { _row: first + i };
    h.forEach(function (k) { r[k] = obj[k] === undefined ? '' : cell_(obj[k]); });
    memo.rows.push(r);
  });
}

function update_(name, row, obj) {
  var o = sheet_(name), h = o.headers;
  var rng = o.sheet.getRange(row, 1, 1, h.length);
  var cur = rng.getValues()[0];
  h.forEach(function (k, j) { if (obj[k] !== undefined) cur[j] = obj[k]; });
  rng.setValues([cur]);
  var memo = MEMO_[name];
  if (memo) memo.rows.forEach(function (r) {
    if (r._row === row) h.forEach(function (k, j) { if (obj[k] !== undefined) r[k] = cell_(cur[j]); });
  });
}

function cfgGet_(k) {
  var r = read_('Config').rows.filter(function (x) { return x.clave === k; })[0];
  return r ? r.valor : '';
}

function cfgSet_(k, v) {
  var r = read_('Config').rows.filter(function (x) { return x.clave === k; })[0];
  if (r) update_('Config', r._row, { valor: v }); else append_('Config', { clave: k, valor: v });
}

// ---------- misc ----------
function locked_(fn) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch (e) { throw new Error('Servidor ocupado, intenta de nuevo'); }
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }
function isSi_(v) { return String(v).trim().toUpperCase() === 'SI'; }
function yn_(b) { return b ? 'SI' : 'NO'; }
function list_(v) { return String(v || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
function rnd_(n) {
  var c = 'abcdefghijkmnpqrstuvwxyz23456789', s = '';
  for (var i = 0; i < n; i++) s += c.charAt(Math.floor(Math.random() * c.length));
  return s;
}
