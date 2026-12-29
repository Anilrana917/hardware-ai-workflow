import React from 'react';

const LABELS = {
  READY_FOR_APPROVAL: 'Ready for Approval',
  NEEDS_CLARIFICATION: 'Needs Clarification',
  INSUFFICIENT_STOCK: 'Insufficient Stock',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  PENDING: 'Pending Review',
  IN_STOCK: 'In Stock',
  NEEDS_QUANTITY: 'Qty Missing',
  HIGH: 'Urgent',
  NORMAL: 'Normal',
  MOCK_LLM: 'Mock LLM',
  RULE_BASED_FALLBACK: 'Rule Fallback',
};

export default function StatusBadge({ value, prefix }) {
  const key = String(value || '').toUpperCase();
  const label = LABELS[key] || value;
  const className = `badge badge-${key.toLowerCase().replace(/_/g, '-')}`;

  return (
    <span className={className}>
      {prefix ? `${prefix}: ` : ''}
      {label}
    </span>
  );
}
