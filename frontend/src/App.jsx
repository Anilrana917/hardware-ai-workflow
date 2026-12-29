import React, { useCallback, useEffect, useState } from 'react';
import {
  approveOrder,
  fetchDashboardState,
  rejectOrder,
  resetDemoData,
  submitCustomerMessage,
} from './api.js';
import CustomerPanel from './components/CustomerPanel.jsx';
import AdminPanel from './components/AdminPanel.jsx';

export default function App() {
  const [orders, setOrders] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [logs, setLogs] = useState([]);
  const [adminToken, setAdminToken] = useState('baddi-admin-local-2026');
  const [loadingSend, setLoadingSend] = useState(false);
  const [lastResponse, setLastResponse] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);
  const [connectionError, setConnectionError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const data = await fetchDashboardState();
      setOrders(data.orders);
      setInventory(data.inventory);
      setMetrics(data.metrics);
      setLogs(data.logs);
      setConnectionError('');
    } catch (err) {
      setConnectionError(
        `Backend unreachable (${err.message}). Make sure the Express server is running on port 3001.`
      );
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleSendMessage(payload) {
    setLoadingSend(true);
    setActionMessage(null);
    try {
      const res = await submitCustomerMessage(payload);
      setLastResponse({ httpStatus: res.status, data: res.data });
      if (res.data.idempotentReplay) {
        setActionMessage({
          type: 'info',
          title: 'Idempotent Replay (HTTP 200)',
          text: `Duplicate requestId "${payload.requestId}" returned cached order ${res.data.orderId} without creating a duplicate or holding extra stock.`,
        });
      }
      await refresh();
    } catch (err) {
      setActionMessage({
        type: 'error',
        title: `Submission Failed (${err.status || 'Network'})`,
        text: err.message,
      });
    } finally {
      setLoadingSend(false);
    }
  }

  async function handleApprove(orderId, note) {
    setActionMessage(null);
    try {
      await approveOrder(orderId, adminToken, note);
      setActionMessage({
        type: 'success',
        title: 'Order Approved',
        text: `${orderId} has been approved by Store Admin and stock holds were committed.`,
      });
      await refresh();
    } catch (err) {
      setActionMessage({
        type: 'error',
        title: err.status === 401 ? '401 Unauthorized' : 'Approve Failed',
        text: err.message,
      });
      await refresh();
    }
  }

  async function handleReject(orderId, note) {
    setActionMessage(null);
    try {
      await rejectOrder(orderId, adminToken, note);
      setActionMessage({
        type: 'warning',
        title: 'Order Rejected',
        text: `${orderId} was rejected and any reserved stock hold was released.`,
      });
      await refresh();
    } catch (err) {
      setActionMessage({
        type: 'error',
        title: err.status === 401 ? '401 Unauthorized' : 'Reject Failed',
        text: err.message,
      });
      await refresh();
    }
  }

  async function handleReset() {
    setActionMessage(null);
    try {
      await resetDemoData(adminToken);
      setLastResponse(null);
      setActionMessage({
        type: 'info',
        title: 'Demo Reset',
        text: 'Orders, stock holds, logs, and cost counters reset to initial fictional values.',
      });
      await refresh();
    } catch (err) {
      setActionMessage({
        type: 'error',
        title: err.status === 401 ? '401 Unauthorized' : 'Reset Failed',
        text: err.message,
      });
    }
  }

  const cost = metrics?.cost;

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
            </svg>
          </div>
          <div>
            <h1>Baddi Hardware &amp; Supplies</h1>
            <p className="brand-sub">AI Order Extraction • Stock Validation • Human-in-the-Loop Approval</p>
          </div>
        </div>

        <div className="metrics-bar">
          <div className="metric-chip">
            <span className="metric-label">Orders</span>
            <span className="metric-val">{metrics?.ordersCount ?? 0}</span>
          </div>
          <div className="metric-chip">
            <span className="metric-label">Tokens</span>
            <span className="metric-val mono">{cost?.totalTokens ?? 0}</span>
          </div>
          <div className="metric-chip">
            <span className="metric-label">Daily AI Cost</span>
            <span className="metric-val mono">
              ${(cost?.totalCostUsd ?? 0).toFixed(5)} / ${(cost?.dailyMaxUsd ?? 0.25).toFixed(2)}
            </span>
          </div>
          <div className="metric-chip">
            <span className="metric-label">Retries / Fallbacks</span>
            <span className="metric-val">
              {metrics?.retriesTriggered ?? 0} / {metrics?.fallbackCount ?? 0}
            </span>
          </div>
          <div className="metric-chip">
            <span className="metric-label">Replays</span>
            <span className="metric-val">{metrics?.idempotentReplays ?? 0}</span>
          </div>
        </div>
      </header>

      {connectionError && (
        <div className="connection-banner">{connectionError}</div>
      )}

      <main className="workspace-grid">
        <CustomerPanel
          onSendMessage={handleSendMessage}
          loading={loadingSend}
          lastResponse={lastResponse}
        />

        <AdminPanel
          orders={orders}
          inventory={inventory}
          logs={logs}
          adminToken={adminToken}
          onAdminTokenChange={setAdminToken}
          onApprove={handleApprove}
          onReject={handleReject}
          onReset={handleReset}
          actionMessage={actionMessage}
        />
      </main>
    </div>
  );
}
