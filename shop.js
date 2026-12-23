const { transaction } = require('./db');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const NEXT = { PENDING: ['PAID', 'CANCELLED'], PAID: ['SHIPPED', 'CANCELLED'], SHIPPED: ['DELIVERED'] };

function normalize(items) {
  if (!Array.isArray(items) || !items.length || items.length > 50) fail(400, 'Cart must have 1 to 50 lines');
  const merged = new Map();
  for (const item of items) {
    const { productId, quantity } = item ?? {};
    if (!Number.isInteger(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99)
      fail(400, 'Each line needs a product id and a quantity from 1 to 99');
    merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  }
  return [...merged].sort((a, b) => a[0] - b[0]).map(([productId, quantity]) => ({ productId, quantity }));
}

function price(db, items) {
  const find = db.prepare('SELECT * FROM products WHERE id = ?');
  const lines = items.map(({ productId, quantity }) => {
    const p = find.get(productId) ?? fail(404, 'Product not found');
    if (quantity > p.stock) fail(409, `Only ${p.stock} left of ${p.name}`);
    return { productId, name: p.name, unitPrice: p.price, quantity, lineTotal: p.price * quantity };
  });
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const shipping = subtotal >= 5000 ? 0 : 500;
  return { lines, subtotal, shipping, total: subtotal + shipping };
}

const quote = (db, items) => price(db, normalize(items));

function getOrder(db, id) {
  const order = db.prepare('SELECT id, status, subtotal, shipping, total, created_at FROM orders WHERE id = ?').get(id)
    ?? fail(404, 'Order not found');
  const items = db.prepare('SELECT product_id AS productId, name, unit_price AS unitPrice, quantity FROM order_items WHERE order_id = ?').all(id);
  return { ...order, items };
}

function createOrder(db, rawItems, key) {
  if (typeof key !== 'string' || !key || key.length > 100) fail(400, 'Idempotency-Key header required');
  const items = normalize(rawItems);
  const request = JSON.stringify(items);
  return transaction(db, () => {
    const old = db.prepare('SELECT id, request FROM orders WHERE key = ?').get(key);
    if (old) {
      if (old.request !== request) fail(409, 'Idempotency key was used for a different cart');
      return getOrder(db, old.id);
    }
    const q = price(db, items);
    const id = Number(db.prepare("INSERT INTO orders(status, subtotal, shipping, total, key, request) VALUES('PENDING',?,?,?,?,?)")
      .run(q.subtotal, q.shipping, q.total, key, request).lastInsertRowid);
    for (const l of q.lines) {
      const { changes } = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?')
        .run(l.quantity, l.productId, l.quantity);
      if (!changes) fail(409, `Not enough stock of ${l.name}`);
      db.prepare('INSERT INTO order_items VALUES(?,?,?,?,?)').run(id, l.productId, l.name, l.unitPrice, l.quantity);
    }
    return getOrder(db, id);
  });
}

function setStatus(db, id, status) {
  return transaction(db, () => {
    const order = getOrder(db, id);
    if (!NEXT[order.status]?.includes(status)) fail(409, `Cannot change ${order.status} to ${status}`);
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
    if (status === 'CANCELLED')
      for (const i of order.items)
        db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(i.quantity, i.productId);
    return getOrder(db, id);
  });
}
module.exports = { quote, createOrder, getOrder, setStatus };
