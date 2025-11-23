'use strict';

const { Api } = require('./mtproto/client');
const { getClient } = require('./mtproto/client');

function textMatchesKeywords(text, keywords) {
  if (!keywords || !keywords.length) return false;
  const lc = (text || '').toLowerCase();
  return keywords.some((k) => lc.includes(String(k).toLowerCase()));
}

function normalizeChannelKey(input) {
  const s = String(input).trim();
  if (/^@/.test(s)) return s.replace(/^@+/, '');
  if (/^[-]?\d+$/.test(s)) return s; // numeric id
  return s;
}

async function resolvePeer(client, channelKey) {
  const key = normalizeChannelKey(channelKey);
  return client.getInputEntity(key);
}

async function fetchSinceLast({ channelKey, sinceMessageId, sinceMinutes, limit = 200 }) {
  const client = await getClient();
  const peer = await resolvePeer(client, channelKey);

  // If sinceMinutes is provided, don't use minId filter (fetch recent and filter by date)
  const useMinId = sinceMinutes == null && sinceMessageId;

  const res = await client.invoke(
    new Api.messages.GetHistory({
      peer,
      addOffset: 0,
      offsetId: 0,
      offsetDate: 0,
      limit,
      maxId: 0,
      minId: useMinId ? sinceMessageId : 0,
      hash: 0
    })
  );
  const msgs = res.messages || [];
  const channelTitle = getChannelTitle(res);

  // Map messages to our format
  let result = msgs.map((m) => ({
    messageId: Number(m.id),
    date: Number(m.date),
    text: extractMessageText(m),
    link: buildPublicLink(res, m),
    channelTitle
  }));

  // If sinceMinutes is specified, filter by date
  if (sinceMinutes != null && sinceMinutes > 0) {
    const cutoffTimestamp = Math.floor(Date.now() / 1000) - (sinceMinutes * 60);
    result = result.filter((m) => m.date >= cutoffTimestamp);
  }

  // Sort oldest to newest
  return result.sort((a, b) => a.messageId - b.messageId);
}

function getChannelTitle(history) {
  const chat = (history.chats || [])[0];
  return chat?.title || null;
}

function extractMessageText(m) {
  // handle Message and MessageService types
  if (m.message) return m.message;
  return '';
}

function buildPublicLink(history, msg) {
  const chWithUsername = (history.chats || []).find((c) => c.username);
  const username = chWithUsername?.username;
  if (username) return `https://t.me/${username}/${Number(msg.id)}`;
  return undefined;
}

module.exports = { textMatchesKeywords, fetchSinceLast, normalizeChannelKey };


