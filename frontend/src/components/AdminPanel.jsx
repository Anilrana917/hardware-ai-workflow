import React, { useState } from 'react';
import StatusBadge from './StatusBadge.jsx';

export default function AdminPanel({
  orders,
  inventory,
  logs,
  adminToken,
  onAdminTokenChange,
  onApprove,
  onReject,
  onReset,
  actionMessage,
}) {
  const [activeTab, setActiveTab] = useState('orders');
  const [notesByOrder, setNotesByOrder] = useState({});
  const [expandedJson, setExpandedJson] = useState({});
  const [logFilter, setLogFilter] = useState('');
  const [busyOrderId, setBusyOrderId] = useState(null);

  const isUsingDemoToken = adminToken === 'baddi-admin-local-2026';

  async function handleAction(orderId, type) {
    setBusyOrderId(orderId);
    try {
      const note = notesByOrder[orderId] || '';
      if (type === 'approve') {
        await onApprove(orderId, note);
      } else {
        await onReject(orderId, note);
      }
    } finally {
      setBusyOrderId(null);
    }
  }

  function toggleJson(orderId) {
    setExpandedJson((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  }

  const filteredLogs = logFilter.trim()
    ? logs.filter(
        (l) =>
          (l.requestId || '').toLowerCase().includes(logFilter.toLowerCase()) ||
          (l.event || '').toLowerCase().includes(logFilter.toLowerCase()) ||
          (l.orderId || '').toLowerCase().includes(logFilter.toLowerCase())
      )
    : logs;

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Store Admin &amp; Human Approval</h2>
          <p className="panel-subtitle">Review AI extraction, stock checks, costs, and authorize orders</p>
        </div>

        <div className="tab-strip">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'orders' ? 'active' : ''}`}
            onClick={() => setActiveTab('orders')}
          >
            Orders ({orders.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'inventory' ? 'active' : ''}`}
            onClick={() => setActiveTab('inventory')}
          >
            Live Stock
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'logs' ? 'active' : ''}`}
            onClick={() => setActiveTab('logs')}
          >
            JSON Logs ({logs.length})
          </button>
        </div>
      </div>

      <div className="auth-bar">
        <div className="auth-left">
          <span className="field-label">Mock Admin Token (x-admin-token)</span>
          <input
            type="text"
            className="auth-input mono"
            value={adminToken}
            onChange={(e) => onAdminTokenChange(e.target.value)}
            placeholder="Enter admin token"
          />
        </div>
        <div className="auth-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              onAdminTokenChange(
                isUsingDemoToken ? 'invalid-token-test' : 'baddi-admin-local-2026'
              )
            }
          >
            {isUsingDemoToken ? 'Simulate 401' : 'Restore Valid Token'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
            Reset Demo
          </button>
        </div>
      </div>

      {actionMessage && (
        <div className={`alert-banner alert-${actionMessage.type}`}>
          <strong>{actionMessage.title}:</strong> {actionMessage.text}
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="orders-list">
          {orders.length === 0 ? (
            <div className="empty-state">
              <p className="empty-title">No incoming orders yet</p>
              <p className="empty-desc">
                Click one of the 1-click test scenarios in the Customer Simulator panel to run the orchestration pipeline.
              </p>
            </div>
          ) : (
            orders.map((order) => (
              <article key={order.orderId} className="order-card">
                <div className="order-top">
                  <div>
                    <div className="order-id-row">
                      <span className="mono order-id">{order.orderId}</span>
                      <span className="mono req-id">req: {order.requestId}</span>
                      {order.urgency === 'HIGH' && <StatusBadge value="HIGH" />}
                      {order.fallbackReason && (
                        <span className="badge badge-fallback-tag">
                          Fallback: {order.fallbackReason}
                        </span>
                      )}
                      {order.extractedData?.hallucinationDetected && (
                        <span className="badge badge-hallucination">
                          Hallucination Blocked
                        </span>
                      )}
                    </div>
                    <div className="order-meta">
                      {order.customerName} • {new Date(order.createdAt).toLocaleTimeString()} • Confidence:{' '}
                      <strong>{Math.round((order.confidence || 0) * 100)}%</strong>
                    </div>
                  </div>
                  <div className="order-badges">
                    <StatusBadge value={order.status} />
                    <StatusBadge value={order.humanDecision} />
                  </div>
                </div>

                <div className="raw-message">
                  <span className="raw-label">Raw Message:</span> "{order.rawMessage}"
                </div>

                {order.ambiguities?.length > 0 && (
                  <div className="warning-box">
                    <div className="warning-title">Clarification / Validator Flags</div>
                    <ul>
                      {order.ambiguities.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {order.extractedData?.rejectedItems?.length > 0 && (
                  <div className="danger-box">
                    <div className="danger-title">Rejected Hallucinated SKUs (Not in Catalog)</div>
                    {order.extractedData.rejectedItems.map((item, idx) => (
                      <div key={idx} className="rejected-row">
                        <span className="mono">{item.sku}</span> — {item.name} ({item.reason})
                      </div>
                    ))}
                  </div>
                )}

                {order.stockCheck?.items?.length > 0 && (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>SKU</th>
                          <th>Item</th>
                          <th>Req</th>
                          <th>Free Stock</th>
                          <th>Aisle</th>
                          <th>Total (₹)</th>
                          <th>Check</th>
                        </tr>
                      </thead>
                      <tbody>
                        {order.stockCheck.items.map((item) => (
                          <tr key={item.sku}>
                            <td className="mono">{item.sku}</td>
                            <td>{item.name}</td>
                            <td>
                              {item.requestedQty === null ? '?' : item.requestedQty} {item.unit}
                            </td>
                            <td>
                              {item.availableQty} {item.unit}
                              {item.shortfall > 0 && (
                                <span className="shortfall-text"> (-{item.shortfall})</span>
                              )}
                            </td>
                            <td className="mono">{item.aisle}</td>
                            <td className="mono">
                              {item.lineTotal > 0 ? `₹${item.lineTotal.toLocaleString('en-IN')}` : '—'}
                            </td>
                            <td>
                              <StatusBadge value={item.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="telemetry-strip">
                  <span>
                    Source: <strong>{order.extractionSource}</strong>
                  </span>
                  <span>
                    Retries: <strong>{order.retryInfo?.attempts ?? 0} attempt(s)</strong>
                  </span>
                  <span>
                    Tokens: <strong className="mono">{order.tokenUsage?.totalTokens ?? 0}</strong> (
                    {order.tokenUsage?.inputTokens ?? 0} in / {order.tokenUsage?.outputTokens ?? 0} out)
                  </span>
                  <span>
                    AI Cost:{' '}
                    <strong className="mono">
                      ${(order.tokenUsage?.estimatedCostUsd ?? 0).toFixed(6)}
                    </strong>
                  </span>
                  {order.stockCheck?.estimatedOrderValue > 0 && (
                    <span>
                      Est. Value:{' '}
                      <strong className="mono">
                        ₹{order.stockCheck.estimatedOrderValue.toLocaleString('en-IN')}
                      </strong>
                    </span>
                  )}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => toggleJson(order.orderId)}
                  >
                    {expandedJson[order.orderId] ? 'Hide JSON' : 'Inspect JSON'}
                  </button>
                </div>

                {expandedJson[order.orderId] && (
                  <pre className="json-viewer">
                    {JSON.stringify(order.extractedData, null, 2)}
                  </pre>
                )}

                {order.humanDecision === 'PENDING' ? (
                  <div className="decision-row">
                    <input
                      type="text"
                      className="note-input"
                      placeholder="Optional staff note (e.g., confirmed aisle stock or called customer)..."
                      value={notesByOrder[order.orderId] || ''}
                      onChange={(e) =>
                        setNotesByOrder((prev) => ({
                          ...prev,
                          [order.orderId]: e.target.value,
                        }))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-approve"
                      disabled={busyOrderId === order.orderId}
                      onClick={() => handleAction(order.orderId, 'approve')}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn-reject"
                      disabled={busyOrderId === order.orderId}
                      onClick={() => handleAction(order.orderId, 'reject')}
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <div className="decided-footer">
                    <span>
                      Decision: <strong>{order.humanDecision}</strong> by {order.decidedBy} at{' '}
                      {new Date(order.decidedAt).toLocaleTimeString()}
                    </span>
                    {order.humanNote && <span className="decided-note">Note: "{order.humanNote}"</span>}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      )}

      {activeTab === 'inventory' && (
        <div className="table-wrap inventory-tab">
          <table className="data-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                <th>Category</th>
                <th>On Hand</th>
                <th>Held</th>
                <th>Free</th>
                <th>Unit Price</th>
                <th>Aisle</th>
              </tr>
            </thead>
            <tbody>
              {inventory.map((item) => (
                <tr key={item.sku}>
                  <td className="mono">{item.sku}</td>
                  <td>{item.name}</td>
                  <td>{item.category}</td>
                  <td className="mono">
                    {item.available} {item.unit}
                  </td>
                  <td className="mono">{item.reserved}</td>
                  <td className={`mono ${item.lowStock ? 'text-danger' : 'text-ok'}`}>
                    {item.freeStock} {item.unit}
                  </td>
                  <td className="mono">₹{item.unitPrice}</td>
                  <td className="mono">{item.aisle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'logs' && (
        <div className="logs-tab">
          <input
            type="text"
            className="log-filter"
            placeholder="Filter logs by event, requestId, or orderId..."
            value={logFilter}
            onChange={(e) => setLogFilter(e.target.value)}
          />
          <div className="logs-stream">
            {filteredLogs.length === 0 ? (
              <div className="empty-state">No matching structured log entries.</div>
            ) : (
              filteredLogs.map((entry, idx) => (
                <div key={`${entry.timestamp}-${idx}`} className={`log-line log-${(entry.level || 'INFO').toLowerCase()}`}>
                  <span className="log-level">{entry.level}</span>
                  <span className="log-event">{entry.event}</span>
                  <pre className="log-json">{JSON.stringify(entry)}</pre>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
