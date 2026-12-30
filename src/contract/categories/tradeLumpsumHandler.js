import { FIELD_ALIASES, RATE_UNITS, TRADE_SCOPE_DEFINITIONS } from '../../config/flowMapping.js';
import { cleanString, pickField, validatePositiveRate } from './sharedHelpers.js';

const TRADE_SLOT_KEYS = Object.freeze(
  Array.from({ length: 16 }, (_, index) => `trade_s${index + 1}`),
);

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

function resolveTradeRateAndUnit({ payload, workType, measurementType, categoryConfig, errors }) {
  const rawRate = pickField([payload], FIELD_ALIASES.rate);
  let resolvedRate = null;

  if (rawRate !== undefined && cleanString(rawRate) !== '') {
    const check = validatePositiveRate(rawRate);
    if (!check.valid) {
      errors.push(check.message);
    } else if (measurementType === 'Percentage') {
      if (check.numericValue > 100) {
        errors.push(`labour percentage for ${workType} must be between 0 and 100`);
      } else {
        const cleanedPct = cleanString(rawRate).replace(/%+/g, '').trim();
        resolvedRate = cleanedPct || String(check.numericValue);
      }
    } else {
      resolvedRate = check.value;
    }
  } else if (measurementType === 'Per Unit') {
    errors.push(`per unit rate is required for ${workType}`);
  } else if (measurementType === 'Percentage') {
    errors.push(`labour percentage is required for ${workType}`);
  } else {
    errors.push(`lump sum amount is required for ${workType}`);
  }

  const rawRateUnit = cleanString(pickField([payload], FIELD_ALIASES.rateUnit));
  const defaultUnit =
    measurementType === 'Percentage' ? '%' : measurementType === 'Per Unit' ? null : 'Lumpsum';
  const fallbackAllowed =
    measurementType === 'Percentage'
      ? ['%', 'Percentage']
      : measurementType === 'Per Unit'
        ? RATE_UNITS
        : ['Lumpsum'];
  const allowedUnits = categoryConfig?.allowedRateUnits?.[measurementType] || fallbackAllowed;

  let rateUnit = defaultUnit;
  if (rawRateUnit) {
    if (measurementType === 'Per Unit' && rawRateUnit.toLowerCase() === 'lumpsum') {
      errors.push(`rate_unit cannot be Lumpsum when measurement_type is Per Unit`);
    } else {
      const matchedUnit = allowedUnits.find(
        (unit) => unit.toLowerCase() === rawRateUnit.toLowerCase(),
      );
      if (!matchedUnit) {
        errors.push(
          `rate_unit for ${workType} (${measurementType}) must be one of: ${allowedUnits.join(', ')}`,
        );
      } else {
        rateUnit = measurementType === 'Percentage' ? '%' : matchedUnit;
      }
    }
  } else if (measurementType === 'Per Unit') {
    errors.push(`rate_unit is required for ${workType} (${measurementType}): ${allowedUnits.join(', ')}`);
  }

  return { resolvedRate, rateUnit };
}

/**
 * Shared validator for specialist trade categories supporting
 * Lumpsum (`Electrification`, `Plumbing`, `Painting`),
 * Per Unit (`Tiling`, `POP`, `Waterproofing`), and Percentage (`Furniture`).
 */
export function validateTradeCategory({
  payload,
  workType,
  measurementType,
  categoryConfig,
}) {
  const errors = [];
  const supportedMeasurements = categoryConfig?.measurementTypes || ['Lumpsum'];

  if (!supportedMeasurements.includes(measurementType)) {
    errors.push(
      `${workType} currently supports only ${supportedMeasurements.join(', ')} measurement_type`,
    );
  }

  const { resolvedRate, rateUnit } = resolveTradeRateAndUnit({
    payload,
    workType,
    measurementType,
    categoryConfig,
    errors,
  });

  const scopeDefinitions = TRADE_SCOPE_DEFINITIONS[workType] || [];
  const rawScopes = pickField([payload], FIELD_ALIASES.tradeSubcategories);
  const slotScopes = TRADE_SLOT_KEYS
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
      ...(def.group ? { group: def.group } : {}),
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

export const validateTradeLumpsumCategory = validateTradeCategory;
