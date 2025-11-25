'use strict';

const { User } = require('../models/user');
const { Subscription } = require('../models/subscription');
const { fetchSinceLast, textMatchesKeywords, normalizeChannelKey } = require('../collector');
const { formatLine } = require('../utils/format');
const { getTimezoneByCity, getUserCutoffTimestamp, TimezoneError } = require('../utils/timezone');
const {
  startConversation,
  getConversation,
  updateConversation,
  clearConversation,
  isInConversation
} = require('./conversationState');

function helpText() {
  return [
    'Commands:',
    '/start - register and help',
    '/set_timezone - set your timezone by city name',
    '/add_channel - add channel to follow',
    '/remove_channel - remove channel',
    '/list - list channels and keywords',
    '/add_kw - add keywords for channel',
    '/remove_kw - remove keywords for channel',
    '/set_period - schedule periodic collection (0 to disable)',
    '/collect - collect now (optionally specify time range)'
  ].join('\n');
}

function registerCommands({ bot, scheduleSubscription, cancelSubscriptionJob }) {
  // Start command
  bot.start(async (ctx) => {
    const telegramUserId = ctx.from.id;
    const username = ctx.from.username || '';
    const firstName = ctx.from.first_name || '';
    await User.updateOne(
      { telegramUserId },
      { $setOnInsert: { telegramUserId, username, firstName } },
      { upsert: true }
    );
    clearConversation(ctx.from.id);
    await ctx.reply('Welcome! Use /help to see commands.');
    await ctx.reply(helpText());
  });

  // Help command
  bot.command('help', async (ctx) => {
    clearConversation(ctx.from.id);
    await ctx.reply(helpText());
  });

  // List command (no parameters needed)
  bot.command('list', async (ctx) => {
    clearConversation(ctx.from.id);
    const user = await ensureUser(ctx.from);
    const subs = await Subscription.find({ userId: user._id }).lean();
    if (!subs.length) return ctx.reply('No channels. Use /add_channel.');
    const lines = subs.map((s) => `- ${s.channelKey}\n  keywords: ${s.keywords.join(', ') || '(none)'}\n  period: ${s.periodMinutes || 0} min\n  lastRun: ${s.lastRunAt ? s.lastRunAt.toISOString() : '(never)'}\n  lastMessageId: ${s.lastMessageId || '(none)'} `);
    return ctx.reply(lines.join('\n\n'));
  });

  // Set timezone command - interactive
  bot.command('set_timezone', async (ctx) => {
    clearConversation(ctx.from.id);
    startConversation(ctx.from.id, 'set_timezone');
    await ctx.reply('Please enter the city name for your timezone.\nExample: London, New York, Tokyo');
  });

  // Add channel command - interactive
  bot.command('add_channel', async (ctx) => {
    clearConversation(ctx.from.id);
    startConversation(ctx.from.id, 'add_channel');
    await ctx.reply('Please enter the channel username or ID.\nExample: @channelname or channelname');
  });

  // Remove channel command - interactive
  bot.command('remove_channel', async (ctx) => {
    clearConversation(ctx.from.id);
    startConversation(ctx.from.id, 'remove_channel');
    await ctx.reply('Please enter the channel username or ID to remove.\nExample: @channelname or channelname');
  });

  // Add keywords command - interactive
  bot.command('add_kw', async (ctx) => {
    clearConversation(ctx.from.id);
    startConversation(ctx.from.id, 'add_kw');
    await ctx.reply('Please enter the channel username or ID.\nExample: @channelname or channelname');
  });

  // Remove keywords command - interactive
  bot.command('remove_kw', async (ctx) => {
    clearConversation(ctx.from.id);
    startConversation(ctx.from.id, 'remove_kw');
    await ctx.reply('Please enter the channel username or ID.\nExample: @channelname or channelname');
  });

  // Set period command - interactive
  bot.command('set_period', async (ctx) => {
    clearConversation(ctx.from.id);
    startConversation(ctx.from.id, 'set_period');
    await ctx.reply('Please enter the channel username or ID.\nExample: @channelname or channelname');
  });

  // Collect command - interactive
  bot.command('collect', async (ctx) => {
    clearConversation(ctx.from.id);
    startConversation(ctx.from.id, 'collect');
    await ctx.reply('Please enter the channel username or ID.\nExample: @channelname or channelname');
  });

  // Text handler for conversation flows
  bot.on('text', async (ctx) => {
    const userId = ctx.from.id;

    // Check if user is in a conversation
    if (!isInConversation(userId)) {
      return; // Not in a conversation, ignore
    }

    const state = getConversation(userId);
    const text = ctx.message.text.trim();

    // Handle /cancel command
    if (text === '/cancel') {
      clearConversation(userId);
      return ctx.reply('Command cancelled.');
    }

    try {
      switch (state.command) {
        case 'set_timezone':
          await handleSetTimezone(ctx, state, text);
          break;
        case 'add_channel':
          await handleAddChannel(ctx, state, text);
          break;
        case 'remove_channel':
          await handleRemoveChannel(ctx, state, text, cancelSubscriptionJob);
          break;
        case 'add_kw':
          await handleAddKeywords(ctx, state, text);
          break;
        case 'remove_kw':
          await handleRemoveKeywords(ctx, state, text);
          break;
        case 'set_period':
          await handleSetPeriod(ctx, state, text, scheduleSubscription, cancelSubscriptionJob);
          break;
        case 'collect':
          await handleCollect(ctx, state, text);
          break;
        default:
          clearConversation(userId);
      }
    } catch (e) {
      console.error(`Error in conversation handler for ${state.command}:`, e);
      clearConversation(userId);
      const msg = e && e.message ? e.message : String(e);
      await ctx.reply(`Error: ${msg}\n\nCommand cancelled. Please try again.`);
    }
  });
}

