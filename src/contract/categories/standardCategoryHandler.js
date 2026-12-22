import { FIELD_ALIASES } from '../../config/flowMapping.js';
import { cleanString, pickField, validatePositiveRate } from './sharedHelpers.js';

/**
 * Default validator for standard single-rate categories (e.g. Turnkey, Electrical,
 * Plumbing, Painting) that collect a direct `rate` and optional `rate_unit`.
 */
export function validateStandardCategory({ payload, measurementType }) {
  const errors = [];
  const rawRate = pickField([payload], FIELD_ALIASES.rate);
  let resolvedRate = null;

  if (rawRate !== undefined && cleanString(rawRate) !== '') {
    const check = validatePositiveRate(rawRate);
    if (!check.valid) {
      errors.push(check.message);
    } else {
      resolvedRate = check.value;
    }
  } else {
    errors.push(measurementType === 'Lumpsum' ? 'lump sum rate is required' : 'rate is required');
  }

  let rateUnit = cleanString(pickField([payload], FIELD_ALIASES.rateUnit)) || null;
  if (measurementType === 'Lumpsum') {
    rateUnit = rateUnit || 'Lumpsum';
  }

  const floorsCount = cleanString(pickField([payload], FIELD_ALIASES.floorsCount)) || null;

  return {
    errors,
    rate: resolvedRate,
    rateUnit,
    floorsCount,
    subcategoryDetails: null,
    categoryDetails: null,
  };
}
