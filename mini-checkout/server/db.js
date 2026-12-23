const { DatabaseSync } = require('node:sqlite');

function open(file = 'shop.db') {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS products(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL,
      price INTEGER NOT NULL CHECK(price >= 0), stock INTEGER NOT NULL CHECK(stock >= 0));
    CREATE TABLE IF NOT EXISTS orders(
      id INTEGER PRIMARY KEY, status TEXT NOT NULL, subtotal INTEGER NOT NULL,
      shipping INTEGER NOT NULL, total INTEGER NOT NULL,
      key TEXT UNIQUE NOT NULL, request TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS order_items(
      order_id INTEGER NOT NULL REFERENCES orders(id),
      product_id INTEGER NOT NULL REFERENCES products(id),
      name TEXT NOT NULL, unit_price INTEGER NOT NULL, quantity INTEGER NOT NULL,
      PRIMARY KEY(order_id, product_id));
    INSERT OR IGNORE INTO products VALUES
      (1,'Dot grid notebook',1200,25),(2,'Fountain pen',3400,8),
      (3,'Bottle of blue-black ink',1450,12),(4,'Brass ruler',900,3);
  `);
  return db;
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE'); // take the write lock before reading stock
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
module.exports = { open, transaction };
