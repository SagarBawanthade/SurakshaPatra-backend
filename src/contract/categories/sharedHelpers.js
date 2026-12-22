export function cleanString(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

export function pickField(sources, aliases) {
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    for (const key of aliases) {
      if (src[key] !== undefined && src[key] !== null && cleanString(src[key]) !== '') {
        return src[key];
      }
    }
  }
  return undefined;
}

export function validatePositiveRate(rawRate) {
  const rateStr = cleanString(rawRate);
  if (!rateStr) {
    return { valid: false, message: 'rate is required' };
  }

  const numericCandidate = Number(rateStr.replace(/,/g, ''));
  if (!Number.isNaN(numericCandidate)) {
    if (!Number.isFinite(numericCandidate) || numericCandidate <= 0) {
      return { valid: false, message: 'rate must be greater than 0' };
    }
    return { valid: true, value: rateStr, numericValue: numericCandidate };
  }

  // Allow formatted currency/unit strings (e.g. "INR 1850 / sq.ft") if a positive number is present
  const match = rateStr.replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  if (!match || Number(match[0]) <= 0) {
    return { valid: false, message: 'rate must contain a valid positive amount' };
  }
  return { valid: true, value: rateStr, numericValue: Number(match[0]) };
}
