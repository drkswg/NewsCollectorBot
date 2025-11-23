'use strict';

const { find: findTimezone } = require('geo-tz');

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'NewsCollectorBot/1.0';

class TimezoneError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TimezoneError';
  }
}

/**
 * Geocode a city name to coordinates using Nominatim (OpenStreetMap)
 * @param {string} city - City name to search for
 * @returns {Promise<{lat: number, lon: number, displayName: string}>}
 */
async function geocodeCity(city) {
  const params = new URLSearchParams({
    q: city,
    format: 'json',
    limit: '1'
  });

  const response = await fetch(`${NOMINATIM_URL}?${params}`, {
    headers: {
      'User-Agent': USER_AGENT
    }
  });

  if (!response.ok) {
    throw new TimezoneError(`Geocoding service error: ${response.status}`);
  }

  const results = await response.json();

  if (!results || results.length === 0) {
    throw new TimezoneError(`Could not find location: "${city}"`);
  }

  const result = results[0];
  return {
    lat: parseFloat(result.lat),
    lon: parseFloat(result.lon),
    displayName: result.display_name
  };
}

/**
 * Get timezone from city name
 * @param {string} city - City name
 * @returns {Promise<{timezone: string, displayName: string}>}
 */
async function getTimezoneByCity(city) {
  const { lat, lon, displayName } = await geocodeCity(city);
  const timezones = findTimezone(lat, lon);

  if (!timezones || timezones.length === 0) {
    throw new TimezoneError(`Could not determine timezone for coordinates: ${lat}, ${lon}`);
  }

  return {
    timezone: timezones[0],
    displayName
  };
}

/**
 * Get the timezone offset in milliseconds for a given IANA timezone
 * @param {string} timezone - IANA timezone string
 * @returns {number} Offset in milliseconds (positive = ahead of UTC)
 */
function getTimezoneOffsetMs(timezone) {
  const now = new Date();

  // Get time string in the target timezone
  const tzTime = now.toLocaleString('en-US', { timeZone: timezone });
  const utcTime = now.toLocaleString('en-US', { timeZone: 'UTC' });

  // Parse both times and find the difference
  const tzDate = new Date(tzTime);
  const utcDate = new Date(utcTime);

  return tzDate.getTime() - utcDate.getTime();
}

/**
 * Get cutoff Unix timestamp based on user's local time
 * @param {string} timezone - IANA timezone string
 * @param {number} offsetMinutes - Minutes to subtract from user's current local time
 * @returns {number} Unix timestamp in seconds (UTC)
 */
function getUserCutoffTimestamp(timezone, offsetMinutes) {
  // Get the user's timezone offset
  const tzOffsetMs = getTimezoneOffsetMs(timezone);

  // Current UTC time
  const nowUtcMs = Date.now();

  // User's current local time (as UTC timestamp)
  const userLocalNowMs = nowUtcMs + tzOffsetMs;

  // Cutoff in user's local time
  const cutoffLocalMs = userLocalNowMs - (offsetMinutes * 60 * 1000);

  // Convert back to UTC
  const cutoffUtcMs = cutoffLocalMs - tzOffsetMs;

  return Math.floor(cutoffUtcMs / 1000);
}

/**
 * Format a Unix timestamp in user's timezone for display
 * @param {number} timestamp - Unix timestamp in seconds
 * @param {string} timezone - IANA timezone string
 * @returns {string} Formatted date string
 */
function formatInTimezone(timestamp, timezone) {
  const date = new Date(timestamp * 1000);
  return date.toLocaleString('en-GB', {
    timeZone: timezone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).replace(',', '');
}

module.exports = { getTimezoneByCity, getUserCutoffTimestamp, formatInTimezone, TimezoneError };
