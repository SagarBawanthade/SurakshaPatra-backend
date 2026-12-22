import { FIELD_ALIASES, TRADE_SCOPE_DEFINITIONS } from '../../config/flowMapping.js';
import { cleanString, pickField, validatePositiveRate } from './sharedHelpers.js';

function parseArrayField(rawValue) {
  if (Array.isArray(rawValue)) {
    return rawValue.map((item) => cleanString(item)).filter(Boolean);
  }
  const str = cleanString(rawValue);
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => cleanString(item)).filter(Boolean);
      }
    } catch {
      // Fallback to comma-separated parsing
    }
  }
  return str
    .split(',')
    .map((item) => cleanString(item))
    .filter(Boolean);
}

/**
 * Shared validator for Lump-Sum-only trade categories
 * (`Electrification`, `Plumbing`, `Painting`).
 */
export function validateTradeLumpsumCategory({
  payload,
  workType,
  measurementType,
  categoryConfig,
}) {
  const errors = [];

  if (measurementType !== 'Lumpsum') {
    errors.push(`${workType} currently supports only Lumpsum measurement_type`);
  }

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
    errors.push(`lump sum amount is required for ${workType}`);
  }

  const rawRateUnit = cleanString(pickField([payload], FIELD_ALIASES.rateUnit));
  const allowedUnits = categoryConfig?.allowedRateUnits?.Lumpsum || ['Lumpsum'];
  let rateUnit = 'Lumpsum';
  if (rawRateUnit) {
    const matchedUnit = allowedUnits.find(
      (unit) => unit.toLowerCase() === rawRateUnit.toLowerCase(),
    );
    if (!matchedUnit) {
      errors.push(
        `rate_unit for ${workType} (${measurementType}) must be one of: ${allowedUnits.join(', ')}`,
      );
    } else {
      rateUnit = matchedUnit;
    }
  }

  const scopeDefinitions = TRADE_SCOPE_DEFINITIONS[workType] || [];
  const rawScopes = pickField([payload], FIELD_ALIASES.tradeSubcategories);
  const slotScopes = ['trade_s1', 'trade_s2', 'trade_s3', 'trade_s4', 'trade_s5', 'trade_s6', 'trade_s7']
    .map((key) => cleanString(payload?.[key]))
    .filter(Boolean);
  const requestedScopes = [...parseArrayField(rawScopes), ...slotScopes];

  const scopeByKey = new Map();
  for (const def of scopeDefinitions) {
    scopeByKey.set(def.id.toLowerCase(), def);
    scopeByKey.set(def.shortLabel.toLowerCase(), def);
    for (const alias of def.aliases || []) {
      scopeByKey.set(alias.toLowerCase(), def);
    }
  }

  const selectedIds = [];
  for (const rawItem of requestedScopes) {
    const matched = scopeByKey.get(rawItem.toLowerCase());
    if (!matched) {
      errors.push(`Unsupported ${workType} scope item: "${rawItem}"`);
    } else if (!selectedIds.includes(matched.id)) {
      selectedIds.push(matched.id);
    }
  }

  const hasExplicitSelection = selectedIds.length > 0;
  const flags = {};
  const sections = scopeDefinitions.map((def, idx) => {
    const included = hasExplicitSelection ? selectedIds.includes(def.id) : true;
    const flagKey = def.id
      .toLowerCase()
      .replace(/[^a-z0-9]+(.)/g, (_, chr) => chr.toUpperCase())
      .replace(/[^a-zA-Z0-9]/g, '');
    flags[flagKey] = included;
    return {
      serial: idx + 1,
      id: def.id,
      label: def.label,
      shortLabel: def.shortLabel,
      included,
    };
  });

  const selectedSet = new Set(sections.filter((sec) => sec.included).map((sec) => sec.id));
  const selectedLabels = sections.filter((sec) => sec.included).map((sec) => sec.shortLabel);
  const selectedText = hasExplicitSelection
    ? selectedLabels.join(', ')
    : `${selectedLabels.join(', ')} (मानक पूर्ण काम)`;

  const floorsCount =
    cleanString(pickField([payload], FIELD_ALIASES.superstructureFloors)) ||
    cleanString(pickField([payload], FIELD_ALIASES.floorsCount)) ||
    null;

  return {
    errors,
    rate: resolvedRate,
    rateUnit,
    floorsCount,
    subcategoryDetails: null,
    categoryDetails: {
      workType,
      selected: Array.from(selectedSet),
      selectedText,
      hasExplicitSelection,
      flags,
      sections,
    },
  };
}
