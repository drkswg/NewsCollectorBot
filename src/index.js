'use strict';

require('dotenv').config();
const mongoose = require('mongoose');
const { Telegraf } = require('telegraf');
const { ensureIndexes } = require('./models/_ensureIndexes');
const { User } = require('./models/user');
const { registerCommands } = require('./telegram/commands');
const { scheduleAllSubscriptions, scheduleSubscription, cancelSubscriptionJob, setBot } = require('./scheduler');

const BOT_TOKEN = process.env.BOT_TOKEN;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://mongo:27017/gramjscollector';

if (!BOT_TOKEN) {
  console.error('Missing BOT_TOKEN');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN, { handlerTimeout: 60_000 });

async function main() {
  await mongoose.connect(MONGODB_URI, { autoIndex: true });
  await ensureIndexes();
  setBot(bot);
  registerCommands({ bot, scheduleSubscription, cancelSubscriptionJob });
  await scheduleAllSubscriptions(scheduleSubscription);

  // Register bot commands for Telegram's command menu (before launch)
  await bot.telegram.setMyCommands([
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
  ]);

  // Enable the commands menu button
  await bot.telegram.setChatMenuButton({ menuButton: { type: 'commands' } });

  await bot.launch({ dropPendingUpdates: true });
  console.log('Bot started');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));


