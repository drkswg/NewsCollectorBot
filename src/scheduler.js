'use strict';

const { Subscription } = require('./models/subscription');
const { fetchSinceLast, textMatchesKeywords } = require('./collector');
const { formatLine } = require('./utils/format');

let bot;

const jobs = new Map();

function scheduleSubscription(sub) {
  const jobId = `${sub.userId.toString()}:${sub.channelKey}`;
  cancelSubscriptionJob(jobId);
  if (!sub.periodMinutes || sub.periodMinutes <= 0) return;
  const intervalMs = sub.periodMinutes * 60 * 1000;
  const handle = setInterval(async () => {
    try {
      console.log(`Scheduler run started: ${jobId}`);
      const fresh = await Subscription.findById(sub._id);
      if (!fresh) {
        console.log(`Scheduler run stopped (subscription missing): ${jobId}`);
        return cancelSubscriptionJob(jobId);
      }

      const msgs = await fetchSinceLast({ channelKey: fresh.channelKey, sinceMessageId: fresh.lastMessageId || 0 });
      console.log(`Scheduler fetched ${msgs.length} message(s): ${jobId}`);
      const matched = fresh.keywords && fresh.keywords.length ? msgs.filter((m) => textMatchesKeywords(m.text, fresh.keywords)) : msgs;
      console.log(`Scheduler matched ${matched.length} message(s): ${jobId}`);

      if (matched.length) {
        const populated = await fresh.populate('userId');
        const chatId = populated.userId.telegramUserId;
        const userTimezone = populated.userId.timezone;

        for (const m of matched) {
          try {
            // eslint-disable-next-line no-await-in-loop
            await bot.telegram.sendMessage(chatId, formatLine(m, fresh.channelKey, userTimezone), { parse_mode: 'HTML', disable_web_page_preview: true });
          } catch (sendErr) {
            console.error(`Failed to send message to user ${chatId}:`, sendErr.message);
            // Continue with other messages even if one fails
          }
        }
      }

      const newCheckpoint = matched.length ? matched[matched.length - 1].messageId : (msgs[msgs.length - 1]?.messageId || fresh.lastMessageId || 0);
      await Subscription.updateOne({ _id: fresh._id }, { $set: { lastRunAt: new Date(), lastMessageId: newCheckpoint } });
      console.log(`Scheduler run completed: ${jobId}`);
    } catch (e) {
      console.error(`Scheduler error for job ${jobId}:`, e.message);
      // Don't cancel the job on error - let it retry next interval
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
  return subs.length;
}

function setBot(botInstance) {
  bot = botInstance;
}

module.exports = { scheduleSubscription, scheduleAllSubscriptions, cancelSubscriptionJob, setBot };


