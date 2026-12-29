import { z } from 'zod';

const ExtractedItemSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  quantity: z.number().int().positive().nullable(),
  unit: z.string().min(1),
  confidence: z.number().min(0).max(1),
  rawMention: z.string().optional(),
});

export const ExtractionOutputSchema = z.object({
  items: z.array(ExtractedItemSchema),
  urgency: z.enum(['NORMAL', 'HIGH']).default('NORMAL'),
  confidence: z.number().min(0).max(1),
  ambiguities: z.array(z.string()).default([]),
});

export function validateExtractionAndCatalog(rawOutput, catalog) {
  const schemaResult = ExtractionOutputSchema.safeParse(rawOutput);

  if (!schemaResult.success) {
    return {
      schemaValid: false,
      schemaErrors: schemaResult.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
      validItems: [],
      rejectedItems: [],
      hallucinationDetected: false,
      urgency: 'NORMAL',
      confidence: 0,
      ambiguities: ['AI output failed strict JSON schema validation.'],
    };
  }

  const parsed = schemaResult.data;
  const catalogBySku = new Map(catalog.map((item) => [item.sku, item]));

  const validItems = [];
  const rejectedItems = [];
  const extraAmbiguities = [];

  for (const item of parsed.items) {
    const catalogProduct = catalogBySku.get(item.sku);
    if (!catalogProduct) {
      rejectedItems.push({
        ...item,
        reason: 'SKU_NOT_IN_CATALOG',
        detail: `Hallucinated or unknown SKU "${item.sku}" rejected by catalog validator.`,
      });
      extraAmbiguities.push(
        `Rejected unlisted item "${item.name}" (SKU: ${item.sku}) — not found in Baddi Hardware & Supplies catalog.`
      );
      continue;
    }

    validItems.push({
      sku: catalogProduct.sku,
      name: catalogProduct.name,
      category: catalogProduct.category,
      unit: catalogProduct.unit,
      unitPrice: catalogProduct.unitPrice,
      quantity: item.quantity,
      confidence: item.confidence,
      rawMention: item.rawMention || item.name,
    });
  }

  return {
    schemaValid: true,
    schemaErrors: [],
    validItems,
    rejectedItems,
    hallucinationDetected: rejectedItems.length > 0,
    urgency: parsed.urgency,
    confidence: parsed.confidence,
    ambiguities: [...parsed.ambiguities, ...extraAmbiguities],
  };
}
