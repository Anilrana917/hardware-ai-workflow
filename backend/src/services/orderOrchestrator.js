import crypto from 'node:crypto';
import { withRetry } from './retryHandler.js';
import { runFallbackParser } from './fallbackParser.js';
import { validateExtractionAndCatalog } from './validatorService.js';

export function createOrderOrchestrator({
  config,
  catalog,
  logger,
  costTracker,
  aiAgentService,
  stockService,
  idempotencyStore,
  orderStore,
}) {
  const stats = {
    totalRequests: 0,
    idempotentReplays: 0,
    aiSuccessCount: 0,
    retriesTriggered: 0,
    fallbackCount: 0,
    hallucinationsCaught: 0,
    schemaFailures: 0,
    approvedOrders: 0,
    rejectedOrders: 0,
  };

  function generateOrderId() {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `ORD-${Date.now().toString().slice(-6)}-${suffix}`;
  }

  async function processCustomerMessage({
    message,
    requestId,
    customerName = 'Walk-in Customer',
    simulateMode = 'normal',
  }) {
    const trimmedMessage = (message || '').trim();
    const resolvedRequestId =
      requestId && String(requestId).trim()
        ? String(requestId).trim()
        : `req-${crypto.randomUUID().slice(0, 8)}`;

    stats.totalRequests += 1;

    // 1. Idempotency Check
    const cached = idempotencyStore.get(resolvedRequestId);
    if (cached) {
      stats.idempotentReplays += 1;
      logger.info('IDEMPOTENT_REPLAY', {
        requestId: resolvedRequestId,
        orderId: cached.response.orderId,
        message: 'Duplicate requestId detected; returning cached response without reprocessing.',
      });
      return {
        ...cached.response,
        idempotentReplay: true,
        replayedAt: new Date().toISOString(),
        cachedAt: cached.cachedAt,
      };
    }

    const orderId = generateOrderId();
    logger.info('REQUEST_RECEIVED', {
      requestId: resolvedRequestId,
      orderId,
      customerName,
      messageLength: trimmedMessage.length,
      simulateMode,
    });

    // 2. Cost Ceiling Pre-flight Check
    const simulatedExtraCostUsd =
      simulateMode === 'budget_exceed' ? config.costCeilings.perRequestMaxUsd + 0.01 : 0;
    const budgetCheck = costTracker.canProceedWithAi({ simulatedExtraCostUsd });

    let extractionSource = 'MOCK_LLM';
    let rawExtraction = null;
    let fallbackReason = null;
    let retryInfo = { attempts: 0, attemptHistory: [] };
    let tokenUsage = {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      model: 'rule-based-fallback-v1',
    };

    if (!budgetCheck.allowed) {
      fallbackReason = budgetCheck.reason;
      logger.warn('COST_CEILING_EXCEEDED', {
        requestId: resolvedRequestId,
        orderId,
        ...budgetCheck,
      });
      extractionSource = 'RULE_BASED_FALLBACK';
      stats.fallbackCount += 1;
      rawExtraction = runFallbackParser(trimmedMessage, catalog);
      logger.info('FALLBACK_PARSER_EXECUTED', {
        requestId: resolvedRequestId,
        orderId,
        reason: fallbackReason,
        itemsFound: rawExtraction.items.length,
      });
    } else {
      // 3. AI Extraction with Exponential Backoff Retry
      try {
        const retryResult = await withRetry(
          (attempt) =>
            aiAgentService.extractOrder(trimmedMessage, {
              simulateMode,
              attempt,
            }),
          {
            maxRetries: config.ai.maxRetries,
            baseDelayMs: config.ai.retryBaseDelayMs,
            timeoutMs: config.ai.timeoutMs,
            onRetry: ({ attempt, nextAttempt, delayMs, error }) => {
              stats.retriesTriggered += 1;
              logger.warn('AI_EXTRACTION_RETRY', {
                requestId: resolvedRequestId,
                orderId,
                attempt,
                nextAttempt,
                delayMs,
                errorCode: error.code || 'AI_ERROR',
                errorMessage: error.message,
              });
            },
          }
        );

        retryInfo = {
          attempts: retryResult.attempts,
          attemptHistory: retryResult.attemptHistory,
        };
        rawExtraction = retryResult.result;
        const recorded = costTracker.recordUsage(rawExtraction.usage || {});
        tokenUsage = {
          ...recorded,
          model: rawExtraction.usage?.model || config.ai.modelName,
        };
        stats.aiSuccessCount += 1;

        logger.info('AI_EXTRACTION_SUCCESS', {
          requestId: resolvedRequestId,
          orderId,
          attempts: retryInfo.attempts,
          model: tokenUsage.model,
          totalTokens: tokenUsage.totalTokens,
          estimatedCostUsd: tokenUsage.estimatedCostUsd,
        });
      } catch (err) {
        retryInfo = {
          attempts: err.attempts || config.ai.maxRetries + 1,
          attemptHistory: err.attemptHistory || [],
        };
        fallbackReason = err.code || 'AI_FAILURE';
        stats.fallbackCount += 1;
        extractionSource = 'RULE_BASED_FALLBACK';

        logger.error('AI_EXTRACTION_FAILED_TRIGGERING_FALLBACK', {
          requestId: resolvedRequestId,
          orderId,
          attempts: retryInfo.attempts,
          errorCode: fallbackReason,
          errorMessage: err.message,
        });

        rawExtraction = runFallbackParser(trimmedMessage, catalog);
        logger.info('FALLBACK_PARSER_EXECUTED', {
          requestId: resolvedRequestId,
          orderId,
          reason: fallbackReason,
          itemsFound: rawExtraction.items.length,
        });
      }
    }

    // 4. Strict Schema & Catalog Anti-Hallucination Validation
    let validation = validateExtractionAndCatalog(rawExtraction, catalog);

    if (!validation.schemaValid) {
      stats.schemaFailures += 1;
      logger.error('SCHEMA_VALIDATION_FAILED', {
        requestId: resolvedRequestId,
        orderId,
        schemaErrors: validation.schemaErrors,
      });

      // Recover safely using deterministic fallback parser
      fallbackReason = fallbackReason || 'SCHEMA_VALIDATION_FAILED';
      extractionSource = 'RULE_BASED_FALLBACK';
      stats.fallbackCount += 1;
      rawExtraction = runFallbackParser(trimmedMessage, catalog);
      validation = validateExtractionAndCatalog(rawExtraction, catalog);
      validation.ambiguities.unshift(
        'Primary AI output failed strict JSON schema validation; recovered with rule-based fallback parser.'
      );
    }

    if (validation.hallucinationDetected) {
      stats.hallucinationsCaught += validation.rejectedItems.length;
      logger.warn('HALLUCINATION_PREVENTED', {
        requestId: resolvedRequestId,
        orderId,
        rejectedSkus: validation.rejectedItems.map((i) => i.sku),
        count: validation.rejectedItems.length,
      });
    }

    logger.info('VALIDATION_COMPLETED', {
      requestId: resolvedRequestId,
      orderId,
      schemaValid: validation.schemaValid,
      validItemCount: validation.validItems.length,
      rejectedItemCount: validation.rejectedItems.length,
      hallucinationDetected: validation.hallucinationDetected,
      ambiguityCount: validation.ambiguities.length,
    });

    // 5. Stock Availability Check
    const stockCheck = stockService.checkAvailability(validation.validItems);

    let status = 'READY_FOR_APPROVAL';
    if (
      validation.hallucinationDetected ||
      validation.validItems.length === 0 ||
      validation.ambiguities.length > 0 ||
      stockCheck.hasMissingQuantity
    ) {
      status = 'NEEDS_CLARIFICATION';
    } else if (!stockCheck.allSufficient) {
      status = 'INSUFFICIENT_STOCK';
    }

    let stockHold = [];
    if (status === 'READY_FOR_APPROVAL') {
      stockHold = stockService.reserveForOrder(orderId, stockCheck.items);
    }

    logger.info('STOCK_CHECK_COMPLETED', {
      requestId: resolvedRequestId,
      orderId,
      status,
      allSufficient: stockCheck.allSufficient,
      hasMissingQuantity: stockCheck.hasMissingQuantity,
      reservedItems: stockHold.length,
      estimatedOrderValue: stockCheck.estimatedOrderValue,
    });

    const now = new Date().toISOString();
    const order = {
      orderId,
      requestId: resolvedRequestId,
      customerName,
      rawMessage: trimmedMessage,
      status,
      humanDecision: 'PENDING',
      humanNote: null,
      decidedAt: null,
      decidedBy: null,
      extractionSource,
      fallbackReason,
      simulateMode,
      urgency: validation.urgency,
      confidence: validation.confidence,
      ambiguities: validation.ambiguities,
      extractedData: {
        items: validation.validItems,
        rejectedItems: validation.rejectedItems,
        hallucinationDetected: validation.hallucinationDetected,
        urgency: validation.urgency,
        confidence: validation.confidence,
        ambiguities: validation.ambiguities,
      },
      stockCheck,
      stockHold,
      retryInfo,
      tokenUsage,
      budgetCheck,
      createdAt: now,
      idempotentReplay: false,
    };

    orderStore.save(order);
    idempotencyStore.set(resolvedRequestId, order);

    logger.info('ORDER_PROPOSED', {
      requestId: resolvedRequestId,
      orderId,
      status,
      extractionSource,
      estimatedOrderValue: stockCheck.estimatedOrderValue,
    });

    return order;
  }

  function decideOrder({ orderId, decision, note = '', actor = 'Store Admin' }) {
    const order = orderStore.get(orderId);
    if (!order) {
      return { ok: false, code: 404, error: `Order "${orderId}" not found.` };
    }

    if (order.humanDecision !== 'PENDING') {
      return {
        ok: false,
        code: 409,
        error: `Order "${orderId}" has already been ${order.humanDecision}.`,
        order,
      };
    }

    if (decision === 'APPROVE') {
      const committed = stockService.commitHold(orderId);
      order.humanDecision = 'APPROVED';
      order.stockHold = [];
      order.committedStock = committed;
      stats.approvedOrders += 1;
    } else if (decision === 'REJECT') {
      const released = stockService.releaseHold(orderId);
      order.humanDecision = 'REJECTED';
      order.stockHold = [];
      order.releasedStock = released;
      stats.rejectedOrders += 1;
    } else {
      return { ok: false, code: 400, error: 'Decision must be APPROVE or REJECT.' };
    }

    order.humanNote = note || null;
    order.decidedAt = new Date().toISOString();
    order.decidedBy = actor;
    orderStore.save(order);

    logger.info('HUMAN_DECISION_RECORDED', {
      requestId: order.requestId,
      orderId: order.orderId,
      decision: order.humanDecision,
      previousProposalStatus: order.status,
      actor,
      note: order.humanNote,
    });

    return { ok: true, order };
  }

  function getMetrics() {
    return {
      ...stats,
      idempotencyCacheSize: idempotencyStore.size(),
      ordersCount: orderStore.count(),
      cost: costTracker.getSummary(),
    };
  }

  function resetAll() {
    orderStore.reset();
    idempotencyStore.reset();
    stockService.reset();
    costTracker.reset();
    logger.reset();
    Object.keys(stats).forEach((key) => {
      stats[key] = 0;
    });
    logger.info('SYSTEM_RESET', { message: 'Demo state reset to initial fictional dataset.' });
  }

  return {
    processCustomerMessage,
    decideOrder,
    getMetrics,
    resetAll,
  };
}
