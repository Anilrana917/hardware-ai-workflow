const API_BASE = '/api';

async function parseResponse(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return { status: res.status, data };
}

export async function fetchDashboardState() {
  const [ordersRes, inventoryRes, metricsRes, logsRes, catalogRes] = await Promise.all([
    fetch(`${API_BASE}/orders`),
    fetch(`${API_BASE}/inventory`),
    fetch(`${API_BASE}/metrics`),
    fetch(`${API_BASE}/logs?limit=80`),
    fetch(`${API_BASE}/catalog`),
  ]);

  const [orders, inventory, metrics, logs, catalog] = await Promise.all([
    parseResponse(ordersRes),
    parseResponse(inventoryRes),
    parseResponse(metricsRes),
    parseResponse(logsRes),
    parseResponse(catalogRes),
  ]);

  return {
    orders: orders.data.orders || [],
    inventory: inventory.data.items || [],
    metrics: metrics.data,
    logs: logs.data.logs || [],
    catalog: catalog.data.items || [],
  };
}

export async function submitCustomerMessage(payload) {
  const res = await fetch(`${API_BASE}/orders/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function approveOrder(orderId, adminToken, note) {
  const res = await fetch(`${API_BASE}/orders/${orderId}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': adminToken,
    },
    body: JSON.stringify({ note, actor: 'Store Admin' }),
  });
  return parseResponse(res);
}

export async function rejectOrder(orderId, adminToken, note) {
  const res = await fetch(`${API_BASE}/orders/${orderId}/reject`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': adminToken,
    },
    body: JSON.stringify({ note, actor: 'Store Admin' }),
  });
  return parseResponse(res);
}

export async function resetDemoData(adminToken) {
  const res = await fetch(`${API_BASE}/admin/reset`, {
    method: 'POST',
    headers: {
      'x-admin-token': adminToken,
    },
  });
  return parseResponse(res);
}
