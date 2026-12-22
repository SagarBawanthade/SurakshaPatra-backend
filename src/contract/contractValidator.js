import {
  WORK_TYPES,
  ACTIVE_WORK_TYPES,
  CATEGORY_CONFIGS,
  WORK_TYPE_ALIASES,
  FINAL_SUBMISSION_VALUES,
  FIELD_ALIASES,
} from '../config/flowMapping.js';
import { ValidationError } from '../utils/errors.js';
import { getCategoryValidator } from './categories/categoryRegistry.js';
import { cleanString, pickField } from './categories/sharedHelpers.js';

function normalizeLookup(allowedValues) {
  const map = new Map();
  for (const value of allowedValues) {
    map.set(value.trim().toLowerCase(), value);
  }
  return map;
}

const WORK_TYPE_MAP = normalizeLookup(WORK_TYPES);
for (const [alias, canonical] of Object.entries(WORK_TYPE_ALIASES)) {
  WORK_TYPE_MAP.set(alias.trim().toLowerCase(), canonical);
}

export function parseResponseJson(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new ValidationError('Flow response_json must be a JSON object');
      }
      return parsed;
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      throw new ValidationError('Invalid JSON in interactive.nfm_reply.response_json');
    }
  }
  throw new ValidationError('Missing interactive.nfm_reply.response_json payload');
}

function validateSubmissionStage(payload) {
  const rawIsFinal = pickField([payload], FIELD_ALIASES.isFinal);
  const rawStage = pickField([payload], FIELD_ALIASES.submissionStage);

  if (rawIsFinal !== undefined) {
    if (rawIsFinal === false || cleanString(rawIsFinal).toLowerCase() === 'false') {
      throw new ValidationError('Draft submissions are not eligible for final PDF generation');
    }
    if (rawIsFinal === true || cleanString(rawIsFinal).toLowerCase() === 'true') {
      return 'FINAL';
    }
  }

  if (rawStage !== undefined) {
    const normalized = cleanString(rawStage).toLowerCase();
    if (normalized === 'draft' || normalized === 'revise' || normalized === 'pending') {
      throw new ValidationError('Draft submissions are not eligible for final PDF generation');
    }
    if (!FINAL_SUBMISSION_VALUES.includes(normalized)) {
      throw new ValidationError(`Unsupported submission stage: ${rawStage}`);
    }
  }

  return 'FINAL';
}

function validatePartyDetails(sources, prefix, required = true) {
  const nameKey = prefix === 'owner' ? FIELD_ALIASES.ownerName : FIELD_ALIASES.contractorName;
  const ageKey = prefix === 'owner' ? FIELD_ALIASES.ownerAge : FIELD_ALIASES.contractorAge;
  const phoneKey = prefix === 'owner' ? FIELD_ALIASES.ownerPhone : FIELD_ALIASES.contractorPhone;
  const addressKey = prefix === 'owner' ? FIELD_ALIASES.ownerAddress : FIELD_ALIASES.contractorAddress;

  const nestedSource = sources[0];
  const name = cleanString(pickField(sources, nameKey) ?? nestedSource?.name);
  const rawAge = cleanString(pickField(sources, ageKey) ?? nestedSource?.age);
  const phone = cleanString(pickField(sources, phoneKey) ?? nestedSource?.phone);
  const address = cleanString(pickField(sources, addressKey) ?? nestedSource?.address);

  const errors = [];
  if (required) {
    if (!name) errors.push(`${prefix} name is required`);
    if (!phone) errors.push(`${prefix} phone is required`);
    if (!address) errors.push(`${prefix} address is required`);
  }

  let normalizedAge = null;
  if (rawAge) {
    const parsedAge = Number(rawAge);
    if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 120) {
      errors.push(`${prefix} age must be a whole number between 18 and 120`);
    } else {
      normalizedAge = String(parsedAge);
    }
  }

  const details = { name, phone, address };
  if (normalizedAge) {
    details.age = normalizedAge;
  }

  if (prefix === 'owner') {
    const email = cleanString(pickField(sources, FIELD_ALIASES.ownerEmail) ?? nestedSource?.email);
    const gst = cleanString(pickField(sources, FIELD_ALIASES.ownerGst) ?? nestedSource?.gst);
    if (email) details.email = email;
    if (gst) details.gst = gst;
  } else {
    const company = cleanString(
      pickField(sources, FIELD_ALIASES.contractorCompany) ?? nestedSource?.company,
    );
    const gst = cleanString(pickField(sources, FIELD_ALIASES.contractorGst) ?? nestedSource?.gst);
    const license = cleanString(
      pickField(sources, FIELD_ALIASES.contractorLicense) ?? nestedSource?.license,
    );
    if (company) details.company = company;
    if (gst) details.gst = gst;
    if (license) details.license = license;
  }

  return { details, errors };
}

/**
 * Validate and normalize a completed WhatsApp Flow submission.
 * Enforces category enablement from CATEGORY_CONFIGS and delegates
 * category-specific pricing and scope validation to the category handler.
 */
