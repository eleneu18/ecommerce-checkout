import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CheckoutError, listProducts, openStore, placeOrder } from './store.js';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/cart.js', ['cart.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/images/desk-still-life.png', ['images/desk-still-life.png', 'image/png']],
  ['/images/product-catalog.png', ['images/product-catalog.png', 'image/png']],
]);

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new CheckoutError(415, 'Send the cart as application/json.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 16_384) throw new CheckoutError(413, 'The cart request is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new CheckoutError(400, 'The request body must be valid JSON.');
  }
}

export function createCheckoutServer(db) {
  return createServer(async (request, response) => {
    const path = request.url.split('?')[0];
    try {
      if (request.method === 'GET' && path === '/api/products') {
        return json(response, 200, listProducts(db));
      }
      if (request.method === 'POST' && path === '/api/orders') {
        return json(response, 201, placeOrder(db, await readBody(request)));
      }
      if (request.method === 'GET' && assets.has(path)) {
        const [filename, contentType] = assets.get(path);
        const content = await readFile(new URL(`../public/${filename}`, import.meta.url));
        response.writeHead(200, { 'Content-Type': contentType });
        return response.end(content);
      }
      json(response, 404, { error: 'Page not found.' });
    } catch (error) {
      if (error instanceof CheckoutError) return json(response, error.status, { error: error.message });
      console.error(error);
      json(response, 500, { error: 'Something went wrong. Please try again.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const db = openStore(process.env.DB_PATH ?? 'data/checkout.sqlite');
  const server = createCheckoutServer(db);
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, '127.0.0.1', () => {
    console.log(`Checkout running at http://127.0.0.1:${server.address().port}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => db.close()));
  }
}
