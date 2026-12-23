const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Worker } = require('node:worker_threads');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { open } = require('./db');
const shop = require('./shop');

const stock = (db, id) => db.prepare('SELECT stock FROM products WHERE id = ?').get(id).stock;
const line = (productId, quantity) => [{ productId, quantity }];

test('server prices the cart and ignores client prices', () => {
  const q = shop.quote(open(':memory:'), [{ productId: 1, quantity: 2, price: 1 }]);
  assert.deepEqual([q.subtotal, q.shipping, q.total], [2400, 500, 2900]);
});

test('rejects bad quantities and combined lines over stock', () => {
  const db = open(':memory:');
  for (const n of [0, -1, 1.5, '2']) assert.throws(() => shop.quote(db, line(1, n)), { status: 400 });
  assert.throws(() => shop.quote(db, [...line(4, 2), ...line(4, 2)]), { status: 409 });
});

test('a failed order changes nothing', () => {
  const db = open(':memory:');
  assert.throws(() => shop.createOrder(db, [...line(1, 1), ...line(4, 4)], 'a'), { status: 409 });
  assert.equal(stock(db, 1), 25);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
});

test('retries are idempotent; cancel restocks once', () => {
  const db = open(':memory:');
  const a = shop.createOrder(db, line(4, 2), 'k');
  assert.equal(shop.createOrder(db, line(4, 2), 'k').id, a.id);
  assert.equal(stock(db, 4), 1);
  assert.throws(() => shop.setStatus(db, a.id, 'SHIPPED'), { status: 409 });
  shop.setStatus(db, a.id, 'CANCELLED');
  assert.throws(() => shop.setStatus(db, a.id, 'CANCELLED'), { status: 409 });
  assert.equal(stock(db, 4), 3);
});

test('concurrent buyers on separate connections cannot oversell', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-'));
  const file = path.join(dir, 'shop.db');
  const db = open(file);
  const code = `
    const { workerData: w, parentPort } = require('node:worker_threads');
    const db = require(w.dir + '/db').open(w.file);
    try { require(w.dir + '/shop').createOrder(db, [{ productId: 4, quantity: 1 }], 'buyer' + w.i); parentPort.postMessage(201); }
    catch (e) { parentPort.postMessage(e.status || e.message); }
    db.close();`;
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => new Promise((resolve, reject) => {
    new Worker(code, { eval: true, workerData: { dir: __dirname, file, i } }).on('message', resolve).on('error', reject);
  })));
  assert.equal(results.filter(r => r === 201).length, 3);
  assert.equal(results.filter(r => r === 409).length, 7);
  assert.equal(stock(db, 4), 0);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