export function validateFlowSubmission(rawResponse) {
  const payload = parseResponseJson(rawResponse);
  const submissionStage = validateSubmissionStage(payload);

  const errors = [];

  const rawWorkType = cleanString(pickField([payload], FIELD_ALIASES.workType));
  const workType = WORK_TYPE_MAP.get(rawWorkType.toLowerCase());
  const categoryConfig = workType ? CATEGORY_CONFIGS[workType] : null;

  if (!workType) {
    errors.push(
      `work_type must be one of: ${WORK_TYPES.join(', ')}${rawWorkType ? ` (received "${rawWorkType}")` : ''}`,
    );
  } else if (!categoryConfig?.enabled) {
    errors.push(
      `work_type "${workType}" is not enabled; currently supported categories: ${ACTIVE_WORK_TYPES.join(', ')}`,
    );
  }

  const isTurnkey = workType === 'Turnkey';
  let contractType = null;
  let measurementType = null;

  if (categoryConfig?.enabled) {
    if (categoryConfig.requiresContractType) {
      const allowedContractMap = normalizeLookup(categoryConfig.contractTypes);
      const rawContractType = cleanString(pickField([payload], FIELD_ALIASES.contractType));
      contractType = allowedContractMap.get(rawContractType.toLowerCase()) || null;
      if (!contractType) {
        errors.push(
          `contract_type is required for ${workType} and must be one of: ${categoryConfig.contractTypes.join(', ')}`,
        );
      }
    }

    if (categoryConfig.requiresMeasurementType) {
      const allowedMeasurementMap = normalizeLookup(categoryConfig.measurementTypes);
      const rawMeasurementType = cleanString(pickField([payload], FIELD_ALIASES.measurementType));
      measurementType = allowedMeasurementMap.get(rawMeasurementType.toLowerCase()) || null;
      if (!measurementType) {
        errors.push(
          `measurement_type is required for ${workType} and must be one of: ${categoryConfig.measurementTypes.join(', ')}`,
        );
      }
    }
  }

  let categoryResult = {
    errors: [],
    rate: null,
    rateUnit: null,
    floorsCount: null,
    subcategoryDetails: null,
    categoryDetails: null,
  };

  if (categoryConfig?.enabled) {
    const validateCategory = getCategoryValidator(workType);
    categoryResult = validateCategory({
      payload,
      workType,
      contractType,
      measurementType,
      categoryConfig,
    });
    errors.push(...categoryResult.errors);
  }

  const ownerSources = [payload.owner_details || payload.owner, payload];
  const contractorSources = [payload.contractor_details || payload.contractor, payload];

  const ownerResult = validatePartyDetails(ownerSources, 'owner', true);
  const contractorResult = validatePartyDetails(contractorSources, 'contractor', true);
  errors.push(...ownerResult.errors, ...contractorResult.errors);

  if (errors.length > 0) {
    throw new ValidationError(`Invalid contract submission: ${errors.join('; ')}`, { errors });
  }

  const projectDetails = {
    projectTitle: cleanString(pickField([payload], FIELD_ALIASES.projectTitle)) || null,
    siteAddress: cleanString(pickField([payload], FIELD_ALIASES.siteAddress)) || null,
    siteVillageCity: cleanString(pickField([payload], FIELD_ALIASES.siteVillageCity)) || null,
    siteTaluka: cleanString(pickField([payload], FIELD_ALIASES.siteTaluka)) || null,
    siteDistrict: cleanString(pickField([payload], FIELD_ALIASES.siteDistrict)) || null,
    surveyNumber: cleanString(pickField([payload], FIELD_ALIASES.surveyNumber)) || null,
    plotNumber: cleanString(pickField([payload], FIELD_ALIASES.plotNumber)) || null,
    plotArea: cleanString(pickField([payload], FIELD_ALIASES.plotArea)) || null,
    floorsCount: categoryResult.floorsCount || null,
    scopeNotes: cleanString(pickField([payload], FIELD_ALIASES.scopeNotes)) || null,
    ...(categoryResult.subcategoryDetails
      ? { subcategoryDetails: categoryResult.subcategoryDetails }
      : {}),
    ...(categoryResult.categoryDetails &&
    categoryResult.categoryDetails !== categoryResult.subcategoryDetails
      ? { categoryDetails: categoryResult.categoryDetails }
      : {}),
  };
  const hasProjectDetails = Object.values(projectDetails).some(Boolean);

  return {
    submissionStage,
    flowToken: cleanString(pickField([payload], FIELD_ALIASES.flowToken)) || null,
    workType,
    isTurnkey,
    contractType,
    measurementType,
    rate: categoryResult.rate,
    rateUnit: categoryResult.rateUnit,
    ownerDetails: ownerResult.details,
    contractorDetails: contractorResult.details,
    projectDetails: hasProjectDetails ? projectDetails : null,
    subcategoryDetails: categoryResult.subcategoryDetails,
    categoryDetails: categoryResult.categoryDetails,
    rawPayload: payload,
  };
}
