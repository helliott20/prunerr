import dotenv from 'dotenv';
import path from 'path';

// Load environment variables from .env file (check parent directory for monorepo setup)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

import app from './app';
import config, { validateConfig } from './config';
import { initializeDatabase, closeDatabase } from './db';
import { initializeAuth } from './services/auth';
import logger from './utils/logger';
import { ensureApiKey } from './middleware/apiAuth';
import { initializeServices, reconcileArrInstanceLinks, snapshotArrInstances } from './services/init';
import { applyEnvSettings } from './services/envSettings';
import { getScheduler } from './scheduler';
import { sendStartupHeartbeat } from './services/telemetry';
import { refreshAnnouncementsOnStartup } from './services/announcements';

// Validate configuration on startup
const configValidation = validateConfig();
if (!configValidation.valid) {
  logger.warn('Configuration warnings:');
  configValidation.errors.forEach((err) => logger.warn(`  - ${err}`));
}

// Start server
async function startServer(): Promise<void> {
  try {
    // Initialize database
    logger.info('Initializing database...');
    initializeDatabase();

    // Ensure API key exists in settings
    ensureApiKey();

    // Apply PRUNERR_PASSWORD, or log how to create the first password
    await initializeAuth();

    // Service connections given as environment variables (see CONFIG_FROM_ENV).
    // A Sonarr/Radarr URL changed that way unlinks that instance's items.
    const arrBefore = snapshotArrInstances();
    applyEnvSettings();
    reconcileArrInstanceLinks(arrBefore);

    // Initialize services (DeletionService, Sonarr, Radarr, Overseerr)
    await initializeServices();

    // Start the scheduler
    const scheduler = getScheduler();
    scheduler.start();
    logger.info('Scheduler started');

    // Start listening
    const server = app.listen(config.port, () => {
      logger.info(`Server started successfully`);
      logger.info(`  Environment: ${config.nodeEnv}`);
      logger.info(`  Port: ${config.port}`);
      logger.info(`  API: http://localhost:${config.port}/api`);
      logger.info(`  Health: http://localhost:${config.port}/api/health`);

      // Anonymous install-count heartbeat. Fired after the server is already
      // listening and never awaited, so an unreachable endpoint costs startup
      // nothing. No-ops when telemetry is off or not yet due.
      sendStartupHeartbeat();
      // Same rules for the "What's new" feed: after listen, never awaited.
      refreshAnnouncementsOnStartup();
    });

    // Graceful shutdown handlers
    const shutdown = async (signal: string): Promise<void> => {
      logger.info(`Received ${signal}, shutting down gracefully...`);

      // Stop the scheduler
      scheduler.stop();
      logger.info('Scheduler stopped');

      server.close(() => {
        logger.info('HTTP server closed');
        closeDatabase();
        logger.info('Database connection closed');
        process.exit(0);
      });

      // Force shutdown after 10 seconds
      setTimeout(() => {
        logger.error('Forced shutdown after timeout');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Start the server
startServer();
