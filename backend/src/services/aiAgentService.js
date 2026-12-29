const NUMBER_WORDS = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  dozen: 12,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function estimateTokens(text, outputObj) {
  // Realistic lightweight prompt framing (~190 system/catalog tokens + user message)
  const promptOverhead = 195;
  const messageTokens = Math.max(8, Math.ceil(text.length / 4));
  const outputText = JSON.stringify(outputObj);
  const outputTokens = Math.max(40, Math.ceil(outputText.length / 3.8));
  return {
    inputTokens: promptOverhead + messageTokens,
    outputTokens,
  };
}

function findQuantityContext(lower, index) {
  const prefix = lower.slice(Math.max(0, index - 32), index).trim();

  const vagueMatch = prefix.match(/\b(some|few|several|couple of|couple|many|lot of|good|nice|decent|best)\b/i);
  const numMatch = prefix.match(/(\d+)\s*(?:metres?|meters?|m|pcs?|pieces?|rolls?|packs?|units?)?(?:\s+of)?$/i);
  const wordMatch = prefix.match(/\b(a|an|one|two|three|four|five|six|seven|eight|nine|ten|dozen)\b\s*(?:good|nice|decent|best|new|heavy|brass|chrome|upvc|pvc|gi)?\s*(?:metres?|meters?|m|pcs?|pieces?|rolls?|packs?|units?)?(?:\s+of)?$/i);

  if (numMatch) {
    return { quantity: Number(numMatch[1]), isVagueQty: false, rawQty: numMatch[1], adjective: null };
  }
  if (wordMatch) {
    const qtyWord = wordMatch[1].toLowerCase();
    const adjMatch = prefix.match(/\b(good|nice|decent|best)\b/i);
    return {
      quantity: NUMBER_WORDS[qtyWord],
      isVagueQty: false,
      rawQty: qtyWord,
      adjective: adjMatch ? adjMatch[1].toLowerCase() : null,
    };
  }
  if (vagueMatch) {
    return {
      quantity: null,
      isVagueQty: true,
      rawQty: vagueMatch[1].toLowerCase(),
      adjective: null,
    };
  }
  return { quantity: null, isVagueQty: true, rawQty: null, adjective: null };
}

function deterministicMockExtract(message, catalog) {
  const lower = message.toLowerCase().trim();
  const urgency = /\b(immediately|urgent|urgently|asap|emergency|right now)\b/i.test(lower)
    ? 'HIGH'
    : 'NORMAL';

  const items = [];
  const ambiguities = [];
  const matchedSkus = new Set();
  const matchedRanges = [];

  // Prefer longest alias so "brass taps" / "pipe wrench" / "chrome tap" match cleanly
  const aliasEntries = [];
  for (const product of catalog) {
    for (const alias of product.aliases) {
      aliasEntries.push({ alias: alias.toLowerCase(), product });
    }
  }
  aliasEntries.sort((a, b) => b.alias.length - a.alias.length);

  for (const { alias, product } of aliasEntries) {
    if (matchedSkus.has(product.sku)) continue;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    const match = regex.exec(lower);
    if (!match) continue;

    const start = match.index;
    const end = start + match[0].length;
    if (matchedRanges.some(([s, e]) => start < e && end > s)) continue;

    matchedRanges.push([start, end]);
    matchedSkus.add(product.sku);

    const ctx = findQuantityContext(lower, start);
    let itemConfidence = 0.95;

    if (ctx.isVagueQty) {
      itemConfidence = 0.46;
      ambiguities.push(
        `Unspecified quantity for "${alias}" (${ctx.rawQty ? `"${ctx.rawQty}"` : 'missing count'}). Please specify exact ${product.unit}.`
      );
    }

    // Ambiguous product variant detection when user uses broad category words
    if (alias === 'pipes' || alias === 'pipe') {
      if (ctx.isVagueQty) {
        itemConfidence = Math.min(itemConfidence, 0.44);
        ambiguities.push(
          'Pipe type is ambiguous: UPVC Water Pipe (1/2 inch, BHS-PIP-001) vs GI Heavy Duty Pipe (1 inch, BHS-PIP-002).'
        );
      }
    }

    if (alias === 'wrench' && (ctx.adjective || !/\badjustable\b|\bpipe wrench\b/i.test(lower))) {
      itemConfidence = Math.min(itemConfidence, ctx.adjective ? 0.48 : 0.62);
      ambiguities.push(
        `Wrench specification is ambiguous${ctx.adjective ? ` ("${ctx.adjective} wrench")` : ''}: Adjustable Spanner Wrench (10 inch, BHS-WRN-001) vs Pipe Wrench Heavy Duty (14 inch, BHS-WRN-002).`
      );
    }

    items.push({
      sku: product.sku,
      name: product.name,
      quantity: ctx.quantity,
      unit: product.unit,
      confidence: Number(itemConfidence.toFixed(2)),
      rawMention: `${ctx.rawQty ? `${ctx.rawQty} ` : ''}${match[0]}`.trim(),
    });
  }

  if (items.length === 0) {
    ambiguities.push(
      'No recognizable hardware items found in the message. Please mention product names like taps, pipes, wrenches, elbows, valves, tape, or screws.'
    );
  }

  const overallConfidence =
    items.length > 0
      ? Number((items.reduce((sum, i) => sum + i.confidence, 0) / items.length).toFixed(2))
      : 0.2;

  return {
    items,
    urgency,
    confidence: overallConfidence,
    ambiguities,
  };
}

export function createAiAgentService({ catalog, config }) {
  async function extractOrder(message, { simulateMode = 'normal', attempt = 1 } = {}) {
    const latency = config.ai.simulatedLatencyMs;

    if (simulateMode === 'timeout') {
      await sleep(config.ai.timeoutMs + 250);
      const err = new Error('Simulated upstream LLM timeout');
      err.code = 'AI_TIMEOUT';
      throw err;
    }

    if (latency > 0) {
      await sleep(latency);
    }

    if (simulateMode === 'fail_always') {
      const err = new Error('Simulated mock LLM 503 service unavailable');
      err.code = 'AI_SERVICE_UNAVAILABLE';
      throw err;
    }

    if (simulateMode === 'fail_once' && attempt === 1) {
      const err = new Error('Simulated transient mock LLM 500 error on attempt 1');
      err.code = 'AI_TRANSIENT_ERROR';
      throw err;
    }

    if (simulateMode === 'malformed_json') {
      return {
        items: [{ badField: 'oops', quantity: -5 }],
        confidence: 1.9,
        usage: {
          inputTokens: 210,
          outputTokens: 45,
          model: config.ai.modelName,
        },
      };
    }

    const extracted = deterministicMockExtract(message, catalog);

    if (simulateMode === 'hallucinate') {
      extracted.items.push({
        sku: 'BHS-GLD-999',
        name: 'Quantum Titanium Gold Laser Tap (Unlisted)',
        quantity: 2,
        unit: 'pcs',
        confidence: 0.91,
        rawMention: 'hallucinated item',
      });
    }

    const usage = estimateTokens(message, extracted);

    return {
      ...extracted,
      usage: {
        ...usage,
        model: config.ai.modelName,
      },
    };
  }

  return {
    extractOrder,
  };
}
