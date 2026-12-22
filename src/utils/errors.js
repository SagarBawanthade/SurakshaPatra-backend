export class AppError extends Error {
  constructor(message, { statusCode = 500, code = 'INTERNAL_ERROR', details = null } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message, details = null) {
    super(message, { statusCode: 400, code: 'VALIDATION_ERROR', details });
  }
}

export class SignatureVerificationError extends AppError {
  constructor(message = 'Invalid webhook signature') {
    super(message, { statusCode: 403, code: 'INVALID_SIGNATURE' });
  }
}

export class WhatsAppApiError extends AppError {
  constructor(message, { statusCode = 502, apiCode = null, retryable = false, responseData = null } = {}) {
    super(message, { statusCode, code: 'WHATSAPP_API_ERROR', details: { apiCode, responseData } });
    this.apiCode = apiCode;
    this.retryable = retryable;
    this.responseData = responseData;
  }
}

export class DuplicateEventError extends AppError {
  constructor(message = 'Duplicate event detected', details = null) {
    super(message, { statusCode: 200, code: 'DUPLICATE_EVENT', details });
  }
}
