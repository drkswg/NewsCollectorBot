'use strict';

const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Api } = require('telegram');
const input = require('input');

const API_ID = parseInt(process.env.API_ID || '0', 10);
const API_HASH = process.env.API_HASH || '';
const SESSION = process.env.SESSION || '';

if (!API_ID || !API_HASH) {
  console.error('Missing API_ID/API_HASH envs');
}

let client;

async function getClient() {
  if (client) return client;
  const session = new StringSession(SESSION);
  client = new TelegramClient(session, API_ID, API_HASH, { connectionRetries: 5 });
  await client.start({
    phoneNumber: async () => process.env.PHONE_NUMBER || (await input.text('Phone number: ')),
    password: async () => process.env.ACCOUNT_PASSWORD || (await input.text('2FA password (if set): ')),
    phoneCode: async () => await input.text('Code: '),
    onError: (err) => console.error('gramjs login error', err)
  });
  const exported = client.session.save();
  if (!process.env.SESSION) {
    console.log('SESSION=', exported);
  }
  return client;
}

module.exports = { getClient, Api };