'use strict';

const { User } = require('./user');
const { Subscription } = require('./subscription');

async function ensureIndexes() {
  await Promise.all([
    User.syncIndexes(),
    Subscription.syncIndexes()
  ]);
}

module.exports = { ensureIndexes };


