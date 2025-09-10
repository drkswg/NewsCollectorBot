'use strict';

const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    channelKey: { type: String, required: true },
    keywords: { type: [String], default: [] },
    periodMinutes: { type: Number, default: 0 },
    lastRunAt: { type: Date },
    lastMessageId: { type: Number }
  },
  { timestamps: true }
);

subscriptionSchema.index({ userId: 1, channelKey: 1 }, { unique: true });

const Subscription = mongoose.model('Subscription', subscriptionSchema);

module.exports = { Subscription };