// Handler for set_timezone conversation
async function handleSetTimezone(ctx, state, text) {
  const userId = ctx.from.id;

  if (state.step === 0) {
    // Validate city name
    if (!text || text.length < 2) {
      return ctx.reply('Invalid city name. Please enter a valid city name (at least 2 characters):');
    }

    try {
      await ctx.reply(`Looking up timezone for "${text}"...`);
      const { timezone, displayName } = await getTimezoneByCity(text);
      const user = await ensureUser(ctx.from);
      await User.updateOne({ _id: user._id }, { $set: { timezone } });
      clearConversation(userId);
      return ctx.reply(`✓ Timezone set to: ${timezone}\nLocation: ${displayName}`);
    } catch (e) {
      if (e instanceof TimezoneError) {
        clearConversation(userId);
        return ctx.reply(`Error: ${e.message}\n\nPlease use /set_timezone to try again with a different city name.`);
      }
      throw e;
    }
  }
}

// Handler for addchannel conversation
async function handleAddChannel(ctx, state, text) {
  const userId = ctx.from.id;

  if (state.step === 0) {
    // Validate channel input
    if (!text || text.length < 1) {
      return ctx.reply('Invalid channel. Please enter a valid channel username or ID:');
    }

    const channelKey = normalizeChannelKey(text);
    const user = await ensureUser(ctx.from);
    const existing = await Subscription.findOne({ userId: user._id, channelKey });

    if (existing) {
      clearConversation(userId);
      return ctx.reply('❌ Channel already added.');
    }

    await Subscription.create({ userId: user._id, channelKey, keywords: [], periodMinutes: 0 });
    clearConversation(userId);
    return ctx.reply(`✓ Channel added: ${channelKey}`);
  }
}

// Handler for removechannel conversation
async function handleRemoveChannel(ctx, state, text, cancelSubscriptionJob) {
  const userId = ctx.from.id;

  if (state.step === 0) {
    // Validate channel input
    if (!text || text.length < 1) {
      return ctx.reply('Invalid channel. Please enter a valid channel username or ID:');
    }

    const channelKey = normalizeChannelKey(text);
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOneAndDelete({ userId: user._id, channelKey });

    cancelSubscriptionJob(`${user._id.toString()}:${channelKey}`);

    if (!sub) {
      clearConversation(userId);
      return ctx.reply('❌ Channel not found.');
    }

    clearConversation(userId);
    return ctx.reply(`✓ Removed channel: ${channelKey}`);
  }
}

