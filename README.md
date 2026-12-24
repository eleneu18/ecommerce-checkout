# Mini E-commerce Checkout

A small stationery store built with plain JavaScript, Node.js, and SQLite. The cart stays in the browser until checkout. SQLite keeps the orders and stock.

## Run locally

You need Node.js 22.13 or later. From the project folder, run:

```sh
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The first run creates `data/checkout.sqlite` and loads six sample products from `migrations/001_initial.sql`. To use another port or database file, set `PORT` or `DB_PATH` before starting the app.

Try adding two products, changing a quantity, and removing one product. After you place the order, the page shows the order number and updates the available stock.

## Run tests

```sh
npm test
```

The tests use their own databases. They check cart totals, image routes, order persistence, pricing, insufficient stock, and rollback.

## Checkout details

The browser sends product IDs and quantities. The server looks up each price and stores the unit price on the order line so it can recover the original price later. Prices are stored in whole cents. The demo skips tax, shipping, and payment, so subtotal and total are the same.

In `src/store.js`, checkout starts a write transaction before checking stock. Saving the order and reducing stock happen in that transaction. If two requests try to buy the last unit, the second request checks stock after the first one commits and gets a `409` response.

## API

`GET /api/products` returns the catalog. To place an order, send this JSON to `POST /api/orders` with `Content-Type: application/json`:

```json
{
  "items": [
    { "productId": 1, "quantity": 2 }
  ]
}
```

The server returns `201` with the order and its totals, `400` for an invalid cart, or `409` for insufficient stock.
