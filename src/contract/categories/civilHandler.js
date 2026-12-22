import {
  CIVIL_SUBCATEGORIES,
  FIELD_ALIASES,
  FLOOR_RATE_DEFINITIONS,
} from '../../config/flowMapping.js';
import { cleanString, pickField, validatePositiveRate } from './sharedHelpers.js';

function formatNumericTotal(total) {
  const rounded = Math.round((total + Number.EPSILON) * 100) / 100;
  return String(rounded);
}

function parseSubcategories(rawValue) {
  if (!rawValue) return [];
  const allowedMap = new Map(CIVIL_SUBCATEGORIES.map((item) => [item.toLowerCase(), item]));
  const rawList = Array.isArray(rawValue)
    ? rawValue
    : String(rawValue)
        .split(',')
        .map((item) => item.trim());

  const normalized = [];
  for (const item of rawList) {
    const canonical = allowedMap.get(cleanString(item).toLowerCase());
    if (canonical && !normalized.includes(canonical)) {
      normalized.push(canonical);
    }
  }
  return normalized;
}

function resolveMaxFloorLevel(floorOption) {
  const normalized = cleanString(floorOption).toUpperCase();
  if (!normalized || normalized === 'GF') return 0;
  const match = normalized.match(/^G\+(\d+)$/);
  if (match) return Number.parseInt(match[1], 10);
  return 6;
}

/**
 * Validates and normalizes Civil-specific Flow fields:
 * subcategories (Substructure, Superstructure, Compound Wall),
 * floor selections (GF..G+6), and Lumpsum vs Per Unit pricing.
 */
