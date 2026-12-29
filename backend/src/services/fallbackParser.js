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

function findQuantityBeforeKeyword(text, keywordIndex) {
  const prefix = text.slice(Math.max(0, keywordIndex - 28), keywordIndex).trim();

  if (/\b(some|few|several|couple)\b/i.test(prefix)) {
    return { quantity: null, ambiguousQty: true, rawQty: prefix.match(/\b(some|few|several|couple)\b/i)[0] };
  }

  const numMatch = prefix.match(/(\d+)\s*(?:metres?|meters?|m|pcs?|pieces?|rolls?|packs?|units?)?(?:\s+of)?$/i);
  if (numMatch) {
    return { quantity: Number(numMatch[1]), ambiguousQty: false, rawQty: numMatch[1] };
  }

  const wordMatch = prefix.match(/\b(a|an|one|two|three|four|five|six|seven|eight|nine|ten|dozen)\b\s*(?:good|new|extra|more|heavy)?\s*(?:metres?|meters?|m|pcs?|pieces?|rolls?|packs?|units?)?(?:\s+of)?$/i);
  if (wordMatch) {
    const word = wordMatch[1].toLowerCase();
    return { quantity: NUMBER_WORDS[word], ambiguousQty: false, rawQty: word };
  }

  return { quantity: null, ambiguousQty: true, rawQty: null };
}

function detectUrgency(message) {
  if (/\b(immediately|urgent|urgently|asap|emergency|today|right now)\b/i.test(message)) {
    return 'HIGH';
  }
  return 'NORMAL';
}

export function runFallbackParser(message, catalog) {
  const lower = message.toLowerCase();
  const items = [];
  const ambiguities = [];
  const matchedSkus = new Set();

  // Sort catalog items by longest alias first to avoid partial matches (e.g. "pipe wrench" before "pipe")
  const aliasEntries = [];
  for (const product of catalog) {
    for (const alias of product.aliases) {
      aliasEntries.push({ alias: alias.toLowerCase(), product });
    }
  }
  aliasEntries.sort((a, b) => b.alias.length - a.alias.length);

  const matchedRanges = [];

  for (const { alias, product } of aliasEntries) {
    if (matchedSkus.has(product.sku)) continue;
    const regex = new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const match = regex.exec(lower);
    if (!match) continue;

    const start = match.index;
    const end = start + match[0].length;
    const overlaps = matchedRanges.some(([s, e]) => start < e && end > s);
    if (overlaps) continue;

    matchedRanges.push([start, end]);
    matchedSkus.add(product.sku);

    const qtyInfo = findQuantityBeforeKeyword(lower, start);
    if (qtyInfo.ambiguousQty) {
      ambiguities.push(
        `Quantity for "${product.name}" is unspecified (fallback keyword parser). Please confirm quantity in ${product.unit}.`
      );
    }

    items.push({
      sku: product.sku,
      name: product.name,
      quantity: qtyInfo.quantity,
      unit: product.unit,
      confidence: qtyInfo.ambiguousQty ? 0.45 : 0.72,
      rawMention: `${qtyInfo.rawQty ? `${qtyInfo.rawQty} ` : ''}${match[0]}`.trim(),
    });
  }

  if (items.length === 0) {
    ambiguities.push(
      'Fallback parser could not map any known catalog items from the message. Human review required.'
    );
  }

  const avgConfidence =
    items.length > 0
      ? Number((items.reduce((sum, i) => sum + i.confidence, 0) / items.length).toFixed(2))
      : 0.15;

  return {
    items,
    urgency: detectUrgency(message),
    confidence: avgConfidence,
    ambiguities,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      model: 'rule-based-fallback-v1',
    },
  };
}
