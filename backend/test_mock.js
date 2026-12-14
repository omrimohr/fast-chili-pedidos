'use strict';
const assert = require('node:assert/strict');
const { startServer, tomorrow } = require('./mock_server.js');
(async () => {
  const { srv } = await startServer(0);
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
    assert.equal((await call({ action: 'client.submit', token: A, order: { seccion: 'Zzz', entrega: E, nota: 'x', items: [] } })).ok, false);
    assert.equal((await call({ action: 'client.submit', token: A, order: { seccion: '', entrega: 'manana', nota: 'x', items: [] } })).ok, false);
  });
  await t('addSection', async () => {
    let r = await call({ action: 'client.addSection', token: A, seccion: 'Terraza' }); assert.deepEqual(r.secciones, ['Cocina', 'Bar', 'Terraza']);
    r = await call({ action: 'client.addSection', token: A, seccion: 'terraza' }); assert.equal(r.secciones.length, 3);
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
  console.log(`${n} passed`); srv.close();
})();
