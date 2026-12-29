import React, { useState } from 'react';
import StatusBadge from './StatusBadge.jsx';

const PRESET_SCENARIOS = [
  {
    id: 'normal',
    tag: 'Case 1 • Normal',
    title: 'Standard Plumbing Order',
    message: 'need 4 taps and 10 metres of pipe',
    customerName: 'Ramesh Verma',
    tone: 'preset-green',
  },
  {
    id: 'ambiguous',
    tag: 'Case 2 • Ambiguous',
    title: 'Vague Items & Qty',
    message: 'send me some pipes and a good wrench',
    customerName: 'Priya Thakur',
    tone: 'preset-amber',
  },
  {
    id: 'out_of_stock',
    tag: 'Case 3 • Out of Stock',
    title: 'Urgent Bulk Shortage',
    message: 'need 500 brass taps immediately',
    customerName: 'Vikram Industrial Works',
    tone: 'preset-red',
  },
];

const SIMULATE_MODES = [
  { value: 'normal', label: 'Normal — Deterministic Mock LLM' },
  { value: 'fail_once', label: 'Fail Once — Retry Recovers (Attempt 2)' },
  { value: 'fail_always', label: 'AI Crash — Retries -> Rule Fallback' },
  { value: 'timeout', label: 'AI Timeout — Retries -> Rule Fallback' },
  { value: 'hallucinate', label: 'Hallucinate — Inject Fake SKU (BHS-GLD-999)' },
  { value: 'malformed_json', label: 'Malformed JSON — Schema Guard -> Fallback' },
  { value: 'budget_exceed', label: 'Cost Ceiling Exceeded — Zero-Cost Fallback' },
];

function makeKey() {
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function CustomerPanel({ onSendMessage, loading, lastResponse }) {
  const [customerName, setCustomerName] = useState('Ramesh Verma');
  const [message, setMessage] = useState('need 4 taps and 10 metres of pipe');
  const [requestId, setRequestId] = useState(makeKey);
  const [simulateMode, setSimulateMode] = useState('normal');
  const [lastUsedKey, setLastUsedKey] = useState('');

  async function sendPayload(override) {
    const nextMsg = (override?.message ?? message).trim();
    if (!nextMsg) return;
    const nextKey = (override?.requestId ?? requestId).trim() || makeKey();
    const nextName = (override?.customerName ?? customerName).trim() || 'Walk-in Customer';
    const nextMode = override?.simulateMode ?? simulateMode;

    setLastUsedKey(nextKey);
    await onSendMessage({
      message: nextMsg,
      requestId: nextKey,
      customerName: nextName,
      simulateMode: nextMode,
    });

    if (!override?.keepKey) {
      setRequestId(makeKey());
    }
  }

  async function handlePresetClick(preset) {
    const newKey = makeKey();
    setCustomerName(preset.customerName);
    setMessage(preset.message);
    setRequestId(newKey);
    await sendPayload({
      customerName: preset.customerName,
      message: preset.message,
      requestId: newKey,
      simulateMode,
    });
  }

  async function handleReplayLast() {
    if (!lastUsedKey) return;
    await sendPayload({
      requestId: lastUsedKey,
      keepKey: true,
    });
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Customer Simulator</h2>
          <p className="panel-subtitle">Send natural language WhatsApp/counter order requests</p>
        </div>
        <span className="pill-offline">Offline Mock</span>
      </div>

      <div className="preset-section">
        <div className="field-label">1-Click Test Scenarios</div>
        <div className="preset-grid">
          {PRESET_SCENARIOS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-card ${preset.tone}`}
              disabled={loading}
              onClick={() => handlePresetClick(preset)}
            >
              <span className="preset-tag">{preset.tag}</span>
              <span className="preset-title">{preset.title}</span>
              <span className="preset-msg">"{preset.message}"</span>
            </button>
          ))}
        </div>
      </div>

      <form
        className="sim-form"
        onSubmit={(e) => {
          e.preventDefault();
          sendPayload();
        }}
      >
        <div className="form-row-2">
          <label className="field">
            <span className="field-label">Customer Name</span>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g., Ramesh Verma"
            />
          </label>

          <label className="field">
            <span className="field-label">Idempotency Key (requestId)</span>
            <div className="input-with-btn">
              <input
                type="text"
                value={requestId}
                onChange={(e) => setRequestId(e.target.value)}
                placeholder="req-abc123"
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setRequestId(makeKey())}
                title="Generate new key"
              >
                New
              </button>
            </div>
          </label>
        </div>

        <label className="field">
          <span className="field-label">Customer Message</span>
          <textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder='Try: "need 3 valves and 2 rolls of teflon tape"'
          />
        </label>

        <label className="field">
          <span className="field-label">AI Agent Simulation Mode</span>
          <select
            value={simulateMode}
            onChange={(e) => setSimulateMode(e.target.value)}
          >
            {SIMULATE_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>

        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={loading || !message.trim()}>
            {loading ? 'Processing Pipeline...' : 'Send Order Message'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading || !lastUsedKey}
            onClick={handleReplayLast}
            title={lastUsedKey ? `Resend with ${lastUsedKey}` : 'Send a message first'}
          >
            Replay Last Key
          </button>
        </div>
      </form>

      {lastResponse && (
        <div className="last-response-card">
          <div className="last-response-header">
            <span className="field-label">Last Pipeline Result</span>
            <span className={`http-pill ${lastResponse.data.idempotentReplay ? 'http-replay' : 'http-created'}`}>
              HTTP {lastResponse.httpStatus} {lastResponse.data.idempotentReplay ? '• Cached Replay' : '• Processed'}
            </span>
          </div>
          <div className="last-response-grid">
            <div>
              <span className="kv-label">Order ID</span>
              <span className="kv-value mono">{lastResponse.data.orderId}</span>
            </div>
            <div>
              <span className="kv-label">Status</span>
              <StatusBadge value={lastResponse.data.status} />
            </div>
            <div>
              <span className="kv-label">Source</span>
              <StatusBadge value={lastResponse.data.extractionSource} />
            </div>
            <div>
              <span className="kv-label">Attempts / Cost</span>
              <span className="kv-value mono">
                {lastResponse.data.retryInfo?.attempts ?? 0} try • $
                {(lastResponse.data.tokenUsage?.estimatedCostUsd ?? 0).toFixed(6)}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
