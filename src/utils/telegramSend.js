'use strict';

const { getClient, Api } = require('../mtproto/client');
const { formatLine, formatCaption } = require('./format');

const MAX_PHOTO_CAPTION = 1024;
const MAX_VIDEO_CAPTION = 1024;
const MAX_ANIMATION_CAPTION = 1024;

function isImageMessage(message) {
  const raw = message && message.rawMessage;
  const media = raw && raw.media;
  if (!media) return false;
  if (media.photo) return true;
  const document = media.document;
  return Boolean(document && document.mimeType && document.mimeType.startsWith('image/'));
}

function isVideoMessage(message) {
  const raw = message && message.rawMessage;
  const media = raw && raw.media;
  if (!media) return false;
  const document = media.document;
  if (!document) return false;
  if (document.mimeType && document.mimeType.startsWith('video/')) return true;
  const attrs = document.attributes || [];
  return attrs.some((attr) => attr instanceof Api.DocumentAttributeVideo);
}

function isGifMessage(message) {
  const raw = message && message.rawMessage;
  const media = raw && raw.media;
  if (!media) return false;
  const document = media.document;
  if (!document) return false;
  if (document.mimeType && document.mimeType.toLowerCase() === 'image/gif') return true;
  const attrs = document.attributes || [];
  return attrs.some((attr) => attr instanceof Api.DocumentAttributeAnimated);
}

async function downloadMedia(rawMessage) {
  const client = await getClient();
  return client.downloadMedia(rawMessage, {});
}

async function sendFormattedMessage(telegram, chatId, message, channelKey, timezone) {
  const formatted = formatLine(message, channelKey, timezone);

  if (isGifMessage(message)) {
    try {
      const media = await downloadMedia(message.rawMessage);
      if (media) {
        const caption = formatted.length <= MAX_ANIMATION_CAPTION
          ? formatted
          : formatCaption(message, channelKey, timezone);

        await telegram.sendAnimation(
          chatId,
          { source: media },
          { caption, parse_mode: 'HTML', disable_web_page_preview: true }
        );

        if (formatted.length > MAX_ANIMATION_CAPTION) {
          await telegram.sendMessage(chatId, formatted, { parse_mode: 'HTML', disable_web_page_preview: true });
        }
        return;
      }
    } catch (e) {
      console.error('Failed to download/send media, falling back to text:', e.message);
    }
  }

  if (isVideoMessage(message)) {
    try {
      const media = await downloadMedia(message.rawMessage);
      if (media) {
        const caption = formatted.length <= MAX_VIDEO_CAPTION
          ? formatted
          : formatCaption(message, channelKey, timezone);

        await telegram.sendVideo(
          chatId,
          { source: media },
          { caption, parse_mode: 'HTML', disable_web_page_preview: true }
        );

        if (formatted.length > MAX_VIDEO_CAPTION) {
          await telegram.sendMessage(chatId, formatted, { parse_mode: 'HTML', disable_web_page_preview: true });
        }
        return;
      }
    } catch (e) {
      console.error('Failed to download/send media, falling back to text:', e.message);
    }
  }

  if (isImageMessage(message)) {
    try {
      const media = await downloadMedia(message.rawMessage);
      if (media) {
        const caption = formatted.length <= MAX_PHOTO_CAPTION
          ? formatted
          : formatCaption(message, channelKey, timezone);

        await telegram.sendPhoto(
          chatId,
          { source: media },
          { caption, parse_mode: 'HTML', disable_web_page_preview: true }
        );

        if (formatted.length > MAX_PHOTO_CAPTION) {
          await telegram.sendMessage(chatId, formatted, { parse_mode: 'HTML', disable_web_page_preview: true });
        }
        return;
      }
    } catch (e) {
      console.error('Failed to download/send media, falling back to text:', e.message);
    }
  }

  await telegram.sendMessage(chatId, formatted, { parse_mode: 'HTML', disable_web_page_preview: true });
}

module.exports = { sendFormattedMessage };
