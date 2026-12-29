import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const ADMIN_TOKEN = 'test-admin-token-2026';

function buildTestApp(overrides = {}) {
  return createApp({
    adminToken: ADMIN_TOKEN,
    ai: {
      simulatedLatencyMs: 0,
      timeoutMs: 60,
      maxRetries: 2,
      retryBaseDelayMs: 5,
    },
    logging: {
      silent: true,
      maxInMemoryLogs: 250,
    },
    ...overrides,
  });
}

describe('Baddi Hardware & Supplies - Order Orchestrator API', () => {
  let ctx;

  beforeEach(() => {
    ctx = buildTestApp();
  });

  it('Case 1 (Normal): extracts taps and pipes, checks stock, reserves hold, returns READY_FOR_APPROVAL', async () => {
    const res = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-normal-001',
        customerName: 'Ramesh Verma',
        message: 'need 4 taps and 10 metres of pipe',
      });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('READY_FOR_APPROVAL');
    expect(res.body.extractionSource).toBe('MOCK_LLM');
    expect(res.body.idempotentReplay).toBe(false);
    expect(res.body.extractedData.hallucinationDetected).toBe(false);
    expect(res.body.extractedData.items).toHaveLength(2);

    const tapItem = res.body.extractedData.items.find((i) => i.sku === 'BHS-TAP-001');
    const pipeItem = res.body.extractedData.items.find((i) => i.sku === 'BHS-PIP-001');
    expect(tapItem.quantity).toBe(4);
    expect(pipeItem.quantity).toBe(10);
    expect(res.body.stockCheck.allSufficient).toBe(true);
    expect(res.body.stockCheck.estimatedOrderValue).toBe(4 * 320 + 10 * 85);
    expect(res.body.stockHold).toHaveLength(2);
    expect(res.body.tokenUsage.totalTokens).toBeGreaterThan(0);
    expect(res.body.tokenUsage.estimatedCostUsd).toBeGreaterThan(0);
  });

  it('Case 2 (Ambiguous): flags vague quantities & variants and returns NEEDS_CLARIFICATION', async () => {
    const res = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-ambig-001',
        message: 'send me some pipes and a good wrench',
      });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('NEEDS_CLARIFICATION');
    expect(res.body.ambiguities.length).toBeGreaterThanOrEqual(2);
    expect(res.body.confidence).toBeLessThan(0.7);
    expect(res.body.stockHold).toHaveLength(0);
  });

  it('Case 3 (Out of Stock): detects shortage and urgency, returns INSUFFICIENT_STOCK', async () => {
    const res = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-oos-001',
        message: 'need 500 brass taps immediately',
      });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('INSUFFICIENT_STOCK');
    expect(res.body.urgency).toBe('HIGH');
    expect(res.body.stockCheck.allSufficient).toBe(false);
    const tapCheck = res.body.stockCheck.items.find((i) => i.sku === 'BHS-TAP-001');
    expect(tapCheck.requestedQty).toBe(500);
    expect(tapCheck.availableQty).toBe(42);
    expect(tapCheck.shortfall).toBe(458);
    expect(res.body.stockHold).toHaveLength(0);
  });

  it('Hallucination Prevention: strips & flags non-existent SKU returned by AI agent', async () => {
    const res = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-hallucinate-001',
        message: 'need 4 taps and 10 metres of pipe',
        simulateMode: 'hallucinate',
      });

    expect(res.status).toBe(201);
    expect(res.body.extractedData.hallucinationDetected).toBe(true);
    expect(res.body.extractedData.rejectedItems).toHaveLength(1);
    expect(res.body.extractedData.rejectedItems[0].sku).toBe('BHS-GLD-999');
    expect(res.body.extractedData.rejectedItems[0].reason).toBe('SKU_NOT_IN_CATALOG');
    // Hallucinated item must NOT be inside valid items
    expect(res.body.extractedData.items.some((i) => i.sku === 'BHS-GLD-999')).toBe(false);
    expect(res.body.status).toBe('NEEDS_CLARIFICATION');
  });

  it('Idempotency: duplicate requestId returns cached response without duplicate orders or holds', async () => {
    const first = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-idem-xyz',
        message: 'need 4 taps and 10 metres of pipe',
      });

    const second = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-idem-xyz',
        message: 'need 4 taps and 10 metres of pipe',
      });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.idempotentReplay).toBe(true);
    expect(second.body.orderId).toBe(first.body.orderId);

    const ordersRes = await request(ctx.app).get('/api/orders');
    expect(ordersRes.body.orders).toHaveLength(1);

    const invRes = await request(ctx.app).get('/api/inventory');
    const tap = invRes.body.items.find((i) => i.sku === 'BHS-TAP-001');
    expect(tap.reserved).toBe(4); // Reserved only once, not 8

    const metricsRes = await request(ctx.app).get('/api/metrics');
    expect(metricsRes.body.idempotentReplays).toBe(1);
    expect(metricsRes.body.cost.aiCallsCount).toBe(1);
  });

  it('Security / Auth: rejects approval and rejection requests without valid x-admin-token with 401', async () => {
    const created = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-auth-001',
        message: 'need 4 taps and 10 metres of pipe',
      });

    const orderId = created.body.orderId;

    const noTokenApprove = await request(ctx.app)
      .post(`/api/orders/${orderId}/approve`)
      .send({ note: 'Trying without token' });
    expect(noTokenApprove.status).toBe(401);

    const badTokenReject = await request(ctx.app)
      .post(`/api/orders/${orderId}/reject`)
      .set('x-admin-token', 'wrong-token')
      .send({ note: 'Trying with wrong token' });
    expect(badTokenReject.status).toBe(401);

    const validApprove = await request(ctx.app)
      .post(`/api/orders/${orderId}/approve`)
      .set('x-admin-token', ADMIN_TOKEN)
      .send({ note: 'Verified stock in aisle A1 and B2' });

    expect(validApprove.status).toBe(200);
    expect(validApprove.body.humanDecision).toBe('APPROVED');

    // Stock should now be committed (available reduced from 42 -> 38, reserved -> 0)
    const invRes = await request(ctx.app).get('/api/inventory');
    const tap = invRes.body.items.find((i) => i.sku === 'BHS-TAP-001');
    expect(tap.available).toBe(38);
    expect(tap.reserved).toBe(0);
  });

  it('Failed AI Requests (Crash & Timeout): retries with backoff and falls back to rule-based parser', async () => {
    const crashRes = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-crash-001',
        message: 'need 4 taps and 10 metres of pipe',
        simulateMode: 'fail_always',
      });

    expect(crashRes.status).toBe(201);
    expect(crashRes.body.extractionSource).toBe('RULE_BASED_FALLBACK');
    expect(crashRes.body.retryInfo.attempts).toBe(3); // 1 initial + 2 retries
    expect(crashRes.body.fallbackReason).toBe('AI_SERVICE_UNAVAILABLE');
    expect(crashRes.body.tokenUsage.totalTokens).toBe(0);
    expect(crashRes.body.extractedData.items.length).toBeGreaterThanOrEqual(2);

    const timeoutRes = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-timeout-001',
        message: 'need 2 brass taps',
        simulateMode: 'timeout',
      });

    expect(timeoutRes.status).toBe(201);
    expect(timeoutRes.body.extractionSource).toBe('RULE_BASED_FALLBACK');
    expect(timeoutRes.body.retryInfo.attempts).toBe(3);
    expect(timeoutRes.body.fallbackReason).toBe('AI_TIMEOUT');
  });

  it('Transient AI Failure: recovers on retry attempt 2 without falling back', async () => {
    const res = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-retry-ok-001',
        message: 'need 4 taps and 10 metres of pipe',
        simulateMode: 'fail_once',
      });

    expect(res.status).toBe(201);
    expect(res.body.extractionSource).toBe('MOCK_LLM');
    expect(res.body.retryInfo.attempts).toBe(2);
    expect(res.body.status).toBe('READY_FOR_APPROVAL');
  });

  it('Cost Ceiling: falls back to zero-cost rule parser when daily budget ceiling is exceeded', async () => {
    const tightBudgetApp = buildTestApp({
      costCeilings: {
        perRequestMaxUsd: 0.005,
        dailyMaxUsd: 0.0001, // Lower than a single estimated AI call
        estimatedInputTokens: 320,
        estimatedOutputTokens: 180,
      },
    });

    const res = await request(tightBudgetApp.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-budget-001',
        message: 'need 4 taps and 10 metres of pipe',
      });

    expect(res.status).toBe(201);
    expect(res.body.extractionSource).toBe('RULE_BASED_FALLBACK');
    expect(res.body.fallbackReason).toBe('DAILY_CEILING_EXCEEDED');
    expect(res.body.tokenUsage.estimatedCostUsd).toBe(0);
  });

  it('Rejecting an order releases its reserved stock hold', async () => {
    const created = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-reject-hold-001',
        message: 'need 4 taps and 10 metres of pipe',
      });

    const beforeInv = await request(ctx.app).get('/api/inventory');
    expect(beforeInv.body.items.find((i) => i.sku === 'BHS-TAP-001').reserved).toBe(4);

    const rejected = await request(ctx.app)
      .post(`/api/orders/${created.body.orderId}/reject`)
      .set('x-admin-token', ADMIN_TOKEN)
      .send({ note: 'Customer cancelled order' });

    expect(rejected.status).toBe(200);
    expect(rejected.body.humanDecision).toBe('REJECTED');

    const afterInv = await request(ctx.app).get('/api/inventory');
    const tap = afterInv.body.items.find((i) => i.sku === 'BHS-TAP-001');
    expect(tap.available).toBe(42);
    expect(tap.reserved).toBe(0);
  });

  it('Structured Logs: records pipeline events for each request', async () => {
    const res = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-logs-001',
        message: 'need 4 taps and 10 metres of pipe',
      });

    const logsRes = await request(ctx.app).get('/api/logs?requestId=req-logs-001');
    const events = logsRes.body.logs.map((l) => l.event);
    expect(events).toContain('REQUEST_RECEIVED');
    expect(events).toContain('AI_EXTRACTION_SUCCESS');
    expect(events).toContain('VALIDATION_COMPLETED');
    expect(events).toContain('STOCK_CHECK_COMPLETED');
    expect(events).toContain('ORDER_PROPOSED');
    expect(res.body.orderId).toBeTruthy();
  });

  it('Malformed JSON from AI triggers schema validation failure and safe fallback', async () => {
    const res = await request(ctx.app)
      .post('/api/orders/message')
      .send({
        requestId: 'req-schema-fail-001',
        message: 'need 4 taps',
        simulateMode: 'malformed_json',
      });

    expect(res.status).toBe(201);
    expect(res.body.extractionSource).toBe('RULE_BASED_FALLBACK');
    expect(res.body.fallbackReason).toBe('SCHEMA_VALIDATION_FAILED');
    expect(res.body.extractedData.items.some((i) => i.sku === 'BHS-TAP-001')).toBe(true);
  });
});
