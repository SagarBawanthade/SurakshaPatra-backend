import { validateCivilCategory } from './civilHandler.js';
import { validateStandardCategory } from './standardCategoryHandler.js';
import { validateTradeLumpsumCategory } from './tradeLumpsumHandler.js';

const CATEGORY_HANDLERS = Object.freeze({
  Civil: validateCivilCategory,
  Electrification: validateTradeLumpsumCategory,
  Plumbing: validateTradeLumpsumCategory,
  Painting: validateTradeLumpsumCategory,
});

export function getCategoryValidator(workType) {
  return CATEGORY_HANDLERS[workType] || validateStandardCategory;
}