export function validateCivilCategory({ payload, measurementType, categoryConfig }) {
  const errors = [];
  const isLumpsum = measurementType === 'Lumpsum';

  const selectedSubcategories = parseSubcategories(
    pickField([payload], FIELD_ALIASES.civilSubcategories),
  );
  const hasExplicitSubcategories = selectedSubcategories.length > 0;
  const hasSubstructure = !hasExplicitSubcategories || selectedSubcategories.includes('Substructure');
  const hasSuperstructure =
    !hasExplicitSubcategories || selectedSubcategories.includes('Superstructure');
  const hasCompoundWall =
    !hasExplicitSubcategories || selectedSubcategories.includes('Compound Wall');

  const customFloorsCount = cleanString(pickField([payload], FIELD_ALIASES.floorsCount)) || null;
  const rawFloorSelection =
    customFloorsCount ||
    cleanString(pickField([payload], FIELD_ALIASES.superstructureFloors)) ||
    null;
  const superstructureFloors = hasSuperstructure ? rawFloorSelection : null;
  const maxFloorLevel = superstructureFloors ? resolveMaxFloorLevel(superstructureFloors) : 6;

  const sectionInputs = [
    ['Substructure', hasSubstructure ? cleanString(pickField([payload], FIELD_ALIASES.substructureRate)) : ''],
    ['Superstructure', hasSuperstructure ? cleanString(pickField([payload], FIELD_ALIASES.superstructureRate)) : ''],
    ['Compound Wall', hasCompoundWall ? cleanString(pickField([payload], FIELD_ALIASES.compoundWallRate)) : ''],
  ];

  const validatedSubRates = {};
  const validatedSubNumeric = {};
  for (const [label, rawVal] of sectionInputs) {
    if (!rawVal) continue;
    const check = validatePositiveRate(rawVal);
    if (!check.valid) {
      errors.push(`${label} ${check.message}`);
    } else {
      validatedSubRates[label] = check.value;
      validatedSubNumeric[label] = check.numericValue;
    }
  }

  const floorRates = [];
  if (hasSuperstructure) {
    for (const floorDef of FLOOR_RATE_DEFINITIONS) {
      if (superstructureFloors && floorDef.level > maxFloorLevel) continue;
      const rawFloorRate = cleanString(pickField([payload], FIELD_ALIASES[floorDef.key]));
      if (!rawFloorRate) continue;
      const check = validatePositiveRate(rawFloorRate);
      if (!check.valid) {
        errors.push(`${floorDef.label} ${check.message}`);
      } else {
        floorRates.push({
          key: floorDef.key,
          label: floorDef.label,
          shortLabel: floorDef.shortLabel,
          level: floorDef.level,
          rate: check.value,
          numericValue: check.numericValue,
        });
      }
    }
  }

  let superstructureTotalNumeric = null;
  let superstructureTotalStr = null;
  let superstructureSummaryRate = validatedSubRates.Superstructure || null;

  if (floorRates.length > 0) {
    superstructureTotalNumeric = floorRates.reduce((acc, item) => acc + item.numericValue, 0);
    superstructureTotalStr = formatNumericTotal(superstructureTotalNumeric);
    if (isLumpsum) {
      superstructureSummaryRate = superstructureTotalStr;
    } else {
      superstructureSummaryRate =
        floorRates.length === 1
          ? floorRates[0].rate
          : floorRates.map((item) => `${item.shortLabel}: ${item.rate}`).join(', ');
    }
  }

  const rawRate = pickField([payload], FIELD_ALIASES.rate);
  let resolvedRate = null;

  if (rawRate !== undefined && cleanString(rawRate) !== '') {
    const rateCheck = validatePositiveRate(rawRate);
    if (!rateCheck.valid) {
      errors.push(rateCheck.message);
    } else {
      resolvedRate = rateCheck.value;
    }
  } else if (isLumpsum) {
    const sectionParts = [];
    if (validatedSubNumeric.Substructure !== undefined) {
      sectionParts.push(validatedSubNumeric.Substructure);
    }
    if (superstructureTotalNumeric !== null) {
      sectionParts.push(superstructureTotalNumeric);
    } else if (validatedSubNumeric.Superstructure !== undefined) {
      sectionParts.push(validatedSubNumeric.Superstructure);
    }
    if (validatedSubNumeric['Compound Wall'] !== undefined) {
      sectionParts.push(validatedSubNumeric['Compound Wall']);
    }

    if (sectionParts.length > 0) {
      resolvedRate = formatNumericTotal(sectionParts.reduce((acc, val) => acc + val, 0));
    } else {
      errors.push('at least one lump sum amount is required');
    }
  } else {
    const rateEntries = [];
    if (validatedSubRates.Substructure) {
      rateEntries.push(['Substructure', validatedSubRates.Substructure]);
    }
    if (superstructureSummaryRate) {
      rateEntries.push(['Superstructure', superstructureSummaryRate]);
    }
    if (validatedSubRates['Compound Wall']) {
      rateEntries.push(['Compound Wall', validatedSubRates['Compound Wall']]);
    }

    if (rateEntries.length > 0) {
      resolvedRate =
        rateEntries.length === 1
          ? rateEntries[0][1]
          : rateEntries.map(([name, value]) => `${name}: ${value}`).join(' | ');
    } else {
      errors.push('rate is required');
    }
  }

  let rateUnit = cleanString(pickField([payload], FIELD_ALIASES.rateUnit)) || null;
  if (isLumpsum) {
    rateUnit = rateUnit || 'Lumpsum';
  } else if (measurementType === 'Per Unit' && rateUnit && rateUnit.toLowerCase() === 'lumpsum') {
    errors.push('rate_unit cannot be Lumpsum when measurement_type is Per Unit');
  }

  const allowedUnits = categoryConfig?.allowedRateUnits?.[measurementType];
  if (rateUnit && Array.isArray(allowedUnits) && allowedUnits.length > 0) {
    const matchedUnit = allowedUnits.find((u) => u.toLowerCase() === rateUnit.toLowerCase());
    if (matchedUnit) {
      rateUnit = matchedUnit;
    } else if (measurementType === 'Per Unit') {
      errors.push(`rate_unit must be one of: ${allowedUnits.join(', ')}`);
    }
  }

  const hasSubcategoryInfo =
    hasExplicitSubcategories ||
    Boolean(superstructureFloors) ||
    Object.keys(validatedSubRates).length > 0 ||
    floorRates.length > 0;

  const publicFloorRates = floorRates.map(({ key, label, shortLabel, level, rate }) => ({
    key,
    label,
    shortLabel,
    level,
    rate,
  }));

  const subcategoryDetails = hasSubcategoryInfo
    ? {
        selected: selectedSubcategories,
        selectedText: hasExplicitSubcategories
          ? selectedSubcategories
              .map((item) =>
                item === 'Superstructure' && superstructureFloors
                  ? `Superstructure (${superstructureFloors})`
                  : item,
              )
              .join(', ')
          : 'Substructure, Superstructure, Compound Wall',
        hasSubstructure,
        hasSuperstructure,
        hasCompoundWall,
        superstructureFloors: hasSuperstructure ? superstructureFloors || 'GF' : null,
        substructureRate: validatedSubRates.Substructure || null,
        superstructureRate: superstructureSummaryRate,
        superstructureTotal: superstructureTotalStr,
        floorRates: publicFloorRates,
        hasFloorRates: publicFloorRates.length > 0,
        compoundWallRate: validatedSubRates['Compound Wall'] || null,
      }
    : null;

  return {
    errors,
    rate: resolvedRate,
    rateUnit,
    floorsCount: hasSuperstructure ? customFloorsCount || superstructureFloors || null : null,
    subcategoryDetails,
    categoryDetails: subcategoryDetails,
  };
}
