'use strict';

const { User } = require('../models/user');
const { Subscription } = require('../models/subscription');
const { fetchSinceLast, textMatchesKeywords, normalizeChannelKey } = require('../collector');
const { formatLine } = require('../utils/format');
const { getTimezoneByCity, getUserCutoffTimestamp, TimezoneError } = require('../utils/timezone');

function helpText() {
  return [
    'Commands:',
    '/start - register and help',
    '/set_timezone <city> - set your timezone by city name',
    '/addchannel <username_or_id> - add channel to follow',
    '/removechannel <username_or_id> - remove channel',
    '/list - list channels and keywords',
    '/addkw <channel> <kw1,kw2,...> - add keywords for channel',
    '/removekw <channel> <kw1,kw2,...> - remove keywords for channel',
    '/setperiod <channel> <minutes> - schedule periodic collection (0 to disable)',
    '/collect <channel> [since_minutes] - collect now (since given minutes or since last run)'
  ].join('\n');
}

function registerCommands({ bot, scheduleSubscription, cancelSubscriptionJob }) {
  bot.start(async (ctx) => {
    const telegramUserId = ctx.from.id;
    const username = ctx.from.username || '';
    const firstName = ctx.from.first_name || '';
    await User.updateOne(
      { telegramUserId },
      { $setOnInsert: { telegramUserId, username, firstName } },
      { upsert: true }
    );
    await ctx.reply('Welcome! Use /help to see commands.');
    await ctx.reply(helpText());
  });

  bot.command('help', async (ctx) => ctx.reply(helpText()));

  bot.command('set_timezone', async (ctx) => {
    try {
      const args = (ctx.message.text || '').split(/\s+/).slice(1);
      if (args.length < 1) return ctx.reply('Usage: /set_timezone <city>\nExample: /set_timezone London');
      const city = args.join(' ');
      await ctx.reply(`Looking up timezone for "${city}"...`);
      const { timezone, displayName } = await getTimezoneByCity(city);
      const user = await ensureUser(ctx.from);
      await User.updateOne({ _id: user._id }, { $set: { timezone } });
      return ctx.reply(`Timezone set to: ${timezone}\nLocation: ${displayName}`);
    } catch (e) {
      console.error('/set_timezone error', e);
      if (e instanceof TimezoneError) {
        return ctx.reply(`Error: ${e.message}\nPlease try a different city name.`);
      }
      return ctx.reply('Failed to set timezone. Please try again later.');
    }
  });

  bot.command('addchannel', async (ctx) => {
    const args = (ctx.message.text || '').split(/\s+/).slice(1);
    if (args.length < 1) return ctx.reply('Usage: /addchannel <username_or_id>');
    const channelKey = normalizeChannelKey(args[0]);
    const user = await ensureUser(ctx.from);
    const existing = await Subscription.findOne({ userId: user._id, channelKey });
    if (existing) return ctx.reply('Channel already added.');
    await Subscription.create({ userId: user._id, channelKey, keywords: [], periodMinutes: 0 });
    return ctx.reply(`Channel added: ${channelKey}`);
  });

  bot.command('removechannel', async (ctx) => {
    const args = (ctx.message.text || '').split(/\s+/).slice(1);
    if (args.length < 1) return ctx.reply('Usage: /removechannel <username_or_id>');
    const channelKey = normalizeChannelKey(args[0]);
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOneAndDelete({ userId: user._id, channelKey });
    cancelSubscriptionJob(`${user._id.toString()}:${channelKey}`);
    if (!sub) return ctx.reply('Channel not found.');
    return ctx.reply(`Removed channel ${channelKey}`);
  });

  bot.command('list', async (ctx) => {
    const user = await ensureUser(ctx.from);
    const subs = await Subscription.find({ userId: user._id }).lean();
    if (!subs.length) return ctx.reply('No channels. Use /addchannel.');
    const lines = subs.map((s) => `- ${s.channelKey}\n  keywords: ${s.keywords.join(', ') || '(none)'}\n  period: ${s.periodMinutes || 0} min\n  lastRun: ${s.lastRunAt ? s.lastRunAt.toISOString() : '(never)'}\n  lastMessageId: ${s.lastMessageId || '(none)'} `);
    return ctx.reply(lines.join('\n\n'));
  });

  bot.command('addkw', async (ctx) => {
    const rest = (ctx.message.text || '').split(/\s+/).slice(1);
    if (rest.length < 2) return ctx.reply('Usage: /addkw <channel> <kw1,kw2,...>');
    const channelKey = normalizeChannelKey(rest[0]);
    const kws = splitKeywords(rest.slice(1).join(' '));
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOneAndUpdate(
      { userId: user._id, channelKey },
      { $addToSet: { keywords: { $each: kws } } },
      { new: true }
    );
    if (!sub) return ctx.reply('Channel not found.');
    return ctx.reply(`Keywords for ${channelKey}: ${sub.keywords.join(', ')}`);
  });

  bot.command('removekw', async (ctx) => {
    const rest = (ctx.message.text || '').split(/\s+/).slice(1);
    if (rest.length < 2) return ctx.reply('Usage: /removekw <channel> <kw1,kw2,...>');
    const channelKey = normalizeChannelKey(rest[0]);
    const kws = splitKeywords(rest.slice(1).join(' '));
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOneAndUpdate(
      { userId: user._id, channelKey },
      { $pull: { keywords: { $in: kws } } },
      { new: true }
    );
    if (!sub) return ctx.reply('Channel not found.');
    return ctx.reply(`Keywords for ${channelKey}: ${sub.keywords.join(', ') || '(none)'}`);
  });

  bot.command('setperiod', async (ctx) => {
    const rest = (ctx.message.text || '').split(/\s+/).slice(1);
    if (rest.length < 2) return ctx.reply('Usage: /setperiod <channel> <minutes>');
    const channelKey = normalizeChannelKey(rest[0]);
    const minutes = Math.max(0, parseInt(rest[1], 10) || 0);
    const user = await ensureUser(ctx.from);
    const sub = await Subscription.findOneAndUpdate(
      { userId: user._id, channelKey },
      { $set: { periodMinutes: minutes } },
      { new: true }
    );
    if (!sub) return ctx.reply('Channel not found.');
    const jobId = `${user._id.toString()}:${channelKey}`;
    cancelSubscriptionJob(jobId);
    if (minutes > 0) scheduleSubscription(sub);
    return ctx.reply(`Period for ${channelKey} set to ${minutes} minutes`);
  });

  bot.command('collect', async (ctx) => {
    try {
      const rest = (ctx.message.text || '').split(/\s+/).slice(1);
      if (rest.length < 1) return ctx.reply('Usage: /collect <channel> [since_minutes]');
      const channelKey = normalizeChannelKey(rest[0]);
      const sinceMinutes = rest[1] ? Math.max(0, parseInt(rest[1], 10) || 0) : null;
      const user = await ensureUser(ctx.from);
      const sub = await Subscription.findOne({ userId: user._id, channelKey });
      if (!sub) return ctx.reply('Channel not found.');
      if (!process.env.SESSION) {
        return ctx.reply('MTProto SESSION is not set. Run `npm run login` locally and put SESSION into .env.');
      }
      // If sinceMinutes provided, require timezone and use time-based filtering
      const fetchParams = { channelKey };
      if (sinceMinutes != null && sinceMinutes > 0) {
        if (!user.timezone) {
          return ctx.reply('Timezone is not set. Please set your timezone first using:\n/set_timezone <city>\n\nExample: /set_timezone London');
        }
          fetchParams.sinceCutoffTimestamp = getUserCutoffTimestamp(user.timezone, sinceMinutes);
      } else {
        fetchParams.sinceMessageId = sub.lastMessageId || 0;
      }
      const msgs = await fetchSinceLast(fetchParams);
      const matched = sub.keywords && sub.keywords.length ? msgs.filter((m) => textMatchesKeywords(m.text, sub.keywords)) : msgs;
      await sendMatches(ctx, channelKey, matched, user.timezone);
      const newCheckpoint = matched.length ? matched[matched.length - 1].messageId : (msgs[msgs.length - 1]?.messageId || sub.lastMessageId || 0);
      await Subscription.updateOne({ _id: sub._id }, { $set: { lastRunAt: new Date(), lastMessageId: newCheckpoint } });
    } catch (e) {
      console.error('/collect error', e);
      const msg = e && e.message ? e.message : String(e);
      await ctx.reply(`Collect failed: ${msg}`);
    }
  });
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