// Handler for addkw conversation
async function handleAddKeywords(ctx, state, text) {
  const userId = ctx.from.id;

  if (state.step === 0) {
    // Step 1: Get channel
    if (!text || text.length < 1) {
      return ctx.reply('Invalid channel. Please enter a valid channel username or ID:');
    }

    const channelKey = normalizeChannelKey(text);
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOne({ userId: user._id, channelKey });

    if (!sub) {
      clearConversation(userId);
      return ctx.reply('❌ Channel not found. Use /add_channel first.');
    }

    updateConversation(userId, { channelKey, user });
    return ctx.reply('Please enter keywords separated by commas.\nExample: bitcoin, ethereum, crypto');
  } else if (state.step === 1) {
    // Step 2: Get keywords
    if (!text || text.length < 1) {
      return ctx.reply('Invalid keywords. Please enter at least one keyword (comma-separated):');
    }

    const kws = splitKeywords(text);

    if (kws.length === 0) {
      return ctx.reply('No valid keywords provided. Please enter keywords separated by commas:');
    }

    const sub = await Subscription.findOneAndUpdate(
      { userId: state.data.user._id, channelKey: state.data.channelKey },
      { $addToSet: { keywords: { $each: kws } } },
      { new: true }
    );

    clearConversation(userId);
    return ctx.reply(`✓ Keywords for ${state.data.channelKey}:\n${sub.keywords.join(', ')}`);
  }
}

// Handler for removekw conversation
async function handleRemoveKeywords(ctx, state, text) {
  const userId = ctx.from.id;

  if (state.step === 0) {
    // Step 1: Get channel
    if (!text || text.length < 1) {
      return ctx.reply('Invalid channel. Please enter a valid channel username or ID:');
    }

    const channelKey = normalizeChannelKey(text);
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOne({ userId: user._id, channelKey });

    if (!sub) {
      clearConversation(userId);
      return ctx.reply('❌ Channel not found.');
    }

    updateConversation(userId, { channelKey, user });
    return ctx.reply(`Current keywords: ${sub.keywords.join(', ') || '(none)'}\n\nPlease enter keywords to remove (comma-separated):`);
  } else if (state.step === 1) {
    // Step 2: Get keywords to remove
    if (!text || text.length < 1) {
      return ctx.reply('Invalid keywords. Please enter at least one keyword (comma-separated):');
    }

    const kws = splitKeywords(text);

    if (kws.length === 0) {
      return ctx.reply('No valid keywords provided. Please enter keywords separated by commas:');
    }

    const sub = await Subscription.findOneAndUpdate(
      { userId: state.data.user._id, channelKey: state.data.channelKey },
      { $pull: { keywords: { $in: kws } } },
      { new: true }
    );

    clearConversation(userId);
    return ctx.reply(`✓ Keywords for ${state.data.channelKey}:\n${sub.keywords.join(', ') || '(none)'}`);
  }
}

// Handler for setperiod conversation
async function handleSetPeriod(ctx, state, text, scheduleSubscription, cancelSubscriptionJob) {
  const userId = ctx.from.id;

  if (state.step === 0) {
    // Step 1: Get channel
    if (!text || text.length < 1) {
      return ctx.reply('Invalid channel. Please enter a valid channel username or ID:');
    }

    const channelKey = normalizeChannelKey(text);
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOne({ userId: user._id, channelKey });

    if (!sub) {
      clearConversation(userId);
      return ctx.reply('❌ Channel not found. Use /add_channel first.');
    }

    updateConversation(userId, { channelKey, user });
    return ctx.reply('Please enter the collection period in minutes.\nEnter 0 to disable periodic collection.\nExample: 30');
  } else if (state.step === 1) {
    // Step 2: Get period
    const minutes = parseInt(text, 10);

    if (isNaN(minutes) || minutes < 0) {
      return ctx.reply('Invalid number. Please enter a valid number of minutes (0 or greater):');
    }

    const finalMinutes = Math.max(0, minutes);
    const sub = await Subscription.findOneAndUpdate(
      { userId: state.data.user._id, channelKey: state.data.channelKey },
      { $set: { periodMinutes: finalMinutes } },
      { new: true }
    );

    const jobId = `${state.data.user._id.toString()}:${state.data.channelKey}`;
    cancelSubscriptionJob(jobId);

    if (finalMinutes > 0) {
      scheduleSubscription(sub);
    }

    clearConversation(userId);
    return ctx.reply(`✓ Period for ${state.data.channelKey} set to ${finalMinutes} minutes${finalMinutes === 0 ? ' (disabled)' : ''}`);
  }
}

