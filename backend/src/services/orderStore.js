export function createOrderStore() {
  const orders = new Map();

  return {
    save: (order) => {
      orders.set(order.orderId, order);
      return order;
    },
    get: (orderId) => orders.get(orderId) || null,
    list: () =>
      Array.from(orders.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    count: () => orders.size,
    reset: () => orders.clear(),
  };
}
