'use strict';

const dayjs = require('dayjs');
const { User } = require('../models/user');
const { Subscription } = require('../models/subscription');
const { fetchSinceLast, textMatchesKeywords } = require('../collector');

function helpText() {
  return [
    'Commands:',
    '/start - register and help',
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
      { $setOnInsert: { telegramUserId, username, firstName, createdAt: new Date() } },
      { upsert: true }
    );
    await ctx.reply('Welcome! Use /help to see commands.');
    await ctx.reply(helpText());
  });

  bot.command('help', async (ctx) => ctx.reply(helpText()));

  bot.command('addchannel', async (ctx) => {
    const args = (ctx.message.text || '').split(/\s+/).slice(1);
    if (args.length < 1) return ctx.reply('Usage: /addchannel <username_or_id>');
    const channelKey = normalize(args[0]);
    const user = await ensureUser(ctx.from);
    const existing = await Subscription.findOne({ userId: user._id, channelKey });
    if (existing) return ctx.reply('Channel already added.');
    await Subscription.create({ userId: user._id, channelKey, keywords: [], periodMinutes: 0 });
    return ctx.reply(`Channel added: ${channelKey}`);
  });

  bot.command('removechannel', async (ctx) => {
    const args = (ctx.message.text || '').split(/\s+/).slice(1);
    if (args.length < 1) return ctx.reply('Usage: /removechannel <username_or_id>');
    const channelKey = normalize(args[0]);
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
    const channelKey = normalize(rest[0]);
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
    const channelKey = normalize(rest[0]);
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
    const channelKey = normalize(rest[0]);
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
      if (rest.length < 1) return ctx.reply('Usage: /collect <channel> [since_message_id]');
      const channelKey = normalize(rest[0]);
      const sinceId = rest[1] ? Math.max(0, parseInt(rest[1], 10) || 0) : null;
      const user = await ensureUser(ctx.from);
      const sub = await Subscription.findOne({ userId: user._id, channelKey });
      if (!sub) return ctx.reply('Channel not found.');
      if (!process.env.SESSION) {
        return ctx.reply('MTProto SESSION is not set. Run `npm run login` locally and put SESSION into .env.');
      }
      const sinceMessageId = sinceId != null ? sinceId : sub.lastMessageId || 0;
      const msgs = await fetchSinceLast({ channelKey, sinceMessageId });
      const matched = sub.keywords && sub.keywords.length ? msgs.filter((m) => textMatchesKeywords(m.text, sub.keywords)) : msgs;
      await sendMatches(ctx, channelKey, matched);
      const newCheckpoint = matched.length ? matched[matched.length - 1].messageId : (msgs[msgs.length - 1]?.messageId || sinceMessageId);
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
    { $setOnInsert: { telegramUserId, username, firstName, createdAt: new Date() } },
    { upsert: true }
  );
  return User.findOne({ telegramUserId });
}

async function sendMatches(ctx, channelKey, messages) {
  if (!messages.length) return ctx.reply(`No matches for ${channelKey}.`);
  for (const m of messages) {
    // eslint-disable-next-line no-await-in-loop
    await ctx.reply(formatLine(m, channelKey), { parse_mode: 'HTML', disable_web_page_preview: true });
  }
}

function formatLine(m, channelKey) {
  const dt = m.date ? formatDate(new Date(m.date * 1000)) : '';
  const channelName = m.channelTitle || channelKey;
  const text = `${escapeHtml(channelName)} (${dt}) — ${escapeHtml(m.text || '(media)')}`;
  if (m.link) return `${text}\n\n<a href="${m.link}">Original post</a>`;
  return text;
}

function formatDate(d) {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${day}.${month}.${year} ${hours}:${minutes}`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function chunkArray(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function splitByTextLimit(lines, limit) {
  const batches = [];
  let current = [];
  let length = 0;
  for (const line of lines) {
    const addLen = (current.length ? 1 : 0) + line.length; // +1 for newline between lines
    if (length + addLen > limit && current.length) {
      batches.push(current);
      current = [line];
      length = line.length;
    } else {
      if (current.length) length += 1;
      current.push(line);
      length += line.length;
    }
  }
  if (current.length) batches.push(current);
  return batches;
}

function normalize(s) {
  const v = String(s).trim();
  if (/^@/.test(v)) return v.replace(/^@+/, '');
  return v;
}

function splitKeywords(s) {
  return String(s)
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

module.exports = { registerCommands };


