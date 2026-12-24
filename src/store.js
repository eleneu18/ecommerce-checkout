import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const migrations = new URL('../migrations/', import.meta.url);
const maxQuantity = 99;

export class CheckoutError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function transact(db, run) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
    transact(db, () => {
      db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY) STRICT');
      const applied = db.prepare('SELECT filename FROM schema_migrations WHERE filename = ?');
      const record = db.prepare('INSERT INTO schema_migrations VALUES (?)');
      for (const filename of readdirSync(migrations).filter(name => /^\d+_.+\.sql$/.test(name)).sort()) {
        if (applied.get(filename)) continue;
        db.exec(readFileSync(new URL(filename, migrations), 'utf8'));
        record.run(filename);
      }
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function listProducts(db) {
  return db.prepare(`
    SELECT id, name, description, category, price_cents AS priceCents, stock
    FROM products ORDER BY id
  `).all();
}

function validateCart(body) {
  if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 100) {
    throw new CheckoutError(400, 'Provide between 1 and 100 cart items.');
  }
  const seen = new Set();
  return body.items.map(item => {
    const { productId, quantity } = item ?? {};
    if (!Number.isSafeInteger(productId) || productId < 1 ||
        !Number.isSafeInteger(quantity) || quantity < 1 || quantity > maxQuantity) {
      throw new CheckoutError(400, 'Each item needs a product ID and a quantity from 1 to 99.');
    }
    if (seen.has(productId)) throw new CheckoutError(400, 'Use one cart line per product.');
    seen.add(productId);
    return { productId, quantity };
  });
}

export function placeOrder(db, body) {
  const cart = validateCart(body);
  return transact(db, () => {
    const findProduct = db.prepare('SELECT name, price_cents AS unitPriceCents, stock FROM products WHERE id = ?');
    const items = cart.map(({ productId, quantity }) => {
      const product = findProduct.get(productId);
      if (!product) throw new CheckoutError(400, `Product ${productId} does not exist.`);
      if (quantity > product.stock) {
        throw new CheckoutError(409, `Only ${product.stock} left in stock for ${product.name}.`);
      }
      return { productId, quantity, name: product.name, unitPriceCents: product.unitPriceCents };
    });
    const totalCents = items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
    const order = db.prepare(`
      INSERT INTO orders (total_cents) VALUES (?) RETURNING id, created_at AS createdAt
    `).get(totalCents);
    const insertItem = db.prepare('INSERT INTO order_items VALUES (?, ?, ?, ?, ?)');
    const decrementStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const item of items) {
      insertItem.run(order.id, item.productId, item.name, item.quantity, item.unitPriceCents);
      decrementStock.run(item.quantity, item.productId);
    }
    return { ...order, items, subtotalCents: totalCents, totalCents };
  });
}
