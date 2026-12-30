import { validateCivilCategory } from './civilHandler.js';
import { validateStandardCategory } from './standardCategoryHandler.js';
import { validateTradeCategory } from './tradeLumpsumHandler.js';

const CATEGORY_HANDLERS = Object.freeze({
  Civil: validateCivilCategory,
  Electrification: validateTradeCategory,
  Plumbing: validateTradeCategory,
  Painting: validateTradeCategory,
  Tiling: validateTradeCategory,
  Furniture: validateTradeCategory,
  POP: validateTradeCategory,
  Waterproofing: validateTradeCategory,
});

export function getCategoryValidator(workType) {
  return CATEGORY_HANDLERS[workType] || validateStandardCategory;
}

