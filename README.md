# Mini checkout
Needs Node 22.13+.

    cd server && npm install && npm test && npm start   # API on :3000
    cd web && npm install && npm start                  # UI on :4200

- Money is stored in integer cents. The client sends only product ids and quantities.
- Orders run in `BEGIN IMMEDIATE` transactions; stock is decremented with `WHERE stock >= ?`, so it cannot go negative.
- An `Idempotency-Key` header stops retries from creating duplicate orders.
- Statuses: PENDING → PAID → SHIPPED → DELIVERED. PENDING or PAID can be CANCELLED, which restocks.
- Not included: authentication and real payments. Protect the status route before deploying.
