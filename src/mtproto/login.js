'use strict';

require('dotenv').config();
const { getClient } = require('./client');

(async () => {
  const client = await getClient();
  console.log('Logged in. Session saved above if printed.');
  await client.disconnect();
})();


