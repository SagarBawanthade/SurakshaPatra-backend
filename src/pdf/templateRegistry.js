import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const USED_TEMPLATES_DIR = path.resolve(__dirname, '../../used-templates');
export const PARTIALS_DIR = path.resolve(USED_TEMPLATES_DIR, 'partials');

/**
 * Category-to-template registry.
 * Active Flow templates are loaded exclusively from `used-templates/`.
 */
export const TEMPLATE_REGISTRY = Object.freeze([
  {
    workType: 'Civil',
    contractType: null,
    measurementType: 'Lumpsum',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'civil_lumpsum_mr.html'),
  },
  {
    workType: 'Civil',
    contractType: null,
    measurementType: 'Per Unit',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'civil_unit_mr.html'),
  },
  {
    workType: 'Electrification',
    contractType: null,
    measurementType: 'Lumpsum',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'electrical_lumpsum_mr.html'),
  },
  {
    workType: 'Plumbing',
    contractType: null,
    measurementType: 'Lumpsum',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'plumbing_lumpsum_mr.html'),
  },
  {
    workType: 'Painting',
    contractType: null,
    measurementType: 'Lumpsum',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'painting_lumpsum_mr.html'),
  },
  {
    workType: 'Tiling',
    contractType: null,
    measurementType: 'Per Unit',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'tiling_unit_mr.html'),
  },
  {
    workType: 'POP',
    contractType: null,
    measurementType: 'Per Unit',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'pop_unit_mr.html'),
  },
  {
    workType: 'Furniture',
    contractType: null,
    measurementType: 'Percentage',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'furniture_percentage_mr.html'),
  },
  {
    workType: 'Waterproofing',
    contractType: null,
    measurementType: 'Per Unit',
    templatePath: path.resolve(USED_TEMPLATES_DIR, 'waterproofing_unit_mr.html'),
  },
]);

function normalize(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function matchesField(expected, actual) {
  if (expected === null || expected === undefined) return true;
  return normalize(expected) === normalize(actual);
}

export function resolveTemplatePath(contractData = {}, overrideTemplatePath = null) {
  if (overrideTemplatePath) {
    return overrideTemplatePath;
  }

  const workType = normalize(contractData.workType);
  const candidates = workType
    ? TEMPLATE_REGISTRY.filter(
        (entry) =>
          normalize(entry.workType) === workType &&
          matchesField(entry.contractType, contractData.contractType) &&
          matchesField(entry.measurementType, contractData.measurementType),
      )
    : [];

  if (candidates.length === 0) {
    throw new Error(
      `No template registered in used-templates for workType="${contractData.workType || ''}", measurementType="${contractData.measurementType || ''}"`,
    );
  }

  candidates.sort((a, b) => {
    const scoreA = (a.contractType ? 1 : 0) + (a.measurementType ? 1 : 0);
    const scoreB = (b.contractType ? 1 : 0) + (b.measurementType ? 1 : 0);
    return scoreB - scoreA;
  });

  return candidates[0].templatePath;
}
