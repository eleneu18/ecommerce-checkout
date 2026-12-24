CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0)
) STRICT;

CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  PRIMARY KEY (order_id, product_id)
) STRICT;

INSERT INTO products (id, name, description, category, price_cents, stock) VALUES
  (1, 'Studio Notebook', 'Lay-flat binding and 160 dotted pages for notes and sketches.', 'Paper', 1400, 12),
  (2, 'Everyday Pen', 'A refillable 0.5 mm gel pen with a soft matte barrel.', 'Writing', 800, 18),
  (3, 'Desk Tray', 'A compact tray for keys, clips, and other small essentials.', 'Organization', 2400, 6),
  (4, 'Weekly Planner', 'An undated 52-week planner with space for priorities.', 'Paper', 1800, 8),
  (5, 'Pencil Set', 'Six graphite pencils in graduated weights for writing and drawing.', 'Writing', 1200, 10),
  (6, 'Canvas Pouch', 'A zip pouch that keeps pens and small tools together.', 'Organization', 1600, 5);
