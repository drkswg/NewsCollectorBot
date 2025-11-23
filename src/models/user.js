'use strict';

const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    telegramUserId: { type: Number, required: true, unique: true, index: true },
    username: { type: String },
    firstName: { type: String },
    timezone: { type: String } // IANA timezone like "Europe/London"
  },
  { timestamps: true }
);

const User = mongoose.model('User', userSchema);

module.exports = { User };


