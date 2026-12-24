export function cartLines(cart, products) {
  return products.flatMap(product => {
    const quantity = cart.get(product.id);
    if (!quantity) return [];
    return [{ ...product, quantity, lineTotalCents: product.priceCents * quantity }];
  });
}

export function cartSubtotal(lines) {
  return lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
}

export function setQuantity(cart, product, quantity) {
  if (quantity <= 0) {
    cart.delete(product.id);
  } else if (quantity <= Math.min(product.stock, 99) || quantity < (cart.get(product.id) ?? 0)) {
    cart.set(product.id, quantity);
  }
}
