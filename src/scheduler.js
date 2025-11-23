'use strict';

const { Telegraf } = require('telegraf');
const { Subscription } = require('./models/subscription');
const { fetchSinceLast, textMatchesKeywords } = require('./collector');

const BOT_TOKEN = process.env.BOT_TOKEN;
const bot = new Telegraf(BOT_TOKEN);

const jobs = new Map();

function scheduleSubscription(sub) {
  const jobId = `${sub.userId.toString()}:${sub.channelKey}`;
  cancelSubscriptionJob(jobId);
  if (!sub.periodMinutes || sub.periodMinutes <= 0) return;
  const intervalMs = sub.periodMinutes * 60 * 1000;
  const handle = setInterval(async () => {
    try {
      const fresh = await Subscription.findById(sub._id);
      if (!fresh) return cancelSubscriptionJob(jobId);
      const msgs = await fetchSinceLast({ channelKey: fresh.channelKey, sinceMessageId: fresh.lastMessageId || 0 });
      const matched = fresh.keywords && fresh.keywords.length ? msgs.filter((m) => textMatchesKeywords(m.text, fresh.keywords)) : msgs;
      if (matched.length) {
        const chatId = (await fresh.populate('userId')).userId.telegramUserId;
        for (const m of matched) {
          // eslint-disable-next-line no-await-in-loop
          await bot.telegram.sendMessage(chatId, formatLine(m, fresh.channelKey), { parse_mode: 'HTML', disable_web_page_preview: true });
        }
      }
      const newCheckpoint = matched.length ? matched[matched.length - 1].messageId : (msgs[msgs.length - 1]?.messageId || fresh.lastMessageId || 0);
      await Subscription.updateOne({ _id: fresh._id }, { $set: { lastRunAt: new Date(), lastMessageId: newCheckpoint } });
    } catch (e) {
      console.error('scheduler error', e);
    }
  }, intervalMs);
  jobs.set(jobId, handle);
}

function cancelSubscriptionJob(jobId) {
  const handle = jobs.get(jobId);
  if (handle) {
    clearInterval(handle);
    jobs.delete(jobId);
  }
}

async function scheduleAllSubscriptions(scheduleFn) {
  const subs = await Subscription.find({ periodMinutes: { $gt: 0 } }).lean();
  subs.forEach((s) => scheduleFn(s));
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

module.exports = { scheduleSubscription, scheduleAllSubscriptions, cancelSubscriptionJob };


