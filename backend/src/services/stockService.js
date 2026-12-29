export function createStockService(initialStock, catalog) {
  const catalogBySku = new Map(catalog.map((item) => [item.sku, item]));
  let inventory = cloneStock(initialStock);
  const holdsByOrderId = new Map();

  function cloneStock(list) {
    return new Map(list.map((entry) => [entry.sku, { ...entry }]));
  }

  function checkAvailability(items) {
    const results = [];
    let allSufficient = true;
    let hasMissingQuantity = false;
    let estimatedOrderValue = 0;

    for (const item of items) {
      const stockEntry = inventory.get(item.sku);
      const available = stockEntry ? stockEntry.available : 0;
      const reserved = stockEntry ? stockEntry.reserved : 0;
      const freeStock = Math.max(0, available - reserved);

      if (item.quantity === null || item.quantity === undefined) {
        hasMissingQuantity = true;
        results.push({
          sku: item.sku,
          name: item.name,
          requestedQty: null,
          unit: item.unit,
          availableQty: freeStock,
          totalOnHand: available,
          reservedQty: reserved,
          aisle: stockEntry?.aisle || 'N/A',
          status: 'NEEDS_QUANTITY',
          shortfall: 0,
          lineTotal: 0,
        });
        continue;
      }

      const sufficient = freeStock >= item.quantity;
      if (!sufficient) {
        allSufficient = false;
      }
      const lineTotal = item.quantity * item.unitPrice;
      estimatedOrderValue += lineTotal;

      results.push({
        sku: item.sku,
        name: item.name,
        requestedQty: item.quantity,
        unit: item.unit,
        availableQty: freeStock,
        totalOnHand: available,
        reservedQty: reserved,
        aisle: stockEntry?.aisle || 'N/A',
        status: sufficient ? 'IN_STOCK' : 'INSUFFICIENT_STOCK',
        shortfall: sufficient ? 0 : item.quantity - freeStock,
        lineTotal,
      });
    }

    return {
      items: results,
      allSufficient,
      hasMissingQuantity,
      estimatedOrderValue,
    };
  }

  function reserveForOrder(orderId, stockItems) {
    if (holdsByOrderId.has(orderId)) {
      return holdsByOrderId.get(orderId);
    }

    const holds = [];
    for (const item of stockItems) {
      if (item.status !== 'IN_STOCK' || !item.requestedQty) continue;
      const entry = inventory.get(item.sku);
      if (entry && entry.available - entry.reserved >= item.requestedQty) {
        entry.reserved += item.requestedQty;
        holds.push({ sku: item.sku, quantity: item.requestedQty });
      }
    }

    holdsByOrderId.set(orderId, holds);
    return holds;
  }

  function commitHold(orderId) {
    const holds = holdsByOrderId.get(orderId) || [];
    for (const hold of holds) {
      const entry = inventory.get(hold.sku);
      if (entry) {
        entry.available = Math.max(0, entry.available - hold.quantity);
        entry.reserved = Math.max(0, entry.reserved - hold.quantity);
      }
    }
    holdsByOrderId.delete(orderId);
    return holds;
  }

  function releaseHold(orderId) {
    const holds = holdsByOrderId.get(orderId) || [];
    for (const hold of holds) {
      const entry = inventory.get(hold.sku);
      if (entry) {
        entry.reserved = Math.max(0, entry.reserved - hold.quantity);
      }
    }
    holdsByOrderId.delete(orderId);
    return holds;
  }

  function getSnapshot() {
    return Array.from(inventory.values()).map((entry) => {
      const product = catalogBySku.get(entry.sku);
      return {
        ...entry,
        freeStock: Math.max(0, entry.available - entry.reserved),
        name: product?.name || entry.sku,
        unit: product?.unit || 'pcs',
        unitPrice: product?.unitPrice || 0,
        category: product?.category || 'General',
        lowStock: entry.available - entry.reserved <= entry.reorderLevel,
      };
    });
  }

  function reset() {
    inventory = cloneStock(initialStock);
    holdsByOrderId.clear();
  }

  return {
    checkAvailability,
    reserveForOrder,
    commitHold,
    releaseHold,
    getSnapshot,
    reset,
  };
}
