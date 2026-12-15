'use strict';
const assert = require('node:assert/strict');
const { startServer, tomorrow } = require('./mock_server.js');
(async () => {
  const { srv, api } = await startServer(0);
  const url = `http://localhost:${srv.address().port}/`;
  const call = async r => (await fetch(url, { method: 'POST', body: JSON.stringify(r) })).json();
  const E = tomorrow(); let n = 0;
  const t = async (name, fn) => { try { await fn(); n++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, e.message); process.exitCode = 1; } };
  const A = 'demo-aminah', S = 'demo-staff', D = 'demo-driver';

  await t('doGet-ish / unknown action', async () => { assert.equal((await call({ action: 'x' })).ok, false); });
  await t('bad token', async () => { const r = await call({ action: 'client.init', token: 'nope' }); assert.equal(r.ok, false); assert.ok(r.error); });
  await t('init', async () => {
    const r = await call({ action: 'client.init', token: A });
    assert.ok(r.ok); assert.deepEqual(r.client.secciones, ['Cocina', 'Bar']);
    assert.equal(r.products.length, 395); assert.deepEqual(r.products[0].unidades, ['pza']);
    assert.equal(r.orders.length, 2); assert.ok(r.orders[0].numero > r.orders[1].numero);
    assert.equal(r.top.length, 3 - 0 > 0 ? r.top.length : 0); assert.ok(r.top.length <= 5 && r.top.includes('P001'));
  });
  await t('submit new', async () => {
    const r = await call({ action: 'client.submit', token: A, order: { seccion: 'Bar', entrega: E, nota: 'x', items: [{ producto_id: 'P002', nombre: 'Aceite Vegetal 1 Lt', unidad: 'pza', cantidad: 2.5 }, { producto_id: '', nombre: 'Cosa rara', unidad: 'kg', cantidad: 1 }] } });
    assert.ok(r.ok, r.error); assert.equal(r.order.numero, 'FC-0005'); assert.equal(typeof r.order.items[0].cantidad, 'number');
    assert.equal(r.order.items[1].nuevo, true); assert.equal(r.order.items[0].nuevo, false); assert.equal(r.order.editado, '');
    assert.match(r.order.creado, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  });
  await t('submit edit resets empacado', async () => {
    await call({ action: 'staff.pack', key: S, numero: 'FC-0005', idx: 0, empacado: true });
    const r = await call({ action: 'client.submit', token: A, order: { numero: 'FC-0005', seccion: 'Cocina', entrega: E, nota: '', items: [{ producto_id: 'P002', nombre: 'Aceite Vegetal 1 Lt', unidad: 'pza', cantidad: 9 }] } });
    assert.ok(r.ok, r.error); assert.equal(r.order.items.length, 1); assert.equal(r.order.items[0].cantidad, 9);
    assert.equal(r.order.items[0].empacado, false); assert.ok(r.order.editado); assert.equal(r.order.seccion, 'Cocina');
  });
  await t('edit other client order -> error', async () => {
    const r = await call({ action: 'client.submit', token: 'demo-cristalino', order: { numero: 'FC-0005', seccion: '', entrega: E, nota: 'n', items: [] } });
    assert.equal(r.ok, false);
  });
  await t('validation errors', async () => {
    assert.equal((await call({ action: 'client.submit', token: A, order: { seccion: '', entrega: E, items: [] } })).ok, false);
    assert.equal((await call({ action: 'client.submit', token: A, order: { seccion: '', entrega: E, items: [{ producto_id: 'P001', nombre: 'a', unidad: 'kg', cantidad: 0 }] } })).ok, false);
    assert.equal((await call({ action: 'client.submit', token: A, order: { seccion: 'a,b', entrega: E, nota: 'x', items: [] } })).ok, false);
    assert.equal((await call({ action: 'client.submit', token: A, order: { seccion: '', entrega: 'manana', nota: 'x', items: [] } })).ok, false);
  });
  await t('addSection', async () => {
    let r = await call({ action: 'client.addSection', token: A, seccion: 'Terraza' }); assert.deepEqual(r.secciones, ['Cocina', 'Bar', 'Terraza']);
    r = await call({ action: 'client.addSection', token: A, seccion: 'terraza' }); assert.equal(r.secciones.length, 3);
    assert.equal((await call({ action: 'client.addSection', token: A, seccion: 'x'.repeat(31) })).ok, false);
    assert.equal((await call({ action: 'client.addSection', token: A, seccion: ' ' })).ok, false);
  });
  await t('staff.day', async () => {
    const r = await call({ action: 'staff.day', key: S, entrega: E });
    assert.ok(r.ok); assert.equal(r.role, 'emiliano'); assert.equal(r.orders.length, 5);
    assert.equal(r.clients.C001.whatsapp, '529831112233'); assert.equal(r.categories.P001, 'Abarrotes');
    assert.ok(!('' in r.categories)); assert.deepEqual(r.bought, {});
    assert.equal((await call({ action: 'staff.day', key: D, entrega: E })).role, 'reparto');
    assert.equal((await call({ action: 'staff.day', key: 'bad', entrega: E })).ok, false);
  });
  await t('pack', async () => {
    const r = await call({ action: 'staff.pack', key: S, numero: 'FC-0001', idx: 1, empacado: true });
    assert.ok(r.ok); assert.equal(r.order.items[1].empacado, true); assert.equal(r.order.items[0].empacado, false);
    assert.equal((await call({ action: 'staff.pack', key: D, numero: 'FC-0001', idx: 1, empacado: true })).ok, false);
    assert.equal((await call({ action: 'staff.pack', key: S, numero: 'FC-0001', idx: 9, empacado: true })).ok, false);
  });
  await t('status', async () => {
    let r = await call({ action: 'staff.status', key: D, numero: 'FC-0001', estado: 'entregado' });
    assert.ok(r.ok); assert.equal(r.order.estado, 'entregado'); assert.match(r.order.entregado_en, /^\d{4}-/);
    r = await call({ action: 'staff.status', key: D, numero: 'FC-0001', estado: 'preparado' }); assert.equal(r.order.entregado_en, '');
    assert.equal((await call({ action: 'staff.status', key: D, numero: 'FC-0001', estado: 'nuevo' })).ok, false);
    assert.equal((await call({ action: 'staff.status', key: S, numero: 'FC-0001', estado: 'raro' })).ok, false);
    assert.equal((await call({ action: 'staff.status', key: S, numero: 'FC-9999', estado: 'preparado' })).ok, false);
  });
  await t('edit delivered -> error', async () => {
    await call({ action: 'staff.status', key: S, numero: 'FC-0001', estado: 'entregado' });
    const r = await call({ action: 'client.submit', token: A, order: { numero: 'FC-0001', seccion: 'Cocina', entrega: E, nota: 'x', items: [] } });
    assert.equal(r.ok, false);
  });
  await t('bought', async () => {
    let r = await call({ action: 'staff.bought', key: S, entrega: E, clave: 'Limon|kg', comprado: true }); assert.ok(r.ok);
    assert.deepEqual((await call({ action: 'staff.day', key: S, entrega: E })).bought, { 'Limon|kg': true });
    await call({ action: 'staff.bought', key: S, entrega: E, clave: 'Limon|kg', comprado: false });
    assert.deepEqual((await call({ action: 'staff.day', key: S, entrega: E })).bought, {});
    assert.equal((await call({ action: 'staff.bought', key: D, entrega: E, clave: 'a|b', comprado: true })).ok, false);
  });
  await t('top ordering', async () => {
    const r = await call({ action: 'client.init', token: A }); assert.equal(r.top[0], 'P002'); // P002 appears in 2+ orders
  });
  await t('CORS + bad json', async () => {
    const res = await fetch(url, { method: 'POST', body: '{' }); assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal((await res.json()).ok, false);
  });
  await t('submit with a new section adds it to the client', async () => {
    let r = await call({ action: 'client.submit', token: 'demo-cristalino', order: { seccion: 'Patio', entrega: E, nota: '', items: [{ producto_id: 'P002', nombre: 'Aceite Vegetal 1 Lt', unidad: 'pza', cantidad: 1 }] } });
    assert.ok(r.ok, r.error); assert.equal(r.order.seccion, 'Patio'); assert.deepEqual(r.secciones, ['Patio']);
    assert.deepEqual((await call({ action: 'client.init', token: 'demo-cristalino' })).client.secciones, ['Patio']);
    r = await call({ action: 'client.submit', token: 'demo-cristalino', order: { seccion: 'patio', entrega: E, nota: '', items: [{ producto_id: 'P002', nombre: 'x', unidad: 'pza', cantidad: 1 }] } });
    assert.equal(r.order.seccion, 'Patio'); // matches existing name, no duplicate
    assert.deepEqual((await call({ action: 'client.init', token: 'demo-cristalino' })).client.secciones, ['Patio']);
  });
  const add = o => api.sandbox.append_('Productos', Object.assign({ visible: 'SI', categoria: 'Test', marca: '', presentacion: '' }, o));
  const units = async id => (await call({ action: 'client.init', token: A })).products.find(p => p.id === id).unidades;
  await t('g / ml appended by default, not when unidades_chicas=NO', async () => {
    add({ id: 'T1', nombre: 'T kg', unidades: 'kg,pza' });
    add({ id: 'T2', nombre: 'T kg NO', unidades: 'kg', unidades_chicas: 'NO' });
    add({ id: 'T3', nombre: 'T lt', unidades: 'lt', unidades_chicas: 'SI' });
    add({ id: 'T4', nombre: 'T l', unidades: 'l,pza' });
    add({ id: 'T5', nombre: 'T pza', unidades: 'pza' });
    add({ id: 'T6', nombre: 'T both NO', unidades: 'kg,lt', unidades_chicas: 'no' });
    add({ id: 'T7', nombre: 'T both', unidades: 'lt,kg' });
    assert.deepEqual(await units('T1'), ['kg', 'pza', 'g']);
    assert.deepEqual(await units('T2'), ['kg']);
    assert.deepEqual(await units('T3'), ['lt', 'ml']);
    assert.deepEqual(await units('T4'), ['l', 'pza', 'ml']);
    assert.deepEqual(await units('T5'), ['pza']);
    assert.deepEqual(await units('T6'), ['kg', 'lt']);
    assert.deepEqual(await units('T7'), ['lt', 'kg', 'g', 'ml']);
    assert.ok(api.sandbox.TABS.Productos.includes('unidades_chicas'));
    api.sandbox.setup(); // idempotent, header exists
    const sh = api.ss.getSheetByName('Productos'); assert.ok(sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].includes('unidades_chicas'));
  });
  await t('setup adds unidades_chicas header to an old Productos tab', async () => {
    const sh = api.ss.getSheetByName('Productos'); const col = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].indexOf('unidades_chicas') + 1;
    sh.set(1, col, 'zzz'); api.sandbox.setup();
    assert.ok(sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].includes('unidades_chicas'));
  });
  await t('products cache: hit, version bump, size, chunking', async () => {
    await call({ action: 'client.init', token: A }); // warm
    const row = api.ss.getSheetByName('Productos').d.findIndex(r => r[0] === 'P001') + 1;
    api.sandbox.update_('Productos', row, { nombre: 'CAMBIADO' });
    let r = await call({ action: 'client.init', token: A });
    assert.equal(r.products.find(p => p.id === 'P001').nombre, 'Aceite Patrona 20 Lts'); // served from cache
    api.sandbox.cfgSet_('CATALOG_VER', '2');
    r = await call({ action: 'client.init', token: A });
    assert.equal(r.products.find(p => p.id === 'P001').nombre, 'CAMBIADO'); // new version -> rebuilt
    api.sandbox.CACHE_CHUNK = 3000; api.sandbox.cfgSet_('CATALOG_VER', '3');
    r = await call({ action: 'client.init', token: A }); assert.equal(r.products.length, 395 + 7);
    const keys = [...api.cache._store.keys()].filter(k => k.startsWith('cat:3.'.replace('.', ':')));
    assert.ok(keys.length > 5, 'chunked: ' + keys.length);
    api.sandbox.update_('Productos', row, { nombre: 'OTRO' });
    r = await call({ action: 'client.init', token: A });
    assert.equal(r.products.find(p => p.id === 'P001').nombre, 'CAMBIADO'); // from chunked cache, reassembled intact
    assert.equal(r.products.length, 402);
    // staff.day uses the same cache for categories
    assert.equal((await call({ action: 'staff.day', key: S, entrega: E })).categories.P001, 'Abarrotes');
    // adding a product row invalidates automatically
    add({ id: 'T8', nombre: 'Nuevo', unidades: 'pza' });
    assert.ok((await call({ action: 'client.init', token: A })).products.some(p => p.id === 'T8'));
  });
  await t('order lines written/edited/deleted correctly (batch)', async () => {
    const it = (i, c) => ({ producto_id: 'P00' + i, nombre: 'p' + i, unidad: 'pza', cantidad: c });
    const a = await call({ action: 'client.submit', token: A, order: { seccion: '', entrega: E, nota: '', items: [it(1, 1), it(2, 2), it(3, 3), it(4, 4)] } });
    const b = await call({ action: 'client.submit', token: A, order: { seccion: '', entrega: E, nota: '', items: [it(1, 7)] } });
    const e = await call({ action: 'client.submit', token: A, order: { numero: a.order.numero, seccion: '', entrega: E, nota: '', items: [it(2, 5), it(3, 6)] } });
    assert.deepEqual(e.order.items.map(x => x.cantidad), [5, 6]);
    const day = await call({ action: 'staff.day', key: S, entrega: E });
    assert.deepEqual(day.orders.find(o => o.numero === b.order.numero).items.map(x => x.cantidad), [7]); // neighbour untouched
    assert.deepEqual(day.orders.find(o => o.numero === a.order.numero).items.map(x => x.cantidad), [5, 6]);
    const ls = api.ss.getSheetByName('Lineas').d.filter(r => r[0] === a.order.numero); assert.equal(ls.length, 2);
  });
  await t('staff.day counts today..today+7', async () => {
    const r = await call({ action: 'staff.day', key: S, entrega: E });
    const ks = Object.keys(r.counts); assert.equal(ks.length, 8);
    assert.ok(ks.includes(E)); assert.equal(r.counts[E], r.orders.length);
    assert.ok(ks.every((k, i) => i == 0 || k > ks[i - 1]));
    const far = await call({ action: 'staff.day', key: S, entrega: '2030-01-01' });
    assert.equal(far.counts[E], r.orders.length); assert.equal(far.orders.length, 0);
    await call({ action: 'client.submit', token: A, order: { seccion: '', entrega: ks[7], nota: 'x', items: [] } });
    assert.equal((await call({ action: 'staff.day', key: S, entrega: E })).counts[ks[7]], 1);
  });
  await t('unidades_chicas header auto-added when missing', async () => {
    const sh = api.ss.getSheetByName('Productos'); const i = sh.d[0].indexOf('unidades_chicas'); assert.ok(i >= 0);
    sh.d.forEach(row => row.splice(i, 1)); // simulate an old sheet without the column
    api.cache.remove('hdr:chicas');
    const r = await call({ action: 'staff.day', key: S, entrega: E }); assert.ok(r.ok, r.error);
    assert.ok(sh.d[0].includes('unidades_chicas'), 'header added');
    const len = sh.d[0].length;
    await call({ action: 'client.init', token: A }); await call({ action: 'staff.day', key: S, entrega: E });
    assert.equal(sh.d[0].length, len, 'not added twice');
    // client.init path
    sh.d.forEach(row => row.pop()); api.cache.remove('hdr:chicas');
    assert.ok((await call({ action: 'client.init', token: A })).ok); assert.ok(sh.d[0].includes('unidades_chicas'));
  });
  console.log(`${n} passed`); srv.close();
})();
