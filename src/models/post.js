'use strict';

const mongoose = require('mongoose');

const postSchema = new mongoose.Schema(
  {
    channelKey: { type: String, index: true },
    messageId: { type: Number, index: true },
    date: { type: Number, index: true },
    text: { type: String },
    link: { type: String }
  },
  { timestamps: true }
);

postSchema.index({ channelKey: 1, messageId: 1 }, { unique: true });
postSchema.index({ channelKey: 1, date: -1 });

const Post = mongoose.model('Post', postSchema);

module.exports = { Post };


