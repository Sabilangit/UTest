import type { ProfileFieldDef, ScreeningRule, SegmentQuota } from '@utest/shared';

export function validateScreening(fields: ProfileFieldDef[], rules: ScreeningRule[]): boolean {
  return rules.every(rule => {
    const field = fields.find(item => item.id === rule.fieldId);
    return field?.required && field.fieldType === 'select' &&
      rule.acceptedValues.every(value => field.options?.includes(value));
  });
}

export function screenParticipant(
  fields: ProfileFieldDef[],
  rules: ScreeningRule[],
  profile: Record<string, string>,
): 'eligible' | 'invalid' | 'ineligible' {
  const valid = rules.every(rule => fields.find(field => field.id === rule.fieldId)
    ?.options?.includes(profile[rule.fieldId]));
  if (!valid) return 'invalid';
  return rules.every(rule => rule.acceptedValues.includes(profile[rule.fieldId])) ? 'eligible' : 'ineligible';
}

export function quotaTotal(quota: SegmentQuota): number {
  return Object.values(quota.limits).reduce((total, limit) => total + limit, 0);
}

export function validateSegmentQuota(
  fields: ProfileFieldDef[],
  rules: ScreeningRule[],
  quota: SegmentQuota | null,
  maximum: number | null,
): boolean {
  if (!quota) return true;
  const field = fields.find(item => item.id === quota.fieldId);
  if (field?.fieldType !== 'select' || !field.required) return false;
  const options = rules.find(rule => rule.fieldId === field.id)?.acceptedValues ?? field.options ?? [];
  const unique = new Set(options);
  return unique.size === Object.keys(quota.limits).length &&
    [...unique].every(option => Object.hasOwn(quota.limits, option)) &&
    (maximum === null || quotaTotal(quota) === maximum);
}

export function summarizeSegmentCapacity(
  quota: SegmentQuota,
  rows: { quotaSegment: string | null; status: string }[],
) {
  return Object.entries(quota.limits).sort(([a], [b]) => a.localeCompare(b)).map(([segment, limit]) => {
    const group = rows.filter(row => row.quotaSegment === segment);
    const completed = group.filter(row => row.status === 'completed').length;
    const active = group.filter(row => row.status === 'in_progress').length;
    return { segment, limit, completed, active, remaining: Math.max(0, limit - completed - active) };
  });
}
