import winston from 'winston';
import path from 'path';

const { combine, timestamp, printf, colorize, errors } = winston.format;

/** What an HTTP client error drags along: the request, with its API key headers. */
const REQUEST_DETAILS = new Set(['config', 'request', 'response']);

/**
 * Turn log metadata into text that can't throw or carry a credential. A failed
 * axios call logged as-is does both: it holds the API key it was sent with, and
 * its open sockets refer back to themselves, which JSON.stringify rejects.
 */
export function formatMeta(meta: Record<string, unknown>): string {
  const seen = new WeakSet<object>();
  const clean = Object.fromEntries(Object.entries(meta).filter(([key]) => !REQUEST_DETAILS.has(key)));
  try {
    const text = JSON.stringify(clean, function (this: Record<string, unknown>, key, value: unknown) {
      // The original, not `value`: an axios error's toJSON() has already run by
      // now, and it includes the request headers.
      const original = this[key];
      if (original instanceof Error) {
        const { name, message, code } = original as Error & { code?: string };
        return { name, message, code };
      }
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) return '[repeated]';
        seen.add(value);
      }
      return value;
    });
    return text === '{}' ? '' : text;
  } catch {
    return '[details could not be logged]';
  }
}

// Custom log format
const logFormat = printf(({ level, message, timestamp, stack, ...meta }) => {
  let log = `${timestamp} [${level}]: ${message}`;

  // Add stack trace for errors
  if (stack) {
    log += `\n${stack}`;
  }

  // Add metadata if present
  const details = formatMeta(meta);
  if (details) log += ` ${details}`;

  return log;
});

// Create the logger
const logger = winston.createLogger({
  level: process.env['LOG_LEVEL'] || 'info',
  format: combine(
    errors({ stack: true }),
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    logFormat
  ),
  defaultMeta: { service: 'prunerr' },
  transports: [
    // Console transport with colors
    new winston.transports.Console({
      format: combine(
        colorize({ all: true }),
        errors({ stack: true }),
        timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        logFormat
      ),
    }),
  ],
});

// Add file transports in production
if (process.env['NODE_ENV'] === 'production') {
  const logsDir = process.env['LOGS_DIR'] || path.join(process.cwd(), 'logs');

  // Error log file
  logger.add(
    new winston.transports.File({
      filename: path.join(logsDir, 'error.log'),
      level: 'error',
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    })
  );

  // Combined log file
  logger.add(
    new winston.transports.File({
      filename: path.join(logsDir, 'combined.log'),
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    })
  );
}

// Stream for morgan HTTP logging
export const morganStream = {
  write: (message: string): void => {
    logger.http(message.trim());
  },
};

export default logger;
