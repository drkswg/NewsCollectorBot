'use strict';

require('dotenv').config();
const mongoose = require('mongoose');
const { Telegraf } = require('telegraf');
const { ensureIndexes } = require('./models/_ensureIndexes');
const { User } = require('./models/user');
const { registerCommands } = require('./telegram/commands');
const { scheduleAllSubscriptions, scheduleSubscription, cancelSubscriptionJob, setBot } = require('./scheduler');
const { createHealthServer, setBotInstance, setMtprotoClientGetter } = require('./health');
const { getClient } = require('./mtproto/client');

const BOT_TOKEN = process.env.BOT_TOKEN;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://mongo:27017/gramjscollector';
const HEALTH_PORT = process.env.HEALTH_PORT || 3000;
const BOT_POLL_TIMEOUT_SECONDS = parseInt(process.env.BOT_POLL_TIMEOUT_SECONDS || '5', 10);
const DEBUG_TELEGRAF = process.env.DEBUG_TELEGRAF === '1';

if (!BOT_TOKEN) {
  console.error('Missing BOT_TOKEN');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN, { handlerTimeout: 60_000 });

if (DEBUG_TELEGRAF) {
  bot.use(async (ctx, next) => {
    const updateId = ctx.update && ctx.update.update_id ? ctx.update.update_id : 'n/a';
    const fromId = ctx.from && ctx.from.id ? ctx.from.id : 'n/a';
    console.log(`Telegraf update received: type=${ctx.updateType} update_id=${updateId} from=${fromId}`);
    return next();
  });
}

bot.catch((err, ctx) => {
  const updateId = ctx && ctx.update && ctx.update.update_id ? ctx.update.update_id : 'n/a';
  const updateType = ctx && ctx.updateType ? ctx.updateType : 'n/a';
  console.error(`Telegraf handler error: update_id=${updateId} type=${updateType}`, err);
});

if (bot.telegram && typeof bot.telegram.on === 'function') {
  bot.telegram.on('error', (err) => {
    console.error('Telegraf Telegram error:', err);
  });
}

// MongoDB reconnection logic
mongoose.connection.on('disconnected', () => {
  console.warn('MongoDB disconnected. Attempting to reconnect...');
});

mongoose.connection.on('reconnected', () => {
  console.log('MongoDB reconnected successfully');
});

mongoose.connection.on('error', (err) => {
  console.error('MongoDB connection error:', err);
});

async function main() {
  console.log('Starting NewsCollectorBot...');

  // Connect to MongoDB with retry logic
  console.log('Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URI, {
    autoIndex: true,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  });
  console.log('MongoDB connected successfully');

  await ensureIndexes();

  // Set up bot
  setBot(bot);
  registerCommands({ bot, scheduleSubscription, cancelSubscriptionJob });

  // Start health check server early so monitoring works even if Telegram API calls hang
  const healthServer = createHealthServer(HEALTH_PORT);
  setBotInstance(bot);
  setMtprotoClientGetter(getClient);

  // Launch bot with error handling (non-blocking)
  try {
    console.log('Checking Telegram Bot API...');
    const me = await withTimeout(bot.telegram.getMe(), 5000, 'bot.telegram.getMe');
    console.log(`Telegram Bot API reachable: @${me.username}`);
  } catch (e) {
    console.error('Telegram Bot API check failed:', e.message);
  }

  console.log('Launching Telegraf bot...');
  const launchPromise = bot.launch({ dropPendingUpdates: true, polling: { timeout: BOT_POLL_TIMEOUT_SECONDS } });
  launchPromise
    .then(() => {
      console.log('Telegraf bot started successfully');
    })
    .catch((e) => {
      console.error('Telegraf bot failed to start:', e.stack || e.message);
    });

  // Schedule existing subscriptions (non-fatal if it fails)
  try {
    console.log('Scheduling subscriptions...');
    const scheduledCount = await scheduleAllSubscriptions(scheduleSubscription);
    console.log(`Scheduled ${scheduledCount} subscription(s)`);
  } catch (e) {
    console.error('Failed to schedule subscriptions:', e);
  }

  // Register bot commands for Telegram's command menu (non-blocking)
  const registerCommandsMenu = async () => {
    try {
      console.log('Registering bot commands...');
      await withTimeout(
        bot.telegram.setMyCommands([
          { command: 'start', description: 'Register and show help' },
          { command: 'help', description: 'Show available commands' },
          { command: 'set_timezone', description: 'Set your timezone by city name' },
          { command: 'add_channel', description: 'Add channel to follow' },
          { command: 'remove_channel', description: 'Remove channel' },
          { command: 'list', description: 'List channels and keywords' },
          { command: 'add_kw', description: 'Add keywords for channel' },
          { command: 'remove_kw', description: 'Remove keywords for channel' },
          { command: 'set_period', description: 'Schedule periodic collection' },
          { command: 'collect', description: 'Collect posts now' }
        ]),
        10000,
        'setMyCommands'
      );
      await withTimeout(
        bot.telegram.setChatMenuButton({ menuButton: { type: 'commands' } }),
        10000,
        'setChatMenuButton'
      );
    } catch (e) {
      console.error('Failed to register bot command menu:', e.message);
    }
  };
  registerCommandsMenu();

  console.log(`Bot fully operational. Health check: http://localhost:${HEALTH_PORT}/health`);

  // Return cleanup function
  return { bot, healthServer };
}

function withTimeout(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

// Global error handlers
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  // Don't exit - log and continue
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  // Exit on uncaught exceptions after cleanup
  gracefulShutdown('uncaughtException', 1);
});

let isShuttingDown = false;
let healthServer;

async function gracefulShutdown(signal, exitCode = 0) {
  if (isShuttingDown) {
    console.log('Shutdown already in progress...');
    return;
  }

  isShuttingDown = true;
  console.log(`\n${signal} received. Starting graceful shutdown...`);

  const shutdownTimeout = setTimeout(() => {
    console.error('Graceful shutdown timeout - forcing exit');
    process.exit(1);
  }, 30000); // 30 second timeout

  try {
    // Stop accepting new updates
    console.log('Stopping Telegraf bot...');
    await bot.stop(signal);

    // Close health server
    if (healthServer) {
      console.log('Closing health check server...');
      await new Promise((resolve) => healthServer.close(resolve));
    }

    // Close MongoDB connection
    console.log('Closing MongoDB connection...');
    await mongoose.connection.close();

    console.log('Graceful shutdown completed');
    clearTimeout(shutdownTimeout);
    process.exit(exitCode);
  } catch (error) {
    console.error('Error during graceful shutdown:', error);
    clearTimeout(shutdownTimeout);
    process.exit(1);
  }
}

// Start application
main()
  .then((servers) => {
    if (servers && servers.healthServer) {
      healthServer = servers.healthServer;
    }
  })
  .catch((e) => {
    console.error('Failed to start application:', e);
    process.exit(1);
  });

// Shutdown signals
process.once('SIGINT', () => gracefulShutdown('SIGINT'));
process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
