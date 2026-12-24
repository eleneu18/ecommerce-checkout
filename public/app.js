import { cartLines, cartSubtotal, setQuantity } from './cart.js';

const storageKey = 'paper-objects-cart';
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const formatMoney = cents => money.format(cents / 100);
const byId = id => document.getElementById(id);
const catalog = byId('products');
const cartItems = byId('cart-items');
const checkout = byId('checkout');
const cart = readCart();
let products = [];
let busy = false;
let catalogReady = false;

function readCart() {
  try {
    const entries = JSON.parse(localStorage.getItem(storageKey));
    if (!Array.isArray(entries)) return new Map();
    return new Map(entries.filter(entry => Array.isArray(entry) &&
      Number.isSafeInteger(entry[0]) && entry[0] > 0 &&
      Number.isSafeInteger(entry[1]) && entry[1] > 0 && entry[1] <= 99));
  } catch {
    return new Map();
  }
}

function saveCart() {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...cart]));
  } catch {
    // The current cart remains available when browser storage is disabled.
  }
}

async function request(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) {
    const error = new Error(body.error);
    error.status = response.status;
    throw error;
  }
  return body;
}

function renderProducts() {
  catalog.replaceChildren();
  for (const product of products) {
    const card = byId('product-template').content.cloneNode(true);
    card.querySelector('.product-photo').dataset.productId = product.id;
    card.querySelector('.category').textContent = product.category;
    card.querySelector('h3').textContent = product.name;
    card.querySelector('.description').textContent = product.description;
    card.querySelector('.price').textContent = formatMoney(product.priceCents);
    card.querySelector('.stock').textContent = product.stock ? `${product.stock} in stock` : 'Out of stock';
    const add = card.querySelector('button');
    const current = cart.get(product.id) ?? 0;
    if (!product.stock) add.textContent = 'Sold out';
    else if (current >= Math.min(product.stock, 99)) add.textContent = 'Limit reached';
    add.dataset.focusKey = `add-${product.id}`;
    add.disabled = busy || !catalogReady || current >= Math.min(product.stock, 99);
    add.setAttribute('aria-label', `Add ${product.name} to cart`);
    add.onclick = () => changeQuantity(product, current + 1);
    catalog.append(card);
  }
}

function renderCartItems(lines) {
  cartItems.replaceChildren();
  for (const item of lines) {
    const row = byId('cart-template').content.cloneNode(true);
    row.querySelector('.product-photo').dataset.productId = item.id;
    row.querySelector('.name').textContent = item.name;
    row.querySelector('.line-total').textContent = formatMoney(item.lineTotalCents);
    row.querySelector('.quantity span').textContent = item.quantity;
    if (item.quantity > item.stock) {
      row.querySelector('.stock-issue').textContent = item.stock ? `Only ${item.stock} available.` : 'Out of stock.';
    }
    const increase = row.querySelector('[data-action="increase"]');
    const decrease = row.querySelector('[data-action="decrease"]');
    const remove = row.querySelector('[data-action="remove"]');
    increase.disabled = busy || !catalogReady || item.quantity >= Math.min(item.stock, 99);
    decrease.disabled = busy;
    remove.disabled = busy;
    for (const button of [increase, decrease, remove]) {
      button.dataset.focusKey = `${button.dataset.action}-${item.id}`;
    }
    increase.setAttribute('aria-label', `Increase quantity of ${item.name}`);
    decrease.setAttribute('aria-label', `Decrease quantity of ${item.name}`);
    remove.setAttribute('aria-label', `Remove ${item.name}`);
    increase.onclick = () => changeQuantity(item, item.quantity + 1);
    decrease.onclick = () => changeQuantity(item, item.quantity - 1);
    remove.onclick = () => changeQuantity(item, 0);
    cartItems.append(row);
  }
}

function render() {
  // Replacing the buttons would otherwise lose keyboard focus.
  const focusKey = document.activeElement?.dataset.focusKey;
  const lines = cartLines(cart, products);
  renderProducts();
  renderCartItems(lines);

  const subtotal = formatMoney(cartSubtotal(lines));
  const itemCount = lines.reduce((total, item) => total + item.quantity, 0);
  byId('cart-count').textContent = itemCount;
  byId('cart-item-count').textContent = `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;
  byId('empty-cart').hidden = lines.length > 0;
  byId('subtotal').textContent = subtotal;
  byId('total').textContent = subtotal;
  checkout.disabled = busy || !catalogReady || !lines.length || lines.some(item => item.quantity > item.stock);
  checkout.textContent = busy ? 'Placing order…' : 'Place order';
  if (focusKey) {
    const button = document.querySelector(`[data-focus-key="${focusKey}"]:enabled`);
    button?.focus({ preventScroll: true });
  }
}

function changeQuantity(product, quantity) {
  setQuantity(cart, product, quantity);
  const updatedQuantity = cart.get(product.id);
  byId('cart-announcement').textContent = updatedQuantity
    ? `${product.name}: ${updatedQuantity} in your cart.`
    : `${product.name} removed from your cart.`;
  saveCart();
  byId('order-error').textContent = '';
  byId('receipt').textContent = '';
  render();
}

async function loadProducts() {
  catalogReady = false;
  byId('reload').hidden = true;
  byId('catalog-status').textContent = 'Loading products…';
  render();
  try {
    products = await request('/api/products');
    for (const id of cart.keys()) {
      if (!products.some(product => product.id === id)) cart.delete(id);
    }
    saveCart();
    catalogReady = true;
    byId('catalog-status').textContent = '';
  } catch {
    byId('catalog-status').textContent = 'Could not load products.';
    byId('reload').hidden = false;
  }
  render();
}

checkout.onclick = async () => {
  if (busy || checkout.disabled) return;
  const items = cartLines(cart, products).map(({ id, quantity }) => ({ productId: id, quantity }));
  busy = true;
  byId('order-error').textContent = '';
  byId('receipt').textContent = '';
  render();
  try {
    const order = await request('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    cart.clear();
    saveCart();
    byId('receipt').textContent = `Order #${order.id} placed. Total: ${formatMoney(order.totalCents)}.`;
    await loadProducts();
  } catch (error) {
    byId('order-error').textContent = error.status
      ? error.message
      : 'Could not confirm the order. Check your connection.';
    if (error.status === 409) await loadProducts();
  } finally {
    busy = false;
    render();
  }
};

byId('reload').onclick = loadProducts;
loadProducts();
