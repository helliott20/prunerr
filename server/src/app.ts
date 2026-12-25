import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import config from './config';
import routes from './routes';
import authRouter from './routes/auth';
import logger, { morganStream } from './utils/logger';
import { apiAuthMiddleware } from './middleware/apiAuth';

// Create Express application
const app = express();

// Security middleware
// Disable HSTS and CSP as app runs on HTTP in home server environments
app.use(
  helmet({
    contentSecurityPolicy: false,
    hsts: false,
  })
);

// The web UI is served from this same origin and needs no CORS. Other sites get
// none unless CORS_ORIGIN names them (comma-separated), and "*" is not honoured:
// it would let any page the user visits read responses.
const corsOrigins = (process.env['CORS_ORIGIN'] ?? '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter((origin) => origin && origin !== '*');
if (corsOrigins.length > 0) {
  // Those sites authenticate with X-Api-Key, never with the session cookie.
  app.use(cors({ origin: corsOrigins }));
}

// Request logging
app.use(
  morgan(config.nodeEnv === 'production' ? 'combined' : 'dev', {
    stream: morganStream,
    skip: (req: Request) => req.path === '/api/health/ping',
  })
);

// Serve static files in production
// In Docker: /app/public (copied from client build)
// In local prod: ../../client/dist (relative to server/dist)
if (config.nodeEnv === 'production') {
  const dockerPath = path.join(__dirname, '../public');
  const localPath = path.join(__dirname, '../../client/dist');
  const clientPath = require('fs').existsSync(dockerPath) ? dockerPath : localPath;
  app.use(express.static(clientPath));
  logger.info(`Serving static files from: ${clientPath}`);
}

// Authentication comes before body parsing, so nothing large is read from a
// request that hasn't signed in.
app.use('/api', apiAuthMiddleware);
app.use('/api/auth', express.json({ limit: '10kb' }), authRouter);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// API routes
app.use('/api', routes);

// Root health check redirect (convenience)
app.get('/health', (_req: Request, res: Response) => {
  res.redirect('/api/health');
});

// 404 handler for API routes
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found',
  });
});

// Serve client app for any other routes in production (SPA routing)
if (config.nodeEnv === 'production') {
  const dockerIndex = path.join(__dirname, '../public/index.html');
  const localIndex = path.join(__dirname, '../../client/dist/index.html');
  const indexPath = require('fs').existsSync(dockerIndex) ? dockerIndex : localIndex;

  // Catch-all for SPA routing - must be after API routes
  app.use((_req: Request, res: Response) => {
    res.sendFile(indexPath);
  });
}

// Global error handler
interface ErrorWithStatus extends Error {
  status?: number;
  statusCode?: number;
}

app.use((err: ErrorWithStatus, _req: Request, res: Response, _next: NextFunction) => {
  const statusCode = err.status || err.statusCode || 500;
  const message = config.nodeEnv === 'production'
    ? 'Internal server error'
    : err.message;

  logger.error('Unhandled error:', {
    message: err.message,
    stack: err.stack,
    statusCode,
  });

  res.status(statusCode).json({
    success: false,
    error: message,
    ...(config.nodeEnv !== 'production' && { stack: err.stack }),
  });
});

export default app;
