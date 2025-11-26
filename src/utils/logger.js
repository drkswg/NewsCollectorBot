'use strict';

/**
 * Simple structured logger for production
 * Outputs JSON in production, human-readable in development
 */

const isProduction = process.env.NODE_ENV === 'production';

function formatMessage(level, message, meta = {}) {
  const timestamp = new Date().toISOString();

  if (isProduction) {
    // JSON format for production (easier to parse in CloudWatch)
    return JSON.stringify({
      timestamp,
      level,
      message,
      ...meta
    });
  }

  // Human-readable format for development
  const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
  return `[${timestamp}] ${level.toUpperCase()}: ${message}${metaStr}`;
}

const logger = {
  info: (message, meta) => {
    console.log(formatMessage('info', message, meta));
  },

  warn: (message, meta) => {
    console.warn(formatMessage('warn', message, meta));
  },

  error: (message, error, meta = {}) => {
    const errorMeta = {
      ...meta,
      ...(error && {
        error: error.message,
        stack: error.stack,
        code: error.code
      })
    };
    console.error(formatMessage('error', message, errorMeta));
  },

  debug: (message, meta) => {
    if (!isProduction || process.env.DEBUG === 'true') {
      console.debug(formatMessage('debug', message, meta));
    }
  }
};

module.exports = { logger };
