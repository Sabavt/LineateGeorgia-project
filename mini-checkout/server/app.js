const express = require('express');
const shop = require('./shop');

module.exports = db => {
  const app = express();
  app.use(express.json({ limit: '10kb' }));
  app.get('/api/products', (req, res) => res.json(db.prepare('SELECT * FROM products').all()));
  app.post('/api/quote', (req, res) => res.json(shop.quote(db, req.body?.items)));
  app.post('/api/orders', (req, res) =>
    res.status(201).json(shop.createOrder(db, req.body?.items, req.get('Idempotency-Key'))));
  app.get('/api/orders/:id', (req, res) => res.json(shop.getOrder(db, Number(req.params.id) || 0)));
  app.patch('/api/orders/:id/status', (req, res) =>
    res.json(shop.setStatus(db, Number(req.params.id) || 0, req.body?.status)));
  app.use((err, req, res, next) => {
    const status = err.status ?? 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong' : err.message });
  });
  return app;
};
