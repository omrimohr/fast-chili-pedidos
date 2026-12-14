/** Fast Chili Pedidos - Google Apps Script backend. Contract: app/API.md */
var TZ = 'America/Cancun';
var TABS = {
  Productos: ['id', 'nombre', 'categoria', 'unidades', 'marca', 'presentacion', 'visible', 'precio_lista', 'revisar'],
  Clientes: ['id', 'nombre', 'token', 'secciones', 'whatsapp', 'factura', 'ubicacion', 'activo'],
  Pedidos: ['numero', 'cliente_id', 'cliente', 'seccion', 'creado', 'editado', 'entrega', 'estado', 'nota', 'entregado_en'],
  Lineas: ['numero', 'idx', 'producto_id', 'nombre', 'unidad', 'cantidad', 'nuevo', 'empacado'],
  Compras: ['entrega', 'clave', 'comprado'],
  Config: ['clave', 'valor']
};
var ESTADOS = ['nuevo', 'preparado', 'entregado'];

// ---------- entry points ----------
function doGet() { return json_({ ok: true, msg: 'Fast Chili API' }); }

function doPost(e) {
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
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABS).forEach(function (name) {
    var s = ss.getSheetByName(name) || ss.insertSheet(name);
    var want = TABS[name];
    var have = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) : [];
    want.forEach(function (h) {
      if (have.indexOf(h) < 0) { s.getRange(1, have.length + 1).setValue(h); have.push(h); }
    });
  });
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
  var prods = read_('Productos').rows.filter(function (p) { return isSi_(p.visible); });
  var visible = {};
  var products = prods.map(function (p) {
    visible[p.id] = true;
    return { id: String(p.id), nombre: p.nombre, categoria: p.categoria, unidades: list_(p.unidades),
      marca: p.marca, presentacion: p.presentacion };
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

function clientSubmit_(r) {
  var c = clientAuth_(r.token);
  var o = r.order || {};
  var seccion = String(o.seccion || '').trim();
  var entrega = String(o.entrega || '');
  var nota = String(o.nota || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entrega)) throw new Error('Fecha de entrega inválida');
  if (seccion && list_(c.secciones).indexOf(seccion) < 0) throw new Error('Sección no válida');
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
  items.forEach(function (it) { it.numero = numero; append_('Lineas', it); });
  return { ok: true, order: withItems_([findOrder_(numero)])[0] };
}

function addSection_(r) {
  var c = clientAuth_(r.token);
  var s = String(r.seccion || '').trim();
  if (!s || s.length > 30 || s.indexOf(',') >= 0) throw new Error('Nombre de sección inválido');
  var secs = list_(c.secciones);
  var dup = secs.some(function (x) { return x.toLowerCase() === s.toLowerCase(); });
  if (!dup) { secs.push(s); update_('Clientes', c._row, { secciones: secs.join(',') }); }
  return { ok: true, secciones: secs };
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
  var orders = withItems_(read_('Pedidos').rows.filter(function (p) { return p.entrega === entrega; })
    .sort(function (a, b) { return a.numero < b.numero ? -1 : 1; }));
  var bought = {};
  read_('Compras').rows.forEach(function (x) { if (x.entrega === entrega && isSi_(x.comprado)) bought[x.clave] = true; });
  var ids = {}, clients = {};
  orders.forEach(function (o) { ids[o.cliente_id] = true; });
  read_('Clientes').rows.forEach(function (c) {
    if (ids[c.id]) clients[c.id] = { whatsapp: String(c.whatsapp), ubicacion: String(c.ubicacion) };
  });
  var cats = {}, used = {};
  orders.forEach(function (o) { o.items.forEach(function (it) { if (it.producto_id) used[it.producto_id] = true; }); });
  read_('Productos').rows.forEach(function (p) { if (used[String(p.id)]) cats[String(p.id)] = String(p.categoria); });
  return { ok: true, role: role, orders: orders, bought: bought, clients: clients, categories: cats };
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

function deleteLines_(numero) {
  var t = read_('Lineas');
  t.rows.filter(function (l) { return l.numero === numero; }).reverse()
    .forEach(function (l) { t.sheet.deleteRow(l._row); });
}

// ---------- sheet helpers (columns found by header name) ----------
function read_(name) {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!s) throw new Error('Falta la hoja ' + name + ' (ejecuta setup)');
  var h = s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String);
  var n = s.getLastRow(), rows = [];
  if (n > 1) {
    s.getRange(2, 1, n - 1, h.length).getValues().forEach(function (v, i) {
      var o = { _row: i + 2 };
      h.forEach(function (k, j) { o[k] = cell_(v[j]); });
      rows.push(o);
    });
  }
  return { sheet: s, headers: h, rows: rows };
}

function cell_(v) { // Sheets may turn "2026-12-14" text into a Date; bring it back to text
  if (v instanceof Date) {
    var f = Utilities.formatDate(v, TZ, 'yyyy-MM-dd HH:mm');
    return f.slice(11) === '00:00' ? f.slice(0, 10) : f;
  }
  return v === null || v === undefined ? '' : v;
}

function append_(name, obj) {
  var t = read_(name);
  t.sheet.appendRow(t.headers.map(function (k) { return obj[k] === undefined ? '' : obj[k]; }));
}

function update_(name, row, obj) {
  var t = read_(name);
  var rng = t.sheet.getRange(row, 1, 1, t.headers.length);
  var cur = rng.getValues()[0];
  t.headers.forEach(function (k, j) { if (obj[k] !== undefined) cur[j] = obj[k]; });
  rng.setValues([cur]);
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
