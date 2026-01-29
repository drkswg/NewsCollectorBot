'use strict';

/**
 * Format a message for display
 * @param {Object} m - Message object with date, text, link, channelTitle
 * @param {string} channelKey - Channel key/username
 * @param {string} [timezone] - Optional IANA timezone for date display
 */
function formatLine(m, channelKey, timezone) {
  const dt = m.date ? formatDate(m.date, timezone) : '';
  const channelName = m.channelTitle || channelKey;
  const text = `${escapeHtml(channelName)} (${dt}) — ${escapeHtml(m.text || '(media)')}`;
  if (m.link) return `${text}\n\n<a href="${m.link}">Original post</a>`;
  return text;
}

/**
 * Format a short caption for media messages
 * @param {Object} m - Message object with date, text, link, channelTitle
 * @param {string} channelKey - Channel key/username
 * @param {string} [timezone] - Optional IANA timezone for date display
 */
function formatCaption(m, channelKey, timezone) {
  const dt = m.date ? formatDate(m.date, timezone) : '';
  const channelName = m.channelTitle || channelKey;
  return `${escapeHtml(channelName)} (${dt})`;
}

/**
 * Format a Unix timestamp as date string
 * @param {number} timestamp - Unix timestamp in seconds
 * @param {string} [timezone] - Optional IANA timezone (defaults to UTC)
 */
function formatDate(timestamp, timezone) {
  const date = new Date(timestamp * 1000);

  if (timezone) {
    // Format in user's timezone
    const formatted = date.toLocaleString('en-GB', {
      timeZone: timezone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    // Convert "23/11/2025, 20:30" to "23.11.2025 20:30"
    return formatted.replace(/\//g, '.').replace(',', '');
  }

  // Fallback to UTC
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${day}.${month}.${year} ${hours}:${minutes}`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

module.exports = { formatLine, formatCaption, formatDate, escapeHtml };
