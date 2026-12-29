import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfig } from './config.js';
import { createLogger } from './services/logger.js';
import { createCostTracker } from './services/costTracker.js';
import { createAiAgentService } from './services/aiAgentService.js';
import { createStockService } from './services/stockService.js';
import { createIdempotencyStore } from './services/idempotencyStore.js';
import { createOrderStore } from './services/orderStore.js';
import { createOrderOrchestrator } from './services/orderOrchestrator.js';
import { createAdminAuthMiddleware } from './middleware/adminAuth.js';

function loadJson(relativePath) {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const fullPath = path.join(currentDir, relativePath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
}

export function createApp(configOverrides = {}, dataOverrides = {}) {
  const config = createConfig(configOverrides);
  const catalog = dataOverrides.catalog || loadJson('./data/catalog.json');
  const initialStock = dataOverrides.initialStock || loadJson('./data/stock.json');

  const logger = createLogger(config.logging);
  const costTracker = createCostTracker(config);
  const aiAgentService = createAiAgentService({ catalog, config });
  const stockService = createStockService(initialStock, catalog);
  const idempotencyStore = createIdempotencyStore();
  const orderStore = createOrderStore();

  const orchestrator = createOrderOrchestrator({
    config,
    catalog,
    logger,
    costTracker,
    aiAgentService,
    stockService,
    idempotencyStore,
    orderStore,
  });

  const requireAdminAuth = createAdminAuthMiddleware({ config, logger });

  const app = express();
  app.use(cors());
  app.use(express.json());

  // Normalize Netlify Functions proxy paths to /api/*
  app.use((req, _res, next) => {
    const fnPrefix = '/.netlify/functions/api';
    if (req.url.startsWith(fnPrefix)) {
      const rest = req.url.slice(fnPrefix.length) || '/';
      req.url = rest.startsWith('/api')
        ? rest
        : `/api${rest.startsWith('/') ? rest : `/${rest}`}`;
    } else if (!req.url.startsWith('/api')) {
      req.url = `/api${req.url.startsWith('/') ? req.url : `/${req.url}`}`;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      storeName: config.storeName,
      mode: 'offline-local-mock',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/catalog', (_req, res) => {
    res.json({ storeName: config.storeName, currency: config.currency, items: catalog });
  });

  app.get('/api/inventory', (_req, res) => {
    res.json({ items: stockService.getSnapshot() });
  });

  app.get('/api/metrics', (_req, res) => {
    res.json(orchestrator.getMetrics());
  });

  app.get('/api/logs', (req, res) => {
    const { requestId, orderId, limit } = req.query;
    res.json({
      logs: logger.getLogs({
        requestId: requestId ? String(requestId) : undefined,
        orderId: orderId ? String(orderId) : undefined,
        limit: limit ? Number(limit) : 100,
      }),
    });
  });

  app.get('/api/orders', (_req, res) => {
    res.json({ orders: orderStore.list() });
  });

  app.get('/api/orders/:orderId', (req, res) => {
    const order = orderStore.get(req.params.orderId);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    return res.json(order);
  });

  app.post('/api/orders/message', async (req, res) => {
    try {
      const { message, requestId, idempotencyKey, customerName, simulateMode } = req.body || {};

      if (!message || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({
          error: 'Invalid request',
          message: 'A non-empty "message" string is required.',
        });
      }

      const resolvedKey =
        requestId || idempotencyKey || req.header('x-idempotency-key') || undefined;

      const allowedModes = new Set([
        'normal',
        'fail_once',
        'fail_always',
        'timeout',
        'hallucinate',
        'malformed_json',
        'budget_exceed',
      ]);
      const safeMode = allowedModes.has(simulateMode) ? simulateMode : 'normal';

      const result = await orchestrator.processCustomerMessage({
        message,
        requestId: resolvedKey,
        customerName:
          customerName && String(customerName).trim()
            ? String(customerName).trim()
            : 'Walk-in Customer',
        simulateMode: safeMode,
      });

      return res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (err) {
      logger.error('UNHANDLED_ORDER_ERROR', { error: err.message });
      return res.status(500).json({ error: 'Internal Server Error', message: err.message });
    }
  });

  app.post('/api/orders/:orderId/approve', requireAdminAuth, (req, res) => {
    const { note, actor } = req.body || {};
    const outcome = orchestrator.decideOrder({
      orderId: req.params.orderId,
      decision: 'APPROVE',
      note,
      actor: actor || 'Store Admin',
    });
    if (!outcome.ok) {
      return res.status(outcome.code).json({ error: outcome.error, order: outcome.order });
    }
    return res.json(outcome.order);
  });

  app.post('/api/orders/:orderId/reject', requireAdminAuth, (req, res) => {
    const { note, actor } = req.body || {};
    const outcome = orchestrator.decideOrder({
      orderId: req.params.orderId,
      decision: 'REJECT',
      note,
      actor: actor || 'Store Admin',
    });
    if (!outcome.ok) {
      return res.status(outcome.code).json({ error: outcome.error, order: outcome.order });
    }
    return res.json(outcome.order);
  });

  app.post('/api/admin/reset', requireAdminAuth, (_req, res) => {
    orchestrator.resetAll();
    res.json({ ok: true, message: 'All orders, stock holds, logs, and metrics have been reset.' });
  });

  return { app, config, orchestrator, logger, stockService, costTracker };
}
