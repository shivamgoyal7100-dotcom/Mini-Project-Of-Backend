const mongoose = require('mongoose');

const commentSchema = mongoose.Schema({
  post: { type: mongoose.Schema.Types.ObjectId, ref: 'post', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true },
  content: { type: String, required: true },
  date: { type: Date, default: Date.now },
  likes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'user' }],
  parent: { type: mongoose.Schema.Types.ObjectId, ref: 'comment', default: null }
});

module.exports = mongoose.model('comment', commentSchema);
