import { AppError } from '../utils/errors.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl} not found`,
  });
}

export function createErrorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return function errorHandler(err, req, res, _next) {
    // Handle malformed JSON from express.json()
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      logger?.warn('Malformed JSON payload received', { path: req.originalUrl });
      return res.status(400).json({
        error: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      });
    }

    if (err instanceof AppError) {
      logger?.warn('Handled application error', {
        code: err.code,
        statusCode: err.statusCode,
        message: err.message,
      });
      return res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
      });
    }

    logger?.error('Unhandled server error', { err, path: req.originalUrl });
    return res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    });
  };
}