// Handler for collect conversation
async function handleCollect(ctx, state, text) {
  const userId = ctx.from.id;

  if (state.step === 0) {
    // Step 1: Get channel
    if (!text || text.length < 1) {
      return ctx.reply('Invalid channel. Please enter a valid channel username or ID:');
    }

    const channelKey = normalizeChannelKey(text);
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOne({ userId: user._id, channelKey });

    if (!sub) {
      clearConversation(userId);
      return ctx.reply('❌ Channel not found. Use /add_channel first.');
    }

    if (!process.env.SESSION) {
      clearConversation(userId);
      return ctx.reply('MTProto SESSION is not set. Run `npm run login` locally and put SESSION into .env.');
    }

    updateConversation(userId, { channelKey, user, sub });
    return ctx.reply('Do you want to collect messages from a specific time range?\n\nEnter the number of minutes to look back (e.g., 60 for last hour)\nOr type "skip" to collect since last run:');
  } else if (state.step === 1) {
    // Step 2: Get optional since_minutes
    let sinceMinutes = null;

    if (text.toLowerCase() === 'skip' || text === '') {
      // Use checkpoint mode
      sinceMinutes = null;
    } else {
      const parsed = parseInt(text, 10);
      if (isNaN(parsed) || parsed < 0) {
        return ctx.reply('Invalid number. Please enter:\n- A valid number of minutes (e.g., 60)\n- Or type "skip" to collect since last run:');
      }
      sinceMinutes = parsed;
    }

    // Perform collection
    const { channelKey, user, sub } = state.data;

    try {
      const fetchParams = { channelKey };

      if (sinceMinutes != null && sinceMinutes > 0) {
        if (!user.timezone) {
          clearConversation(userId);
          return ctx.reply('Timezone is not set. Please set your timezone first using:\n/set_timezone\n\nExample timezone: London');
        }
        fetchParams.sinceCutoffTimestamp = getUserCutoffTimestamp(user.timezone, sinceMinutes);
      } else {
        fetchParams.sinceMessageId = sub.lastMessageId || 0;
      }

      await ctx.reply('Collecting messages...');

      const msgs = await fetchSinceLast(fetchParams);
      const matched = sub.keywords && sub.keywords.length
        ? msgs.filter((m) => textMatchesKeywords(m.text, sub.keywords))
        : msgs;

      await sendMatches(ctx, channelKey, matched, user.timezone);

      const newCheckpoint = matched.length
        ? matched[matched.length - 1].messageId
        : (msgs[msgs.length - 1]?.messageId || sub.lastMessageId || 0);

      await Subscription.updateOne(
        { _id: sub._id },
        { $set: { lastRunAt: new Date(), lastMessageId: newCheckpoint } }
      );

      clearConversation(userId);
    } catch (e) {
      console.error('/collect error', e);
      clearConversation(userId);
      const msg = e && e.message ? e.message : String(e);
      await ctx.reply(`Collect failed: ${msg}`);
    }
  }
}

async function ensureUser(from) {
  const telegramUserId = from.id;
  const username = from.username || '';
  const firstName = from.first_name || '';
  await User.updateOne(
    { telegramUserId },
    { $setOnInsert: { telegramUserId, username, firstName } },
    { upsert: true }
  );
  return User.findOne({ telegramUserId });
}

async function sendMatches(ctx, channelKey, messages, timezone) {
  if (!messages.length) return ctx.reply(`No matches for ${channelKey}.`);
  for (const m of messages) {
    // eslint-disable-next-line no-await-in-loop
    await ctx.reply(formatLine(m, channelKey, timezone), { parse_mode: 'HTML', disable_web_page_preview: true });
  }
}

function splitKeywords(s) {
  return String(s)
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

module.exports = { registerCommands };
