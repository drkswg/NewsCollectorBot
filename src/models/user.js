'use strict';

const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    telegramUserId: { type: Number, required: true, unique: true, index: true },
    username: { type: String },
    firstName: { type: String },
    createdAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

const User = mongoose.model('User', userSchema);

module.exports = { User };


