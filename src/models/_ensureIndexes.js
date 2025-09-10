'use strict';

const { User } = require('./user');
const { Subscription } = require('./subscription');
const { Post } = require('./post');

async function ensureIndexes() {
  await Promise.all([
    User.syncIndexes(),
    Subscription.syncIndexes(),
    Post.syncIndexes()
  ]);
}

module.exports = { ensureIndexes };


