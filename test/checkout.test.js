import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cartLines, cartSubtotal, setQuantity } from '../public/cart.js';
import { createCheckoutServer } from '../src/server.js';
import { openStore, placeOrder } from '../src/store.js';

async function start(t, db) {
  const server = createCheckoutServer(db);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    get: path => fetch(base + path),
    order: body => fetch(base + '/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  };
}

test('serves both storefront images as PNG files', async t => {
  const db = openStore(':memory:');
  const api = await start(t, db);
  t.after(() => db.close());
  for (const path of ['/images/desk-still-life.png', '/images/product-catalog.png']) {
    const response = await api.get(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
    const body = Buffer.from(await response.arrayBuffer());
    assert.equal(body.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
});

test('cart adds, updates, limits and removes quantities and sums integer cents', () => {
  const product = { id: 1, stock: 6, priceCents: 1299 };
  const cart = new Map();
  setQuantity(cart, product, 1);
  setQuantity(cart, product, 3);
  setQuantity(cart, product, 7);
  assert.equal(cartSubtotal(cartLines(cart, [product])), 3897);
  setQuantity(cart, { ...product, stock: 1 }, 2);
  assert.equal(cart.get(1), 2);
  setQuantity(cart, product, 0);
  assert.deepEqual(cartLines(cart, [product]), []);
});

test('serves catalog and persists server-priced orders and stock across database reopen', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'checkout-test-'));
  const filename = join(directory, 'test.sqlite');
  const db = openStore(filename);
  const api = await start(t, db);
  t.after(async () => {
    db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const page = await api.get('/');
  assert.match(await page.text(), /Desk essentials/);
  const catalog = await api.get('/api/products');
  assert.equal(catalog.status, 200);
  assert.equal((await catalog.json()).length, 6);

  const response = await api.order({
    totalCents: 1,
    items: [{ productId: 1, quantity: 2, unitPriceCents: 1 }, { productId: 2, quantity: 1 }],
  });
  assert.equal(response.status, 201);
  const order = await response.json();
  assert.equal(order.subtotalCents, 3600);
  assert.equal(order.totalCents, 3600);

  const reopened = openStore(filename);
  try {
    assert.equal(reopened.prepare('SELECT total_cents FROM orders WHERE id = ?').get(order.id).total_cents, 3600);
    const items = reopened.prepare('SELECT quantity, unit_price_cents FROM order_items WHERE order_id = ? ORDER BY product_id').all(order.id);
    assert.deepEqual(items.map(item => [item.quantity, item.unit_price_cents]), [[2, 1400], [1, 800]]);
    assert.equal(reopened.prepare('SELECT stock FROM products WHERE id = 1').get().stock, 10);
  } finally {
    reopened.close();
  }
});

test('rejects invalid carts and leaves stock and orders unchanged', async t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const api = await start(t, db);
  for (const items of [
    [],
    [{ productId: 1, quantity: -1 }],
    [{ productId: 999, quantity: 1 }],
    [{ productId: 1, quantity: 1 }, { productId: 1, quantity: 1 }],
  ]) {
    const response = await api.order({ items });
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }
  const unavailable = await api.order({ items: [{ productId: 1, quantity: 1 }, { productId: 6, quantity: 6 }] });
  assert.equal(unavailable.status, 409);
  assert.match((await unavailable.json()).error, /Only 5 left/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM orders').get().count, 0);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = 1').get().stock, 12);
});

test('only one of two competing purchases succeeds for the last unit', async t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const api = await start(t, db);
  db.exec('UPDATE products SET stock = 1 WHERE id = 1');
  const cart = { items: [{ productId: 1, quantity: 1 }] };
  const responses = await Promise.all([api.order(cart), api.order(cart)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
  await Promise.all(responses.map(response => response.json()));
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = 1').get().stock, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM orders').get().count, 1);
});

test('rolls back all changes if persisting a later item fails', () => {
  const db = openStore(':memory:');
  try {
    db.exec(`
      CREATE TRIGGER fail_second_item BEFORE INSERT ON order_items
      WHEN NEW.product_id = 2 BEGIN SELECT RAISE(ABORT, 'test failure'); END
    `);
    assert.throws(() => placeOrder(db, { items: [
      { productId: 1, quantity: 2 },
      { productId: 2, quantity: 1 },
    ] }), /test failure/);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM orders').get().count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM order_items').get().count, 0);
    assert.equal(db.prepare('SELECT stock FROM products WHERE id = 1').get().stock, 12);
  } finally {
    db.close();
  }
});
